import Post from "../../models/post.model.js";
import PostCategory from "../../models/postCategory.model.js";
import PostComment from "../../models/postComment.model.js";
import AppError from "../../utils/AppError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess, sendPaginated } from "../../utils/response.js";
import { escapeRegex } from "../../utils/helpers.js";

const excerpt = (content) => content.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);

// Public shape: author is exposed by name only (never email or other account data).
export const toPostSummary = (post) => ({
  _id: post._id,
  title: post.title,
  excerpt: excerpt(post.content),
  category: post.category,
  authorName: post.author?.name,
  createdAt: post.createdAt,
});

export const getPostCategories = asyncHandler(async (req, res) => {
  sendSuccess(res, { data: await PostCategory.find({ status: "active" }).sort({ name: 1 }).select("name slug") });
});

export const getPosts = asyncHandler(async (req, res) => {
  const { q, category, page, limit } = req.query;
  const filter = { published: true };

  if (category) {
    const found = await PostCategory.findOne({ slug: category, status: "active" }).select("_id");
    if (!found) return sendPaginated(res, [], { total: 0, page, limit });
    filter.category = found._id;
  }
  if (q) filter.title = { $regex: escapeRegex(q), $options: "i" };

  const [total, posts] = await Promise.all([
    Post.countDocuments(filter),
    Post.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate("category", "name slug").populate("author", "name"),
  ]);
  sendPaginated(res, posts.map(toPostSummary), { total, page, limit });
});

export const getPostById = asyncHandler(async (req, res) => {
  const post = await Post.findOne({ _id: req.params.id, published: true }).populate("category", "name slug").populate("author", "name");
  if (!post) throw new AppError("نوشته پیدا نشد", 404);
  sendSuccess(res, { data: { ...toPostSummary(post), content: post.content } });
});

export const getPostComments = asyncHandler(async (req, res) => {
  if (!(await Post.exists({ _id: req.params.id, published: true }))) throw new AppError("نوشته پیدا نشد", 404);

  const { page, limit } = req.query;
  const filter = { post: req.params.id, status: "approved" };
  const [total, comments] = await Promise.all([
    PostComment.countDocuments(filter),
    PostComment.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate("user", "name"),
  ]);
  sendPaginated(
    res,
    comments.map((c) => ({ _id: c._id, content: c.content, userName: (c.user?.name ?? "").split(" ")[0] || "کاربر", createdAt: c.createdAt })),
    { total, page, limit }
  );
});
