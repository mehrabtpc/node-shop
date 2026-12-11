import bcrypt from "bcryptjs";
import User from "../models/user.model.js";
import AppError from "../utils/AppError.js";
import config from "../config/env.js";
import {
  signAccessToken, signRefreshToken, verifyRefreshToken,
  getExpiry, hashToken, randomToken, newFamilyId,
} from "../utils/tokens.js";
import { sendMessage } from "./notifier.service.js";

const GENERIC_LOGIN_ERROR = "ایمیل یا رمز عبور اشتباه است";
const INVALID_SESSION = "نشست نامعتبر یا منقضی شده است";
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", 4);

export const CUSTOMER_ROLES = ["customer"];
export const ADMIN_PORTAL_ROLES = ["admin", "super_admin"];

// `family` ties together every refresh token descended from one login, so a
// replayed token only revokes its own chain and not the user's other devices.
export const issueTokens = async (user, family = newFamilyId()) => {
  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user, family);
  await User.updateOne(
    { _id: user._id },
    {
      $push: {
        refreshTokens: {
          $each: [{ tokenHash: hashToken(refreshToken), family, expiresAt: getExpiry(refreshToken) }],
          $slice: -config.auth.maxSessions,
        },
      },
    }
  );
  return { accessToken, refreshToken };
};

export const sendVerificationEmail = async (user) => {
  const token = randomToken();
  await User.updateOne(
    { _id: user._id },
    {
      emailVerifyToken: hashToken(token),
      emailVerifyExpires: new Date(Date.now() + config.auth.emailVerifyHours * 3600 * 1000),
    }
  );
  await sendMessage({
    to: user.email,
    subject: "تأیید ایمیل",
    text: `برای تأیید ایمیل روی لینک زیر بزنید:\n${config.clientUrl}/verify-email?token=${token}`,
    meta: { type: "verify-email", token },
  });
};

export const register = async ({ name, email, phone, password }) => {
  if (await User.exists({ email })) throw new AppError("این ایمیل قبلاً ثبت شده است", 409);

  const user = await User.create({ name, email, phone, password, role: "customer" });
  await sendVerificationEmail(user);
  const tokens = await issueTokens(user);
  return { user, ...tokens };
};

export const login = async ({ email, password }, { roles }) => {
  const user = await User.findOne({ email }).select("+password");
  if (!user) {
    await bcrypt.compare(password, DUMMY_HASH);
    throw new AppError(GENERIC_LOGIN_ERROR, 401);
  }

  const now = Date.now();
  if (user.lockUntil && user.lockUntil.getTime() > now) {
    throw new AppError("به دلیل تلاش‌های ناموفق متعدد، حساب موقتاً قفل شده است؛ بعداً دوباره تلاش کنید", 429);
  }

  const ok = await user.comparePassword(password);
  if (!ok) {
    const lockExpired = user.lockUntil && user.lockUntil.getTime() <= now;
    const attempts = (lockExpired ? 0 : user.failedLoginAttempts || 0) + 1;
    const update = { failedLoginAttempts: attempts };
    if (attempts >= config.auth.maxLoginAttempts) {
      update.lockUntil = new Date(now + config.auth.lockMinutes * 60 * 1000);
      update.failedLoginAttempts = 0;
    }
    await User.updateOne({ _id: user._id }, { $set: update });
    throw new AppError(GENERIC_LOGIN_ERROR, 401);
  }

  if (!roles.includes(user.role)) throw new AppError(GENERIC_LOGIN_ERROR, 401);
  if (!user.isActive) throw new AppError("حساب کاربری غیرفعال است", 403);

  await User.updateOne(
    { _id: user._id },
    { $set: { failedLoginAttempts: 0, lockUntil: null, lastLoginAt: new Date() } }
  );
  const tokens = await issueTokens(user);
  return { user, ...tokens };
};

export const refreshSession = async (refreshToken, { roles }) => {
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw new AppError(INVALID_SESSION, 401);
  }

  const user = await User.findById(payload.id);
  if (!user || !user.isActive || !roles.includes(user.role)) throw new AppError(INVALID_SESSION, 401);

  // Rotation: the presented token is consumed atomically. If it was already
  // consumed (or revoked) it is being replayed -> revoke that token family.
  const hash = hashToken(refreshToken);
  const result = await User.updateOne(
    { _id: user._id, "refreshTokens.tokenHash": hash },
    { $pull: { refreshTokens: { tokenHash: hash } } }
  );
  if (result.modifiedCount !== 1) {
    if (payload.fid) {
      await User.updateOne({ _id: user._id }, { $pull: { refreshTokens: { family: payload.fid } } });
    }
    throw new AppError(INVALID_SESSION, 401);
  }

  const tokens = await issueTokens(user, payload.fid);
  return { user, ...tokens };
};

export const logout = async (refreshToken) => {
  if (!refreshToken) return;
  try {
    const payload = verifyRefreshToken(refreshToken);
    const hash = hashToken(refreshToken);
    await User.updateOne({ _id: payload.id }, { $pull: { refreshTokens: { tokenHash: hash } } });
  } catch {
    // an invalid/expired token means there is nothing to revoke
  }
};

export const logoutAll = async (userId) => {
  await User.updateOne({ _id: userId }, { $set: { refreshTokens: [] }, $inc: { tokenVersion: 1 } });
};

export const verifyEmail = async (token) => {
  const user = await User.findOne({
    emailVerifyToken: hashToken(token),
    emailVerifyExpires: { $gt: new Date() },
  });
  if (!user) throw new AppError("لینک تأیید نامعتبر یا منقضی شده است", 400);

  await User.updateOne(
    { _id: user._id },
    { $set: { emailVerified: true }, $unset: { emailVerifyToken: "", emailVerifyExpires: "" } }
  );
};

export const resendVerification = async (user) => {
  if (user.emailVerified) throw new AppError("ایمیل شما قبلاً تأیید شده است", 400);
  await sendVerificationEmail(user);
};

export const forgotPassword = async (email) => {
  // Always resolves quietly so the endpoint cannot be used to discover accounts.
  const user = await User.findOne({ email });
  if (!user || !user.isActive) return;

  const token = randomToken();
  await User.updateOne(
    { _id: user._id },
    {
      resetPasswordToken: hashToken(token),
      resetPasswordExpires: new Date(Date.now() + config.auth.resetPasswordMinutes * 60 * 1000),
    }
  );
  await sendMessage({
    to: user.email,
    subject: "بازیابی رمز عبور",
    text: `برای تعیین رمز عبور جدید روی لینک زیر بزنید (اعتبار: ${config.auth.resetPasswordMinutes} دقیقه):\n${config.clientUrl}/reset-password?token=${token}`,
    meta: { type: "reset-password", token },
  });
};

export const resetPassword = async (token, newPassword) => {
  const user = await User.findOne({
    resetPasswordToken: hashToken(token),
    resetPasswordExpires: { $gt: new Date() },
  }).select("+refreshTokens");
  if (!user) throw new AppError("لینک بازیابی نامعتبر یا منقضی شده است", 400);

  user.password = newPassword;
  user.passwordChangedAt = new Date();
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.refreshTokens = [];
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  user.emailVerified = true; // the reset link proves mailbox ownership
  user.resetPasswordToken = undefined;
  user.resetPasswordExpires = undefined;
  await user.save();
};

export const changePassword = async (userId, currentPassword, newPassword) => {
  const user = await User.findById(userId).select("+password +refreshTokens");
  if (!(await user.comparePassword(currentPassword))) {
    throw new AppError("رمز عبور فعلی نادرست است", 400);
  }
  user.password = newPassword;
  user.passwordChangedAt = new Date();
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.refreshTokens = [];
  await user.save();

  const tokens = await issueTokens(user);
  return { user, ...tokens };
};

export const updateProfile = async (user, data) => {
  Object.assign(user, data);
  await user.save();
  return user;
};
