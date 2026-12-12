import Wishlist from "../../models/wishlist.model.js";
import Product from "../../models/product.model.js";
import AppError from "../../utils/AppError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import { presentProduct } from "../../services/catalog.service.js";

const MAX_ITEMS = 200;

const present = async (userId) => {
  const wishlist = await Wishlist.findOne({ user: userId });
  const ids = [...(wishlist?.products ?? [])].reverse(); // newest first
  const products = await Product.find({ _id: { $in: ids }, status: "available" })
    .populate("categories", "name slug")
    .populate("brand", "name slug image");
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const items = ids.map((id) => byId.get(String(id))).filter(Boolean).map((p) => presentProduct(p));
  return { items, count: items.length };
};

export const getWishlist = asyncHandler(async (req, res) => {
  sendSuccess(res, { data: await present(req.user._id) });
});

export const addToWishlist = asyncHandler(async (req, res) => {
  const { productId } = req.body;
  if (!(await Product.exists({ _id: productId, status: "available" }))) throw new AppError("محصول پیدا نشد", 404);

  const existing = await Wishlist.findOne({ user: req.user._id }).select("products");
  if (existing && !existing.products.some((id) => String(id) === productId) && existing.products.length >= MAX_ITEMS) {
    throw new AppError(`حداکثر ${MAX_ITEMS} محصول در علاقه‌مندی‌ها ممکن است`, 409);
  }

  // $addToSet keeps this idempotent (double clicks, retries)
  await Wishlist.updateOne({ user: req.user._id }, { $addToSet: { products: productId } }, { upsert: true });
  sendSuccess(res, { message: "به علاقه‌مندی‌ها اضافه شد", data: await present(req.user._id) });
});

export const removeFromWishlist = asyncHandler(async (req, res) => {
  await Wishlist.updateOne({ user: req.user._id }, { $pull: { products: req.params.productId } });
  sendSuccess(res, { message: "از علاقه‌مندی‌ها حذف شد", data: await present(req.user._id) });
});
