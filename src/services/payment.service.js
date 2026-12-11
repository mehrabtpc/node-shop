import Order from "../models/order.model.js";
import Invoice from "../models/invoice.model.js";
import Payment from "../models/payment.model.js";
import AppError from "../utils/AppError.js";
import config from "../config/env.js";
import { getGateway } from "./gateways/index.js";

const SESSION_REUSE_MS = 15 * 60 * 1000;

export const callbackUrl = () => `${config.apiUrl}/api/payments/callback`;

export const startPayment = async (user, orderId) => {
  const order = await Order.findOne({ _id: orderId, user: user._id });
  if (!order) throw new AppError("سفارش پیدا نشد", 404);
  if (order.paymentMethod !== "online") throw new AppError("این سفارش پرداخت آنلاین ندارد", 400);
  if (order.isPaid) throw new AppError("این سفارش قبلاً پرداخت شده است", 409);
  if (order.status !== "pending") throw new AppError("این سفارش دیگر قابل پرداخت نیست", 409);
  if (order.expiresAt && order.expiresAt <= new Date()) throw new AppError("مهلت پرداخت این سفارش تمام شده است", 409);

  // Re-use a recent gateway session instead of opening a new one on every click.
  const recent = await Payment.findOne({
    order: order._id,
    status: "pending",
    paymentUrl: { $exists: true },
    createdAt: { $gt: new Date(Date.now() - SESSION_REUSE_MS) },
  }).sort({ createdAt: -1 });
  if (recent) return { paymentUrl: recent.paymentUrl, authority: recent.authority };

  const invoice = await Invoice.findOne({ order: order._id });
  const gateway = getGateway();
  const payment = await Payment.create({
    invoice: invoice._id,
    order: order._id,
    user: user._id,
    amount: order.totalPrice,
    method: "online",
    gateway: gateway.name,
  });

  try {
    const { authority, paymentUrl } = await gateway.request({
      amount: order.totalPrice,
      callbackUrl: callbackUrl(),
      description: `پرداخت سفارش ${order.orderNumber}`,
      email: user.email,
      mobile: user.phone,
      orderId: order._id,
    });
    payment.authority = authority;
    payment.paymentUrl = paymentUrl;
    await payment.save();
    return { paymentUrl, authority };
  } catch (err) {
    payment.status = "failed";
    payment.failureReason = "gateway_request_failed";
    await payment.save();
    throw err;
  }
};

/**
 * Handles the browser coming back from the gateway. The amount that is verified
 * always comes from our own Payment record, never from the request.
 * Returns { outcome: "success" | "failed" | "refund" | "error" | "invalid", orderId }.
 */
export const handleCallback = async ({ authority, status }) => {
  const payment = authority ? await Payment.findOne({ authority }) : null;
  if (!payment) return { outcome: "invalid" };
  const orderId = String(payment.order);

  if (payment.status === "completed") return { outcome: "success", orderId };

  if (status !== "OK") {
    await Payment.updateOne({ _id: payment._id, status: "pending" }, { $set: { status: "failed", failureReason: "cancelled_by_user" } });
    return { outcome: "failed", orderId };
  }

  let result;
  try {
    result = await getGateway().verify({ authority, amount: payment.amount });
  } catch {
    // Could not reach the gateway: leave the payment pending so a retry can still settle it.
    return { outcome: "error", orderId };
  }

  if (!result.ok) {
    await Payment.updateOne(
      { _id: payment._id, status: "pending" },
      { $set: { status: "failed", failureReason: `verify_failed: ${result.reason ?? ""}`.trim() } }
    );
    return { outcome: "failed", orderId };
  }

  // Exactly one request wins this transition even if the callback is hit twice.
  const now = new Date();
  const won = await Payment.findOneAndUpdate(
    { _id: payment._id, status: { $in: ["pending", "failed"] } },
    { $set: { status: "completed", paidAt: now, refId: result.refId, cardPan: result.cardPan }, $unset: { failureReason: "" } },
    { new: true }
  );
  if (!won) return { outcome: "success", orderId };

  const paidOrder = await Order.findOneAndUpdate(
    { _id: payment.order, status: "pending", isPaid: false },
    { $set: { isPaid: true, paidAt: now, status: "processing" }, $unset: { expiresAt: "" } },
    { new: true }
  );
  if (paidOrder) {
    await Invoice.updateOne({ order: payment.order }, { $set: { status: "paid", paidAt: now } });
    return { outcome: "success", orderId };
  }

  // Money was taken for an order that is no longer payable (cancelled/expired, or paid twice).
  await Order.updateOne({ _id: payment.order }, { $set: { refundRequired: true } });
  await Order.updateOne({ _id: payment.order, isPaid: false }, { $set: { isPaid: true, paidAt: now } });
  return { outcome: "refund", orderId };
};
