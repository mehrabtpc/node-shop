import User from "../../models/user.model.js";
import AppError from "../../utils/AppError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import { escapeRegex, parsePagination } from "../../utils/helpers.js";
import { ADMIN_ROLES } from "../../middlewares/auth.middleware.js";

const findAdmin = async (id) => {
  const admin = await User.findOne({ _id: id, role: { $in: ADMIN_ROLES } });
  if (!admin) throw new AppError("ادمین پیدا نشد", 404);
  return admin;
};

const otherActiveSuperAdmins = (excludeId) =>
  User.countDocuments({ role: "super_admin", isActive: true, _id: { $ne: excludeId } });

export const index = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { role: { $in: ADMIN_ROLES } };

  if (typeof req.query.role === "string" && ADMIN_ROLES.includes(req.query.role)) filter.role = req.query.role;
  if (typeof req.query.email === "string") filter.email = req.query.email.trim().toLowerCase();
  if (typeof req.query.search === "string" && req.query.search.trim()) {
    filter.name = { $regex: escapeRegex(req.query.search.trim()), $options: "i" };
  }

  const [total, admins] = await Promise.all([
    User.countDocuments(filter),
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
  ]);

  res.json({
    success: true,
    message: "لیست ادمین‌ها",
    data: admins,
    meta: { total, page, limit, pages: Math.ceil(total / limit) },
  });
});

export const store = asyncHandler(async (req, res) => {
  const { name, email, phone, password, role } = req.body;
  if (await User.exists({ email })) throw new AppError("این ایمیل قبلاً ثبت شده است", 409);

  const admin = await User.create({ name, email, phone, password, role, emailVerified: true });
  sendSuccess(res, { status: 201, message: "ادمین با موفقیت ایجاد شد", data: admin });
});

export const show = asyncHandler(async (req, res) => {
  sendSuccess(res, { data: await findAdmin(req.params.id) });
});

export const update = asyncHandler(async (req, res) => {
  const admin = await findAdmin(req.params.id);
  const { email, password, role, isActive, ...rest } = req.body;
  const isSelf = admin._id.equals(req.user._id);

  if (isSelf && ((role !== undefined && role !== admin.role) || isActive === false)) {
    throw new AppError("نمی‌توانید نقش یا وضعیت حساب خودتان را تغییر دهید", 400);
  }

  const losesSuperAdmin =
    admin.role === "super_admin" &&
    ((role !== undefined && role !== "super_admin") || isActive === false);
  if (losesSuperAdmin && (await otherActiveSuperAdmins(admin._id)) === 0) {
    throw new AppError("حداقل یک سوپر ادمین فعال باید باقی بماند", 400);
  }

  if (email && email !== admin.email) {
    if (await User.exists({ email, _id: { $ne: admin._id } })) throw new AppError("این ایمیل قبلاً ثبت شده است", 409);
    admin.email = email;
  }
  Object.assign(admin, rest);
  if (role !== undefined) admin.role = role;
  if (isActive !== undefined) admin.isActive = isActive;

  const revokeSessions = password !== undefined || isActive === false;
  if (password !== undefined) {
    admin.password = password;
    admin.passwordChangedAt = new Date();
  }
  if (revokeSessions) {
    admin.tokenVersion = (admin.tokenVersion || 0) + 1;
    admin.refreshTokens = [];
  }
  await admin.save();

  sendSuccess(res, { message: "ادمین با موفقیت بروزرسانی شد", data: admin });
});

export const destroy = asyncHandler(async (req, res) => {
  const admin = await findAdmin(req.params.id);
  if (admin._id.equals(req.user._id)) throw new AppError("نمی‌توانید حساب خودتان را حذف کنید", 400);
  if (admin.role === "super_admin") throw new AppError("ابتدا نقش سوپر ادمین را تغییر دهید؛ حذف مستقیم مجاز نیست", 403);

  await admin.deleteOne();
  sendSuccess(res, { message: "ادمین با موفقیت حذف شد" });
});
