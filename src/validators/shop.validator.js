import { z } from "zod";
import { normalizePhone, toLatinDigits } from "./auth.validator.js";

const objectId = z.string({ required_error: "شناسه الزامی است" }).regex(/^[a-f\d]{24}$/i, "شناسه نامعتبر است");
const quantity = z.number({ invalid_type_error: "تعداد نامعتبر است" }).int("تعداد باید عدد صحیح باشد").min(1, "تعداد حداقل ۱ است").max(100, "تعداد بیش از حد مجاز است");

export const addToCartSchema = z.object({ productId: objectId, quantity: quantity.default(1) });
export const updateCartItemSchema = z.object({ quantity });

const shippingAddress = z.object({
  recipient: z.string().trim().min(2, "نام گیرنده نامعتبر است").max(100).optional(),
  address: z.string({ required_error: "آدرس الزامی است" }).trim().min(5, "آدرس خیلی کوتاه است").max(300),
  city: z.string({ required_error: "شهر الزامی است" }).trim().min(2, "شهر نامعتبر است").max(100),
  postalCode: z
    .string({ required_error: "کد پستی الزامی است" })
    .transform((v) => toLatinDigits(v).replace(/\s|-/g, ""))
    .refine((v) => /^\d{10}$/.test(v), "کد پستی باید ۱۰ رقم باشد"),
  phone: z
    .string({ required_error: "شماره تماس الزامی است" })
    .transform(normalizePhone)
    .refine((v) => /^09\d{9}$/.test(v), "شماره موبایل نامعتبر است"),
});

const couponCode = z.string().trim().min(1).max(50).optional();

export const quoteSchema = z.object({ couponCode });
export const checkoutSchema = z
  .object({
    shippingAddress: shippingAddress.optional(),
    addressId: objectId.optional(), // a saved address instead of an inline one
    paymentMethod: z.enum(["online", "cash"], { invalid_type_error: "روش پرداخت نامعتبر است" }).default("online"),
    couponCode,
  })
  .refine((v) => Boolean(v.shippingAddress) !== Boolean(v.addressId), {
    message: "یا آدرس را کامل ارسال کنید یا شناسه‌ی یک آدرس ذخیره‌شده را",
    path: ["shippingAddress"],
  });

export const cancelSchema = z.object({ reason: z.string().trim().max(300).optional() });

export const adminStatusSchema = z.object({
  status: z.enum(["shipped", "delivered", "cancelled"], { required_error: "وضعیت الزامی است", invalid_type_error: "وضعیت نامعتبر است" }),
  reason: z.string().trim().max(300).optional(),
});

const date = z.coerce.date({ invalid_type_error: "تاریخ نامعتبر است" });
const couponBase = z.object({
  code: z.string().trim().min(3, "کد باید حداقل ۳ نویسه باشد").max(50).regex(/^[A-Za-z0-9_-]+$/, "کد فقط می‌تواند شامل حروف انگلیسی، عدد، - و _ باشد"),
  description: z.string().trim().max(300).optional(),
  type: z.enum(["percentage", "flat"]),
  value: z.number().int().min(1),
  minOrder: z.number().int().min(0).default(0),
  maxDiscount: z.number().int().min(1).nullable().optional(),
  usageLimit: z.number().int().min(1).nullable().optional(),
  startsAt: date.nullable().optional(),
  expiresAt: date.nullable().optional(),
  isActive: z.boolean().default(true),
});

export const createCouponSchema = couponBase.refine((c) => c.type !== "percentage" || c.value <= 100, {
  message: "درصد تخفیف نمی‌تواند بیشتر از ۱۰۰ باشد",
  path: ["value"],
});
export const updateCouponSchema = couponBase
  .partial()
  .omit({ code: true })
  .refine((v) => Object.keys(v).length > 0, "حداقل یک فیلد برای ویرایش ارسال کنید");
