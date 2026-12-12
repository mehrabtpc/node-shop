import Product from "../../models/product.model.js";
import Category from "../../models/category.model.js";
import Brand from "../../models/brand.model.js";
import Review from "../../models/review.model.js";
import AppError from "../../utils/AppError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess, sendPaginated } from "../../utils/response.js";
import { escapeRegex } from "../../utils/helpers.js";
import { listProducts, presentProduct, getDescendantIds } from "../../services/catalog.service.js";

/** Resolves `category` / `brand` slugs from the query. Unknown slug => empty result, not "everything". */
export const resolveListFilters = async ({ category, brand, ...rest }) => {
  const filters = { ...rest };
  if (category) {
    const found = await Category.findOne({ slug: category, status: "active" }).select("_id");
    if (!found) return { empty: true };
    filters.categoryIds = await getDescendantIds(found._id);
  }
  if (brand) {
    const found = await Brand.findOne({ slug: brand, status: "active" }).select("_id");
    if (!found) return { empty: true };
    filters.brandId = found._id;
  }
  return { filters };
};

export const getProducts = asyncHandler(async (req, res) => {
  const { empty, filters } = await resolveListFilters(req.query);
  if (empty) return sendPaginated(res, [], { total: 0, page: req.query.page, limit: req.query.limit });

  const { items, total, page, limit } = await listProducts(filters);
  sendPaginated(res, items, { total, page, limit });
});

export const suggestProducts = asyncHandler(async (req, res) => {
  const rx = new RegExp(escapeRegex(req.query.q), "i");
  const products = await Product.find({ status: "available", name: rx }).sort({ sold_count: -1 }).limit(6);
  sendSuccess(res, {
    data: products.map((p) => {
      const { _id, name, slug, main_image, finalPrice } = presentProduct(p);
      return { _id, name, slug, main_image, finalPrice };
    }),
  });
});

const findBySlug = async (slug) => {
  const product = await Product.findOne({ slug, status: "available" })
    .populate("categories", "name slug")
    .populate("brand", "name slug image");
  if (!product) throw new AppError("محصول پیدا نشد", 404);
  return product;
};

export const getProductBySlug = asyncHandler(async (req, res) => {
  sendSuccess(res, { data: presentProduct(await findBySlug(req.params.slug), { detail: true }) });
});

export const getRelatedProducts = asyncHandler(async (req, res) => {
  const product = await Product.findOne({ slug: req.params.slug, status: "available" }).select("categories");
  if (!product) throw new AppError("محصول پیدا نشد", 404);
  if (!product.categories.length) return sendSuccess(res, { data: [] });

  const { items } = await listProducts({ categoryIds: product.categories, excludeId: product._id, inStock: true, sort: "popular", limit: 8 });
  sendSuccess(res, { data: items });
});

export const getProductReviews = asyncHandler(async (req, res) => {
  const product = await Product.findOne({ slug: req.params.slug, status: "available" }).select("_id rating num_reviews");
  if (!product) throw new AppError("محصول پیدا نشد", 404);

  const { page, limit } = req.query;
  const filter = { product: product._id, status: "approved" };
  const [reviews, total, dist] = await Promise.all([
    Review.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate("user", "name"),
    Review.countDocuments(filter),
    Review.aggregate([{ $match: filter }, { $group: { _id: "$rating", n: { $sum: 1 } } }]),
  ]);

  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const d of dist) distribution[d._id] = d.n;

  res.json({
    success: true,
    data: {
      summary: { average: product.rating, count: product.num_reviews, distribution },
      reviews: reviews.map((r) => ({
        _id: r._id,
        rating: r.rating,
        title: r.title,
        comment: r.comment,
        verifiedPurchase: r.verifiedPurchase,
        userName: (r.user?.name ?? "").split(" ")[0] || "کاربر",
        createdAt: r.createdAt,
      })),
    },
    meta: { total, page, limit, pages: Math.ceil(total / limit) },
  });
});
