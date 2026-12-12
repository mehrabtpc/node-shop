import Banner from "../../models/banner.model.js";
import Story from "../../models/story.model.js";
import Category from "../../models/category.model.js";
import Post from "../../models/post.model.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import { listProducts } from "../../services/catalog.service.js";
import { toPostSummary } from "./post.controller.js";

export const getHome = asyncHandler(async (req, res) => {
  const now = new Date();
  const section = (opts) => listProducts({ limit: 8, ...opts }).then((r) => r.items);

  const [banners, stories, categories, newest, bestSellers, onSale, posts] = await Promise.all([
    Banner.find({ status: "active" }).sort({ createdAt: -1 }).select("title image link position"),
    Story.find({ status: "active", $or: [{ expires_at: null }, { expires_at: { $gt: now } }] }).sort({ createdAt: -1 }).limit(20).select("title image link"),
    Category.find({ status: "active", parent: null }).sort({ name: 1 }).select("name slug image"),
    section({ sort: "newest", inStock: true }),
    section({ sort: "popular", inStock: true }),
    section({ sort: "discount", onSale: true, inStock: true }),
    Post.find({ published: true }).sort({ createdAt: -1 }).limit(4).populate("category", "name slug").populate("author", "name"),
  ]);

  const grouped = { home_top: [], home_middle: [], home_bottom: [] };
  for (const b of banners) (grouped[b.position] ??= []).push(b);

  sendSuccess(res, {
    data: { banners: grouped, stories, categories, newest, bestSellers, onSale, posts: posts.map(toPostSummary) },
  });
});
