import Coupon from "../models/coupon.model.js";
import AppError from "../utils/AppError.js";

const formatMoney = (n) => n.toLocaleString("fa-IR");

export const calcDiscount = (coupon, itemsPrice) => {
  let discount = coupon.type === "percentage" ? Math.floor((itemsPrice * coupon.value) / 100) : coupon.value;
  if (coupon.type === "percentage" && coupon.maxDiscount) discount = Math.min(discount, coupon.maxDiscount);
  return Math.min(discount, itemsPrice);
};

export const validateCoupon = async (code, itemsPrice, now = new Date()) => {
  const coupon = await Coupon.findOne({ code: String(code).trim().toUpperCase() });
  if (!coupon || !coupon.isActive) throw new AppError("کد تخفیف نامعتبر است", 400);
  if (coupon.startsAt && coupon.startsAt > now) throw new AppError("این کد تخفیف هنوز فعال نشده است", 400);
  if (coupon.expiresAt && coupon.expiresAt <= now) throw new AppError("این کد تخفیف منقضی شده است", 400);
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
    throw new AppError("ظرفیت استفاده از این کد تخفیف تمام شده است", 400);
  }
  if (itemsPrice < coupon.minOrder) {
    throw new AppError(`حداقل مبلغ سفارش برای این کد تخفیف ${formatMoney(coupon.minOrder)} است`, 400);
  }
  return { coupon, discount: calcDiscount(coupon, itemsPrice) };
};

/** Atomically consumes one use; fails if the limit was reached in the meantime. */
export const reserveCoupon = async (coupon) => {
  const result = await Coupon.updateOne(
    {
      _id: coupon._id,
      isActive: true,
      $expr: { $lt: ["$usedCount", { $ifNull: ["$usageLimit", Number.MAX_SAFE_INTEGER] }] },
    },
    { $inc: { usedCount: 1 } }
  );
  if (result.modifiedCount !== 1) throw new AppError("ظرفیت استفاده از این کد تخفیف تمام شده است", 400);
};

export const releaseCoupon = async (couponId) => {
  await Coupon.updateOne({ _id: couponId, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } });
};
