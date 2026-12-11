import Coupon from "../../models/coupon.model.js";
import AppError from "../../utils/AppError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import { escapeRegex, parsePagination } from "../../utils/helpers.js";

export const index = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  if (req.query.isActive === "true" || req.query.isActive === "false") filter.isActive = req.query.isActive === "true";
  if (typeof req.query.search === "string" && req.query.search.trim()) {
    filter.code = { $regex: escapeRegex(req.query.search.trim()), $options: "i" };
  }
  const [total, data] = await Promise.all([
    Coupon.countDocuments(filter),
    Coupon.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
  ]);
  res.json({ success: true, data, meta: { total, page, limit, pages: Math.ceil(total / limit) } });
});

export const store = asyncHandler(async (req, res) => {
  const coupon = await Coupon.create(req.body);
  sendSuccess(res, { status: 201, message: "کد تخفیف ایجاد شد", data: coupon });
});

export const show = asyncHandler(async (req, res) => {
  const coupon = await Coupon.findById(req.params.id);
  if (!coupon) throw new AppError("کد تخفیف پیدا نشد", 404);
  sendSuccess(res, { data: coupon });
});

export const update = asyncHandler(async (req, res) => {
  const coupon = await Coupon.findById(req.params.id);
  if (!coupon) throw new AppError("کد تخفیف پیدا نشد", 404);
  Object.assign(coupon, req.body);
  await coupon.save();
  sendSuccess(res, { message: "کد تخفیف بروزرسانی شد", data: coupon });
});

export const destroy = asyncHandler(async (req, res) => {
  const coupon = await Coupon.findById(req.params.id);
  if (!coupon) throw new AppError("کد تخفیف پیدا نشد", 404);
  if (coupon.usedCount > 0) throw new AppError("کد تخفیفی که استفاده شده قابل حذف نیست؛ آن را غیرفعال کنید", 409);
  await coupon.deleteOne();
  sendSuccess(res, { message: "کد تخفیف حذف شد" });
});
