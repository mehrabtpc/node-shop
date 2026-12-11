import User from "../models/user.model.js";
import AppError from "../utils/AppError.js";
import asyncHandler from "../utils/asyncHandler.js";
import { verifyAccessToken } from "../utils/tokens.js";

export const ADMIN_ROLES = ["admin", "super_admin"];

export const protect = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    throw new AppError("احراز هویت انجام نشده است", 401);
  }

  let payload;
  try {
    payload = verifyAccessToken(header.split(" ")[1]);
  } catch {
    throw new AppError("توکن نامعتبر یا منقضی شده است", 401);
  }

  const user = await User.findById(payload.id);
  if (!user || !user.isActive || (user.tokenVersion || 0) !== payload.tv) {
    throw new AppError("توکن نامعتبر یا منقضی شده است", 401);
  }

  req.user = user;
  next();
});

export const authorize =
  (...roles) =>
  (req, res, next) =>
    req.user && roles.includes(req.user.role) ? next() : next(new AppError("دسترسی غیرمجاز", 403));

export const adminOnly = authorize(...ADMIN_ROLES);

export const requireVerifiedEmail = (req, res, next) =>
  req.user?.emailVerified ? next() : next(new AppError("ابتدا ایمیل خود را تأیید کنید", 403));
