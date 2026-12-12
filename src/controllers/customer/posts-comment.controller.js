import Post from "../../models/post.model.js";
import PostComment from "../../models/postComment.model.js";
import AppError from "../../utils/AppError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess, sendPaginated } from "../../utils/response.js";
import { parsePagination } from "../../utils/helpers.js";

export const createComment = asyncHandler(async (req, res) => {
  if (!(await Post.exists({ _id: req.params.id, published: true }))) throw new AppError("نوشته پیدا نشد", 404);
  const comment = await PostComment.create({ post: req.params.id, user: req.user._id, content: req.body.content });
  sendSuccess(res, { status: 201, message: "دیدگاه شما ثبت شد و پس از تأیید نمایش داده می‌شود", data: comment });
});

export const myComments = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { user: req.user._id };
  const [total, data] = await Promise.all([
    PostComment.countDocuments(filter),
    PostComment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate("post", "title"),
  ]);
  sendPaginated(res, data, { total, page, limit });
});

export const deleteComment = asyncHandler(async (req, res) => {
  const comment = await PostComment.findOneAndDelete({ _id: req.params.commentId, user: req.user._id });
  if (!comment) throw new AppError("دیدگاه پیدا نشد", 404);
  sendSuccess(res, { message: "دیدگاه حذف شد" });
});
