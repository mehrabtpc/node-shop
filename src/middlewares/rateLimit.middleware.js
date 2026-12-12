import { rateLimit } from "express-rate-limit";
import config from "../config/env.js";

const make = (windowMs, limit, message) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: () => config.isTest,
    message: { success: false, message },
  });

export const loginLimiter = make(15 * 60 * 1000, 20, "تعداد تلاش‌ها زیاد است؛ کمی بعد دوباره تلاش کنید");
export const sensitiveLimiter = make(60 * 60 * 1000, 10, "تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید");

export const commentLimiter = make(60 * 60 * 1000, 20, "تعداد ارسال دیدگاه زیاد است؛ کمی بعد دوباره تلاش کنید");
