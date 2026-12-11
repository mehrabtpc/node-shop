import AppError from "../utils/AppError.js";

export const validate = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body ?? {});
  if (!result.success) {
    const errors = result.error.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
    return next(new AppError("داده‌های ارسالی معتبر نیستند", 400, errors));
  }
  req.body = result.data;
  next();
};
