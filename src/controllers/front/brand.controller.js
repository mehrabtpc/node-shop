import Brand from "../../models/brand.model.js";
import AppError from "../../utils/AppError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";

export const getBrands = asyncHandler(async (req, res) => {
  sendSuccess(res, { data: await Brand.find({ status: "active" }).sort({ name: 1 }).select("name slug image") });
});

export const getBrandBySlug = asyncHandler(async (req, res) => {
  const brand = await Brand.findOne({ slug: req.params.slug, status: "active" }).select("name slug image");
  if (!brand) throw new AppError("برند پیدا نشد", 404);
  sendSuccess(res, { data: brand });
});
