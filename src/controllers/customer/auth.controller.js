import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import * as auth from "../../services/auth.service.js";

const roles = { roles: auth.CUSTOMER_ROLES };

export const registerCustomer = asyncHandler(async (req, res) => {
  const data = await auth.register(req.body);
  sendSuccess(res, {
    status: 201,
    message: "ثبت‌نام با موفقیت انجام شد؛ ایمیل تأیید برای شما ارسال شد",
    data,
  });
});

export const loginCustomer = asyncHandler(async (req, res) => {
  const data = await auth.login(req.body, roles);
  sendSuccess(res, { message: "ورود موفق", data });
});

export const refreshCustomer = asyncHandler(async (req, res) => {
  const data = await auth.refreshSession(req.body.refreshToken, roles);
  sendSuccess(res, { data });
});

export const logoutCustomer = asyncHandler(async (req, res) => {
  await auth.logout(req.body.refreshToken);
  sendSuccess(res, { message: "خروج با موفقیت انجام شد" });
});

export const logoutAllCustomer = asyncHandler(async (req, res) => {
  await auth.logoutAll(req.user._id);
  sendSuccess(res, { message: "از همه دستگاه‌ها خارج شدید" });
});

export const getCustomerProfile = asyncHandler(async (req, res) => {
  sendSuccess(res, { data: req.user });
});

export const updateCustomerProfile = asyncHandler(async (req, res) => {
  const user = await auth.updateProfile(req.user, req.body);
  sendSuccess(res, { message: "پروفایل بروزرسانی شد", data: user });
});

export const changeCustomerPassword = asyncHandler(async (req, res) => {
  const data = await auth.changePassword(req.user._id, req.body.currentPassword, req.body.newPassword);
  sendSuccess(res, { message: "رمز عبور تغییر کرد", data });
});

export const verifyCustomerEmail = asyncHandler(async (req, res) => {
  await auth.verifyEmail(req.body.token);
  sendSuccess(res, { message: "ایمیل با موفقیت تأیید شد" });
});

export const resendCustomerVerification = asyncHandler(async (req, res) => {
  await auth.resendVerification(req.user);
  sendSuccess(res, { message: "ایمیل تأیید دوباره ارسال شد" });
});

export const forgotCustomerPassword = asyncHandler(async (req, res) => {
  await auth.forgotPassword(req.body.email);
  sendSuccess(res, { message: "اگر ایمیل در سیستم موجود باشد، لینک بازیابی برای آن ارسال می‌شود" });
});

export const resetCustomerPassword = asyncHandler(async (req, res) => {
  await auth.resetPassword(req.body.token, req.body.password);
  sendSuccess(res, { message: "رمز عبور با موفقیت تغییر کرد؛ دوباره وارد شوید" });
});
