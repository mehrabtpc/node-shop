import Order from "../../models/order.model.js";
import Invoice from "../../models/invoice.model.js";
import Payment from "../../models/payment.model.js";
import AppError from "../../utils/AppError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import { parsePagination } from "../../utils/helpers.js";
import * as orders from "../../services/order.service.js";
import Address from "../../models/address.model.js";
import { startPayment } from "../../services/payment.service.js";

export const quoteOrder = asyncHandler(async (req, res) => {
  const { lines, problems, totals, couponCode } = await orders.quote(req.user, req.body);
  sendSuccess(res, { data: { items: lines, problems, totals, couponCode, canCheckout: lines.length > 0 && problems.length === 0 } });
});

export const createOrder = asyncHandler(async (req, res) => {
  let { shippingAddress } = req.body;
  if (req.body.addressId) {
    const saved = await Address.findOne({ _id: req.body.addressId, user: req.user._id });
    if (!saved) throw new AppError("آدرس پیدا نشد", 404);
    const { recipient, address, city, postalCode, phone } = saved;
    shippingAddress = { recipient, address, city, postalCode, phone };
  }
  const { order, invoice } = await orders.createOrder(req.user, { ...req.body, shippingAddress });
  sendSuccess(res, {
    status: 201,
    message: "سفارش با موفقیت ثبت شد",
    data: { order, invoice, nextAction: order.paymentMethod === "online" ? "pay" : null },
  });
});

export const getMyOrders = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { user: req.user._id };
  if (typeof req.query.status === "string") filter.status = req.query.status;

  const [total, data] = await Promise.all([
    Order.countDocuments(filter),
    Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
  ]);
  res.json({ success: true, data, meta: { total, page, limit, pages: Math.ceil(total / limit) } });
});

export const getMyOrderById = asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, user: req.user._id });
  if (!order) throw new AppError("سفارش پیدا نشد", 404);

  const [invoice, payments] = await Promise.all([
    Invoice.findOne({ order: order._id }),
    Payment.find({ order: order._id }).sort({ createdAt: -1 }).select("method status amount refId paidAt createdAt failureReason"),
  ]);
  sendSuccess(res, { data: { order, invoice, payments } });
});

export const cancelMyOrder = asyncHandler(async (req, res) => {
  const order = await orders.cancelOrder(req.params.id, { userId: req.user._id, reason: req.body.reason || "cancelled_by_customer" });
  sendSuccess(res, { message: "سفارش لغو شد", data: order });
});

export const payMyOrder = asyncHandler(async (req, res) => {
  const data = await startPayment(req.user, req.params.id);
  sendSuccess(res, { data });
});
