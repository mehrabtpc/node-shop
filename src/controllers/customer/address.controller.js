import Address from "../../models/address.model.js";
import AppError from "../../utils/AppError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";

const MAX_ADDRESSES = 10;

const find = async (user, id) => {
  const address = await Address.findOne({ _id: id, user: user._id });
  if (!address) throw new AppError("آدرس پیدا نشد", 404);
  return address;
};

// Old default is cleared first so the "one default per user" unique index is never violated.
const makeDefault = async (userId, id) => {
  await Address.updateMany({ user: userId, isDefault: true, _id: { $ne: id } }, { $set: { isDefault: false } });
  await Address.updateOne({ _id: id, user: userId }, { $set: { isDefault: true } });
};

export const index = asyncHandler(async (req, res) => {
  sendSuccess(res, { data: await Address.find({ user: req.user._id }).sort({ isDefault: -1, createdAt: -1 }) });
});

export const show = asyncHandler(async (req, res) => {
  sendSuccess(res, { data: await find(req.user, req.params.id) });
});

export const store = asyncHandler(async (req, res) => {
  const count = await Address.countDocuments({ user: req.user._id });
  if (count >= MAX_ADDRESSES) throw new AppError(`حداکثر ${MAX_ADDRESSES} آدرس می‌توانید ذخیره کنید`, 409);

  const { isDefault, ...data } = req.body;
  const address = await Address.create({ ...data, user: req.user._id, isDefault: false });
  if (isDefault || count === 0) await makeDefault(req.user._id, address._id);

  sendSuccess(res, { status: 201, message: "آدرس ذخیره شد", data: await Address.findById(address._id) });
});

export const update = asyncHandler(async (req, res) => {
  const address = await find(req.user, req.params.id);
  const { isDefault, ...data } = req.body;

  if (isDefault === false && address.isDefault) {
    throw new AppError("برای تغییر آدرس پیش‌فرض، آدرس دیگری را پیش‌فرض کنید", 400);
  }
  Object.assign(address, data);
  await address.save();
  if (isDefault === true) await makeDefault(req.user._id, address._id);

  sendSuccess(res, { message: "آدرس بروزرسانی شد", data: await Address.findById(address._id) });
});

export const setDefault = asyncHandler(async (req, res) => {
  const address = await find(req.user, req.params.id);
  await makeDefault(req.user._id, address._id);
  sendSuccess(res, { message: "آدرس پیش‌فرض تغییر کرد", data: await Address.findById(address._id) });
});

export const destroy = asyncHandler(async (req, res) => {
  const address = await find(req.user, req.params.id);
  await address.deleteOne();

  if (address.isDefault) {
    const next = await Address.findOne({ user: req.user._id }).sort({ createdAt: -1 });
    if (next) await makeDefault(req.user._id, next._id);
  }
  sendSuccess(res, { message: "آدرس حذف شد" });
});
