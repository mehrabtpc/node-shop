import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import * as auth from "../../services/auth.service.js";

const roles = { roles: auth.ADMIN_PORTAL_ROLES };

export const loginAdmin = asyncHandler(async (req, res) => {
  const data = await auth.login(req.body, roles);
  sendSuccess(res, { message: "ورود موفق", data });
});

export const refreshAdmin = asyncHandler(async (req, res) => {
  const data = await auth.refreshSession(req.body.refreshToken, roles);
  sendSuccess(res, { data });
});

export const logoutAdmin = asyncHandler(async (req, res) => {
  await auth.logout(req.body.refreshToken);
  sendSuccess(res, { message: "با موفقیت خارج شدید" });
});

export const profileAdmin = asyncHandler(async (req, res) => {
  sendSuccess(res, { data: req.user });
});

export const changeAdminPassword = asyncHandler(async (req, res) => {
  const data = await auth.changePassword(req.user._id, req.body.currentPassword, req.body.newPassword);
  sendSuccess(res, { message: "رمز عبور تغییر کرد", data });
});
