import Order, { ORDER_STATUSES } from "../../models/order.model.js";
import Invoice from "../../models/invoice.model.js";
import Payment from "../../models/payment.model.js";
import AppError from "../../utils/AppError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import { parsePagination } from "../../utils/helpers.js";
import { changeStatus } from "../../services/order.service.js";

export const index = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const q = req.query;
  const filter = {};

  if (typeof q.status === "string" && ORDER_STATUSES.includes(q.status)) filter.status = q.status;
  if (typeof q.paymentMethod === "string" && ["online", "cash"].includes(q.paymentMethod)) filter.paymentMethod = q.paymentMethod;
  if (q.isPaid === "true" || q.isPaid === "false") filter.isPaid = q.isPaid === "true";
  if (q.refundRequired === "true") filter.refundRequired = true;
  if (typeof q.user === "string") filter.user = q.user;
  if (typeof q.orderNumber === "string") filter.orderNumber = q.orderNumber.trim().toUpperCase();

  const from = typeof q.from === "string" ? new Date(q.from) : null;
  const to = typeof q.to === "string" ? new Date(q.to) : null;
  if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) throw new AppError("تاریخ نامعتبر است", 400);
  if (from || to) filter.createdAt = { ...(from && { $gte: from }), ...(to && { $lte: to }) };

  const [total, data] = await Promise.all([
    Order.countDocuments(filter),
    Order.find(filter).populate("user", "name email phone").sort({ createdAt: -1 }).skip(skip).limit(limit),
  ]);
  res.json({ success: true, data, meta: { total, page, limit, pages: Math.ceil(total / limit) } });
});

export const show = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id).populate("user", "name email phone");
  if (!order) throw new AppError("سفارش پیدا نشد", 404);

  const [invoice, payments] = await Promise.all([
    Invoice.findOne({ order: order._id }),
    Payment.find({ order: order._id }).sort({ createdAt: -1 }),
  ]);
  sendSuccess(res, { data: { order, invoice, payments } });
});

export const updateStatus = asyncHandler(async (req, res) => {
  const order = await changeStatus(req.params.id, req.body.status, { reason: req.body.reason });
  sendSuccess(res, { message: "وضعیت سفارش بروزرسانی شد", data: order });
});
