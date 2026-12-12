import Product from "../../models/product.model.js";
import Review from "../../models/review.model.js";
import AppError from "../../utils/AppError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess, sendPaginated } from "../../utils/response.js";
import { parsePagination } from "../../utils/helpers.js";
import { hasPurchased, recalcProductRating } from "../../services/review.service.js";

export const createReview = asyncHandler(async (req, res) => {
  const { productId, rating, title, comment } = req.body;
  if (!(await Product.exists({ _id: productId, status: { $ne: "draft" } }))) throw new AppError("محصول پیدا نشد", 404);
  if (!(await hasPurchased(req.user._id, productId))) {
    throw new AppError("فقط خریداران این محصول می‌توانند نظر ثبت کنند", 403);
  }
  if (await Review.exists({ product: productId, user: req.user._id })) {
    throw new AppError("شما قبلاً برای این محصول نظر ثبت کرده‌اید", 409);
  }

  const review = await Review.create({ product: productId, user: req.user._id, rating, title, comment, status: "pending" });
  sendSuccess(res, { status: 201, message: "نظر شما ثبت شد و پس از تأیید نمایش داده می‌شود", data: review });
});

export const myReviews = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { user: req.user._id };
  const [total, data] = await Promise.all([
    Review.countDocuments(filter),
    Review.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate("product", "name slug main_image"),
  ]);
  sendPaginated(res, data, { total, page, limit });
});

export const updateReview = asyncHandler(async (req, res) => {
  const review = await Review.findOne({ _id: req.params.id, user: req.user._id });
  if (!review) throw new AppError("نظر پیدا نشد", 404);

  const wasApproved = review.status === "approved";
  Object.assign(review, req.body, { status: "pending" }); // edits go through moderation again
  await review.save();
  if (wasApproved) await recalcProductRating(review.product);

  sendSuccess(res, { message: "نظر بروزرسانی شد و دوباره بررسی می‌شود", data: review });
});

export const deleteReview = asyncHandler(async (req, res) => {
  const review = await Review.findOneAndDelete({ _id: req.params.id, user: req.user._id });
  if (!review) throw new AppError("نظر پیدا نشد", 404);
  if (review.status === "approved") await recalcProductRating(review.product);
  sendSuccess(res, { message: "نظر حذف شد" });
});
