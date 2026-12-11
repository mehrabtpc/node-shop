import Product from "../models/product.model.js";
import Cart from "../models/cart.model.js";
import Order from "../models/order.model.js";
import Invoice from "../models/invoice.model.js";
import Payment from "../models/payment.model.js";
import { nextSequence } from "../models/counter.model.js";
import AppError from "../utils/AppError.js";
import config from "../config/env.js";
import { getUnitPrice, isPurchasable, computeTotals } from "./pricing.service.js";
import { reserveStock, restoreStock } from "./inventory.service.js";
import { validateCoupon, reserveCoupon, releaseCoupon } from "./coupon.service.js";

/** Turns [{product, quantity}] into priced lines + a list of problems (server-side prices only). */
export const buildLines = async (items) => {
  const products = await Product.find({ _id: { $in: items.map((i) => i.product) } });
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const lines = [];
  const problems = [];

  for (const item of items) {
    const product = byId.get(String(item.product));
    if (!product) {
      problems.push({ productId: String(item.product), reason: "not_found" });
      continue;
    }
    if (!isPurchasable(product)) {
      problems.push({ productId: String(product._id), name: product.name, reason: "unavailable" });
      continue;
    }
    if (item.quantity > product.inventory) {
      problems.push({ productId: String(product._id), name: product.name, reason: "insufficient_stock", available: product.inventory });
      continue;
    }
    const price = getUnitPrice(product);
    lines.push({
      product: product._id,
      name: product.name,
      image: product.main_image,
      quantity: item.quantity,
      price,
      totalPrice: price * item.quantity,
    });
  }
  return { lines, problems };
};

export const quote = async (user, { couponCode } = {}) => {
  const cart = await Cart.findOne({ user: user._id });
  const items = cart?.items.map((i) => ({ product: i.product, quantity: i.quantity })) ?? [];
  const { lines, problems } = await buildLines(items);
  const itemsPrice = lines.reduce((sum, l) => sum + l.totalPrice, 0);

  let discount = 0;
  let coupon = null;
  if (couponCode) ({ coupon, discount } = await validateCoupon(couponCode, itemsPrice));

  return { lines, problems, totals: computeTotals({ itemsPrice, discount }), couponCode: coupon?.code ?? null };
};

export const createOrder = async (user, { shippingAddress, paymentMethod, couponCode }) => {
  // Claim the cart atomically: a double-click / parallel request finds it empty.
  const cart = await Cart.findOneAndUpdate(
    { user: user._id, "items.0": { $exists: true } },
    { $set: { items: [] } },
    { new: false }
  );
  if (!cart) throw new AppError("سبد خرید خالی است", 400);
  const originalItems = cart.items.map((i) => ({ product: i.product, quantity: i.quantity }));

  let reservedLines = null;
  let reservedCoupon = null;
  let order = null;

  try {
    const { lines, problems } = await buildLines(originalItems);
    if (problems.length) throw new AppError("برخی کالاهای سبد خرید قابل خرید نیستند", 409, problems);

    const itemsPrice = lines.reduce((sum, l) => sum + l.totalPrice, 0);
    let discount = 0;
    let coupon = null;
    if (couponCode) ({ coupon, discount } = await validateCoupon(couponCode, itemsPrice));
    const totals = computeTotals({ itemsPrice, discount });

    await reserveStock(lines);
    reservedLines = lines;
    if (coupon) {
      await reserveCoupon(coupon);
      reservedCoupon = coupon;
    }

    const online = paymentMethod === "online";
    const seq = await nextSequence("order");
    order = await Order.create({
      orderNumber: `ORD-${String(seq).padStart(6, "0")}`,
      user: user._id,
      items: lines,
      shippingAddress,
      paymentMethod,
      itemsPrice: totals.itemsPrice,
      discountPrice: totals.discount,
      couponCode: coupon?.code,
      coupon: coupon?._id,
      shippingPrice: totals.shipping,
      taxPrice: totals.tax,
      totalPrice: totals.total,
      status: online ? "pending" : "processing",
      expiresAt: online ? new Date(Date.now() + config.orders.paymentTtlMinutes * 60 * 1000) : undefined,
    });

    const invSeq = await nextSequence("invoice");
    const invoice = await Invoice.create({
      invoiceNumber: `INV-${new Date().getFullYear()}-${String(invSeq).padStart(6, "0")}`,
      order: order._id,
      user: user._id,
      subTotal: totals.itemsPrice,
      shipping: totals.shipping,
      tax: totals.tax,
      discount: totals.discount,
      totalAmount: totals.total,
      dueDate: order.expiresAt,
    });

    if (!online) {
      await Payment.create({
        invoice: invoice._id,
        order: order._id,
        user: user._id,
        amount: totals.total,
        method: "cash_on_delivery",
      });
    }
    return { order, invoice };
  } catch (err) {
    if (order) {
      await Invoice.deleteOne({ order: order._id });
      await Payment.deleteMany({ order: order._id });
      await Order.deleteOne({ _id: order._id });
    }
    if (reservedLines) await restoreStock(reservedLines);
    if (reservedCoupon) await releaseCoupon(reservedCoupon._id);
    await Cart.updateOne({ user: user._id, "items.0": { $exists: false } }, { $set: { items: originalItems } });
    throw err;
  }
};

/**
 * Cancels an order exactly once (atomic status transition), returns its stock and
 * coupon use. `userId` restricts to the owner; `allowPaid` lets admins cancel paid
 * orders, which are then flagged `refundRequired`.
 */
export const cancelOrder = async (orderId, { userId, allowPaid = false, reason } = {}) => {
  const now = new Date();
  const filter = { _id: orderId, status: { $in: ["pending", "processing"] }, stockRestored: false };
  if (userId) filter.user = userId;
  if (!allowPaid) filter.isPaid = false;

  const order = await Order.findOneAndUpdate(
    filter,
    { $set: { status: "cancelled", cancelledAt: now, cancelReason: reason, stockRestored: true }, $unset: { expiresAt: "" } },
    { new: true }
  );

  if (!order) {
    const exists = await Order.exists(userId ? { _id: orderId, user: userId } : { _id: orderId });
    throw exists ? new AppError("این سفارش قابل لغو نیست", 409) : new AppError("سفارش پیدا نشد", 404);
  }

  await restoreStock(order.items);
  if (order.coupon) await releaseCoupon(order.coupon);
  if (order.isPaid) {
    await Order.updateOne({ _id: order._id }, { $set: { refundRequired: true } });
    order.refundRequired = true;
  } else {
    await Invoice.updateOne({ order: order._id, status: "unpaid" }, { $set: { status: "cancelled" } });
  }
  await Payment.updateMany(
    { order: order._id, status: "pending" },
    { $set: { status: "failed", failureReason: "order_cancelled" } }
  );
  return order;
};

const PAYMENT_GRACE_MS = 20 * 60 * 1000; // a gateway session stays usable for a while

/** Cancels unpaid online orders whose payment window has passed, freeing their stock. */
export const expirePendingOrders = async (now = new Date()) => {
  const overdue = await Order.find({
    status: "pending",
    paymentMethod: "online",
    isPaid: false,
    expiresAt: { $lt: now },
  }).select("_id");

  let expired = 0;
  for (const { _id } of overdue) {
    const inFlight = await Payment.exists({
      order: _id,
      status: "pending",
      createdAt: { $gt: new Date(now.getTime() - PAYMENT_GRACE_MS) },
    });
    if (inFlight) continue;
    try {
      await cancelOrder(_id, { reason: "payment_timeout" });
      expired += 1;
    } catch (err) {
      if (!(err instanceof AppError)) throw err; // already paid/cancelled in the meantime
    }
  }
  return expired;
};

const TRANSITIONS = { processing: ["shipped"], shipped: ["delivered"] };

export const changeStatus = async (orderId, nextStatus, { reason } = {}) => {
  if (nextStatus === "cancelled") return cancelOrder(orderId, { allowPaid: true, reason });

  const order = await Order.findById(orderId);
  if (!order) throw new AppError("سفارش پیدا نشد", 404);
  if (!TRANSITIONS[order.status]?.includes(nextStatus)) {
    throw new AppError(`تغییر وضعیت از «${order.status}» به «${nextStatus}» مجاز نیست`, 409);
  }

  const now = new Date();
  const set = nextStatus === "shipped" ? { status: "shipped", shippedAt: now } : { status: "delivered", deliveredAt: now };
  const cashOnDelivery = nextStatus === "delivered" && order.paymentMethod === "cash" && !order.isPaid;
  if (cashOnDelivery) Object.assign(set, { isPaid: true, paidAt: now });

  const updated = await Order.findOneAndUpdate({ _id: order._id, status: order.status }, { $set: set }, { new: true });
  if (!updated) throw new AppError("وضعیت سفارش هم‌زمان تغییر کرده است؛ دوباره تلاش کنید", 409);

  if (cashOnDelivery) {
    await Payment.updateMany({ order: order._id, status: "pending" }, { $set: { status: "completed", paidAt: now } });
    await Invoice.updateOne({ order: order._id }, { $set: { status: "paid", paidAt: now } });
  }
  return updated;
};
