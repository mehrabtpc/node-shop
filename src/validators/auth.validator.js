import { z } from "zod";

export const toLatinDigits = (s) =>
  s.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

export const normalizePhone = (value) => {
  let s = toLatinDigits(value).replace(/[\s\-()]/g, "");
  if (s.startsWith("+98")) s = "0" + s.slice(3);
  else if (s.startsWith("0098")) s = "0" + s.slice(4);
  else if (/^98\d{10}$/.test(s)) s = "0" + s.slice(2);
  else if (/^9\d{9}$/.test(s)) s = "0" + s;
  return s;
};

const email = z
  .string({ required_error: "ایمیل الزامی است", invalid_type_error: "ایمیل نامعتبر است" })
  .trim()
  .toLowerCase()
  .email("ایمیل نامعتبر است");

const name = z
  .string({ required_error: "نام الزامی است", invalid_type_error: "نام نامعتبر است" })
  .trim()
  .min(2, "نام باید حداقل ۲ نویسه باشد")
  .max(100, "نام بیش از حد طولانی است");

const phone = z
  .string({ invalid_type_error: "شماره موبایل نامعتبر است" })
  .transform(normalizePhone)
  .refine((v) => /^09\d{9}$/.test(v), "شماره موبایل نامعتبر است");

export const passwordRule = z
  .string({ required_error: "رمز عبور الزامی است", invalid_type_error: "رمز عبور نامعتبر است" })
  .min(8, "رمز عبور باید حداقل ۸ نویسه باشد")
  .max(72, "رمز عبور باید حداکثر ۷۲ نویسه باشد")
  .regex(/\p{L}/u, "رمز عبور باید شامل حداقل یک حرف باشد")
  .regex(/\d/, "رمز عبور باید شامل حداقل یک عدد باشد");

const token = z.string({ required_error: "توکن الزامی است", invalid_type_error: "توکن نامعتبر است" }).min(1, "توکن الزامی است");

export const registerSchema = z.object({ name, email, phone: phone.optional(), password: passwordRule });

export const loginSchema = z.object({
  email,
  password: z.string({ required_error: "رمز عبور الزامی است", invalid_type_error: "رمز عبور نامعتبر است" }).min(1, "رمز عبور الزامی است"),
});

export const refreshSchema = z.object({ refreshToken: token });
export const logoutSchema = z.object({ refreshToken: z.string().optional() });
export const verifyEmailSchema = z.object({ token });
export const forgotPasswordSchema = z.object({ email });
export const resetPasswordSchema = z.object({ token, password: passwordRule });

export const changePasswordSchema = z.object({
  currentPassword: z.string({ required_error: "رمز عبور فعلی الزامی است" }).min(1, "رمز عبور فعلی الزامی است"),
  newPassword: passwordRule,
});

export const updateProfileSchema = z
  .object({ name: name.optional(), phone: phone.optional() })
  .refine((v) => Object.keys(v).length > 0, "حداقل یک فیلد برای ویرایش ارسال کنید");

export const createAdminSchema = z.object({
  name,
  email,
  phone: phone.optional(),
  password: passwordRule,
  role: z.enum(["admin", "super_admin"], { invalid_type_error: "نقش نامعتبر است" }).default("admin"),
});

export const updateAdminSchema = z
  .object({
    name: name.optional(),
    email: email.optional(),
    phone: phone.optional(),
    password: passwordRule.optional(),
    role: z.enum(["admin", "super_admin"]).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "حداقل یک فیلد برای ویرایش ارسال کنید");
