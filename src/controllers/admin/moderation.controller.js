import Review from "../../models/review.model.js";
import PostComment from "../../models/postComment.model.js";
import AppError from "../../utils/AppError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess, sendPaginated } from "../../utils/response.js";
import { parsePagination } from "../../utils/helpers.js";
import { recalcProductRating } from "../../services/review.service.js";

const STATUSES = ["pending", "approved", "rejected"];

const listFor = (Model, populate) =>
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = {};
    if (typeof req.query.status === "string" && STATUSES.includes(req.query.status)) filter.status = req.query.status;

    const [total, data] = await Promise.all([
      Model.countDocuments(filter),
      Model.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate(populate),
    ]);
    sendPaginated(res, data, { total, page, limit });
  });

export const listReviews = listFor(Review, [{ path: "user", select: "name email" }, { path: "product", select: "name slug" }]);
export const listComments = listFor(PostComment, [{ path: "user", select: "name email" }, { path: "post", select: "title" }]);

export const setReviewStatus = asyncHandler(async (req, res) => {
  const review = await Review.findByIdAndUpdate(req.params.id, { $set: { status: req.body.status } }, { new: true });
  if (!review) throw new AppError("نظر پیدا نشد", 404);
  await recalcProductRating(review.product);
  sendSuccess(res, { message: "وضعیت نظر بروزرسانی شد", data: review });
});

export const deleteReview = asyncHandler(async (req, res) => {
  const review = await Review.findByIdAndDelete(req.params.id);
  if (!review) throw new AppError("نظر پیدا نشد", 404);
  await recalcProductRating(review.product);
  sendSuccess(res, { message: "نظر حذف شد" });
});

export const setCommentStatus = asyncHandler(async (req, res) => {
  const comment = await PostComment.findByIdAndUpdate(req.params.id, { $set: { status: req.body.status } }, { new: true });
  if (!comment) throw new AppError("دیدگاه پیدا نشد", 404);
  sendSuccess(res, { message: "وضعیت دیدگاه بروزرسانی شد", data: comment });
});

export const deleteComment = asyncHandler(async (req, res) => {
  const comment = await PostComment.findByIdAndDelete(req.params.id);
  if (!comment) throw new AppError("دیدگاه پیدا نشد", 404);
  sendSuccess(res, { message: "دیدگاه حذف شد" });
});
