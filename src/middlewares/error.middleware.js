import AppError from "../utils/AppError.js";
import config from "../config/env.js";

export const notFound = (req, res, next) => next(new AppError("مسیر پیدا نشد", 404));

// eslint-disable-next-line no-unused-vars
export const errorHandler = (err, req, res, next) => {
  let status = 500;
  let message = "خطای داخلی سرور";
  let errors;

  if (err instanceof AppError) {
    status = err.statusCode;
    message = err.message;
    errors = err.errors;
  } else if (err.type === "entity.parse.failed") {
    status = 400;
    message = "بدنه درخواست JSON معتبر نیست";
  } else if (err.type === "entity.too.large") {
    status = 413;
    message = "حجم درخواست بیش از حد مجاز است";
  } else if (err.name === "ValidationError" && err.errors) {
    status = 400;
    message = "داده‌های ارسالی معتبر نیستند";
    errors = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
  } else if (err.name === "CastError") {
    status = 400;
    message = "شناسه یا مقدار نامعتبر است";
  } else if (err.code === 11000) {
    status = 409;
    message = "این مقدار قبلاً ثبت شده است";
    errors = Object.keys(err.keyPattern || {}).map((field) => ({ field, message }));
  }

  if (status >= 500 && !config.isTest) console.error(err);

  const body = { success: false, message };
  if (errors) body.errors = errors;
  res.status(status).json(body);
};
