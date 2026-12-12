import mongoose from "mongoose";
import Product from "../models/product.model.js";
import Category from "../models/category.model.js";
import { escapeRegex } from "../utils/helpers.js";
import { getUnitPrice, isPurchasable } from "./pricing.service.js";

/* ---------- price expression (same arithmetic as getUnitPrice, rounded half-up like Math.round) ---------- */

const discountActive = (now) => ({
  $and: [
    { $gt: ["$discount", 0] },
    { $or: [{ $eq: [{ $ifNull: ["$discount_until", null] }, null] }, { $gt: ["$discount_until", now] }] },
  ],
});

const discountedPrice = {
  $max: [
    0,
    {
      $floor: {
        $add: [
          {
            $cond: [
              { $eq: ["$discount_type", "flat"] },
              { $subtract: ["$base_price", "$discount"] },
              { $multiply: ["$base_price", { $subtract: [1, { $divide: [{ $min: ["$discount", 100] }, 100] }] }] },
            ],
          },
          0.5,
        ],
      },
    },
  ],
};

const finalPriceExpr = (now) => ({ $cond: [discountActive(now), discountedPrice, "$base_price"] });

const SORTS = {
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  price_asc: { finalPrice: 1, _id: 1 },
  price_desc: { finalPrice: -1, _id: -1 },
  popular: { sold_count: -1, _id: -1 },
  rating: { rating: -1, num_reviews: -1, _id: -1 },
  discount: { discountAmount: -1, _id: -1 },
};

const LOW_STOCK_THRESHOLD = 5;

/* ---------- public product shape ---------- */

/** Shape for documents loaded with find()/findOne(). Internal fields (exact inventory etc.) stay private. */
export const presentProduct = (product, { detail = false } = {}) => {
  const now = new Date();
  const p = typeof product.toObject === "function" ? product.toObject() : product;
  const finalPrice = getUnitPrice(p, now);
  const hasDiscount = finalPrice < p.base_price;
  const inStock = isPurchasable({ ...p, status: "available" });

  const out = {
    _id: p._id,
    name: p.name,
    slug: p.slug,
    short_description: p.short_description,
    main_image: p.main_image,
    base_price: p.base_price,
    finalPrice,
    hasDiscount,
    discountPercent: hasDiscount && p.base_price > 0 ? Math.round((1 - finalPrice / p.base_price) * 100) : 0,
    rating: p.rating,
    num_reviews: p.num_reviews,
    sold_count: p.sold_count,
    inStock,
    categories: p.categories,
    brand: p.brand,
    tags: p.tags,
  };

  if (detail) {
    Object.assign(out, {
      description: p.description,
      images: p.images,
      attributes: p.attributes,
      discountUntil: hasDiscount ? p.discount_until ?? null : null,
      stockLeft: inStock && p.inventory <= LOW_STOCK_THRESHOLD ? p.inventory : null,
      createdAt: p.createdAt,
    });
  }
  return out;
};

/* ---------- listing ---------- */

/**
 * Public product listing. Prices are computed inside MongoDB so that
 * filtering and sorting use the *effective* (discounted) price.
 */
export const listProducts = async ({
  q, categoryIds, brandId, excludeId, minPrice, maxPrice, inStock, onSale,
  sort = "newest", page = 1, limit = 12,
} = {}) => {
  const now = new Date();
  const match = { status: "available" };

  if (q) {
    const rx = new RegExp(escapeRegex(q), "i");
    match.$or = [{ name: rx }, { tags: rx }, { short_description: rx }];
  }
  if (categoryIds) match.categories = { $in: categoryIds };
  if (brandId) match.brand = brandId;
  if (excludeId) match._id = { $ne: new mongoose.Types.ObjectId(String(excludeId)) };
  if (inStock) {
    match.inventory = { $gt: 0 };
    match.is_in_stock = { $ne: false };
  }

  const pipeline = [{ $match: match }, { $addFields: { finalPrice: finalPriceExpr(now) } }];
  if (minPrice !== undefined || maxPrice !== undefined) {
    pipeline.push({
      $match: { finalPrice: { ...(minPrice !== undefined && { $gte: minPrice }), ...(maxPrice !== undefined && { $lte: maxPrice }) } },
    });
  }
  pipeline.push({ $addFields: { discountAmount: { $subtract: ["$base_price", "$finalPrice"] } } });
  if (onSale) pipeline.push({ $match: { discountAmount: { $gt: 0 } } });

  pipeline.push({
    $facet: {
      items: [
        { $sort: SORTS[sort] ?? SORTS.newest },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        {
          $project: {
            name: 1, slug: 1, short_description: 1, main_image: 1, base_price: 1, finalPrice: 1,
            hasDiscount: { $gt: ["$discountAmount", 0] },
            discountPercent: {
              $cond: [
                { $and: [{ $gt: ["$discountAmount", 0] }, { $gt: ["$base_price", 0] }] },
                { $floor: { $add: [{ $multiply: [{ $divide: ["$discountAmount", "$base_price"] }, 100] }, 0.5] } },
                0,
              ],
            },
            rating: 1, num_reviews: 1, sold_count: 1, categories: 1, brand: 1, tags: 1,
            inStock: { $and: [{ $gt: ["$inventory", 0] }, { $ne: ["$is_in_stock", false] }] },
          },
        },
      ],
      total: [{ $count: "n" }],
    },
  });

  const [result] = await Product.aggregate(pipeline);
  const items = await Product.populate(result.items, [
    { path: "categories", select: "name slug" },
    { path: "brand", select: "name slug image" },
  ]);
  return { items, total: result.total[0]?.n ?? 0, page, limit };
};

/* ---------- categories ---------- */

/** The category plus all of its active descendants (cycle-safe, depth-limited). */
export const getDescendantIds = async (rootId) => {
  const seen = new Set([String(rootId)]);
  let frontier = [rootId];
  for (let depth = 0; depth < 6 && frontier.length; depth++) {
    const children = await Category.find({ parent: { $in: frontier }, status: "active" }).select("_id");
    frontier = children.filter((c) => !seen.has(String(c._id))).map((c) => c._id);
    frontier.forEach((id) => seen.add(String(id)));
  }
  return [...seen].map((id) => new mongoose.Types.ObjectId(id));
};

export const getBreadcrumb = async (category) => {
  const trail = [];
  let current = category;
  for (let i = 0; i < 6 && current?.parent; i++) {
    current = await Category.findOne({ _id: current.parent, status: "active" }).select("name slug parent");
    if (current) trail.unshift({ _id: current._id, name: current.name, slug: current.slug });
  }
  return trail;
};

export const getCategoryTree = async () => {
  const [categories, counts] = await Promise.all([
    Category.find({ status: "active" }).sort({ name: 1 }).lean(),
    Product.aggregate([
      { $match: { status: "available" } },
      { $unwind: "$categories" },
      { $group: { _id: "$categories", n: { $sum: 1 } } },
    ]),
  ]);
  const countById = new Map(counts.map((c) => [String(c._id), c.n]));
  const nodes = new Map(
    categories.map((c) => [String(c._id), { _id: c._id, name: c.name, slug: c.slug, image: c.image, productCount: countById.get(String(c._id)) ?? 0, children: [] }])
  );
  const roots = [];
  for (const c of categories) {
    const node = nodes.get(String(c._id));
    const parent = c.parent ? nodes.get(String(c.parent)) : null;
    // children of inactive/missing parents are hidden together with them
    if (parent) parent.children.push(node);
    else if (!c.parent) roots.push(node);
  }
  return roots;
};
