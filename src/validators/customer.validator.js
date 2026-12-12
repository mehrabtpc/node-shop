import { z } from "zod";
import { normalizePhone, toLatinDigits } from "./auth.validator.js";

const objectId = z.string({ required_error: "شناسه الزامی است" }).regex(/^[a-f\d]{24}$/i, "شناسه نامعتبر است");

const addressFields = {
  title: z.string().trim().max(50).optional(),
  recipient: z.string({ required_error: "نام گیرنده الزامی است" }).trim().min(2, "نام گیرنده نامعتبر است").max(100),
  phone: z
    .string({ required_error: "شماره تماس الزامی است" })
    .transform(normalizePhone)
    .refine((v) => /^09\d{9}$/.test(v), "شماره موبایل نامعتبر است"),
  province: z.string().trim().max(100).optional(),
  city: z.string({ required_error: "شهر الزامی است" }).trim().min(2, "شهر نامعتبر است").max(100),
  address: z.string({ required_error: "آدرس الزامی است" }).trim().min(5, "آدرس خیلی کوتاه است").max(300),
  postalCode: z
    .string({ required_error: "کد پستی الزامی است" })
    .transform((v) => toLatinDigits(v).replace(/\s|-/g, ""))
    .refine((v) => /^\d{10}$/.test(v), "کد پستی باید ۱۰ رقم باشد"),
  isDefault: z.boolean().optional(),
};

export const createAddressSchema = z.object(addressFields);
export const updateAddressSchema = z
  .object(addressFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, "حداقل یک فیلد برای ویرایش ارسال کنید");

export const wishlistAddSchema = z.object({ productId: objectId });

const rating = z.number({ required_error: "امتیاز الزامی است", invalid_type_error: "امتیاز نامعتبر است" }).int("امتیاز باید عدد صحیح باشد").min(1, "امتیاز بین ۱ تا ۵ است").max(5, "امتیاز بین ۱ تا ۵ است");
const reviewComment = z.string({ required_error: "متن نظر الزامی است" }).trim().min(3, "متن نظر خیلی کوتاه است").max(1000);

export const createReviewSchema = z.object({
  productId: objectId,
  rating,
  title: z.string().trim().max(100).optional(),
  comment: reviewComment,
});
export const updateReviewSchema = z
  .object({ rating: rating.optional(), title: z.string().trim().max(100).optional(), comment: reviewComment.optional() })
  .refine((v) => Object.keys(v).length > 0, "حداقل یک فیلد برای ویرایش ارسال کنید");

export const commentSchema = z.object({
  content: z.string({ required_error: "متن دیدگاه الزامی است" }).trim().min(2, "دیدگاه خیلی کوتاه است").max(1000),
});

export const moderationSchema = z.object({
  status: z.enum(["pending", "approved", "rejected"], { required_error: "وضعیت الزامی است", invalid_type_error: "وضعیت نامعتبر است" }),
});

// checkout: either a saved address or an inline one
export const idParam = objectId;
