import Product from "../../models/product.model.js";
import AppError from "../../utils/AppError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import { parsePagination } from "../../utils/helpers.js";

// Counters maintained by the shop itself; an admin form must not overwrite them.
const SYSTEM_FIELDS = ["_id", "sold_count", "rating", "num_reviews", "createdAt", "updatedAt", "__v"];
const clean = (body) => Object.fromEntries(Object.entries(body ?? {}).filter(([key]) => !SYSTEM_FIELDS.includes(key)));

export const createProduct = asyncHandler(async (req, res) => {
  const product = await Product.create(clean(req.body));
  sendSuccess(res, { status: 201, data: product });
});

export const getAllProducts = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 20 });
  const [total, data] = await Promise.all([
    Product.countDocuments(),
    Product.find().sort({ createdAt: -1 }).skip(skip).limit(limit),
  ]);
  res.json({ success: true, data, meta: { total, page, limit, pages: Math.ceil(total / limit) } });
});

export const getProductById = asyncHandler(async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) throw new AppError("محصول پیدا نشد", 404);
  sendSuccess(res, { data: product });
});

export const updateProduct = asyncHandler(async (req, res) => {
  const product = await Product.findByIdAndUpdate(req.params.id, { $set: clean(req.body) }, { new: true, runValidators: true });
  if (!product) throw new AppError("محصول پیدا نشد", 404);
  sendSuccess(res, { data: product });
});

export const deleteProduct = asyncHandler(async (req, res) => {
  const product = await Product.findByIdAndDelete(req.params.id);
  if (!product) throw new AppError("محصول پیدا نشد", 404);
  sendSuccess(res, { message: "محصول حذف شد" });
});
