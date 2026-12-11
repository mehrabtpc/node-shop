import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import config from "../src/config/env.js";
import Product from "../src/models/product.model.js";
import Order from "../src/models/order.model.js";
import Invoice from "../src/models/invoice.model.js";
import Payment from "../src/models/payment.model.js";
import Coupon from "../src/models/coupon.model.js";
import Cart from "../src/models/cart.model.js";
import { fakeGateway } from "../src/services/gateways/fake.gateway.js";
import { expirePendingOrders } from "../src/services/order.service.js";
import { startTestDb, stopTestDb, clearDb } from "./helpers/db.js";
import { makeUser, makeProduct, tokenFor, address } from "./helpers/factory.js";

const api = () => request(app);
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const stock = async (p) => (await Product.findById(p.id)).inventory;

let user;
let token;
const fill = async (t, items) => {
  for (const [product, quantity] of items) {
    await api().post("/api/front/cart").set(auth(t)).send({ productId: product.id, quantity }).expect(200);
  }
};
const checkout = (t, body = {}) => api().post("/api/customer/orders").set(auth(t)).send({ shippingAddress: address, paymentMethod: "cash", ...body });
const callback = (authority, status = "OK") => api().get("/api/payments/callback").query({ Authority: authority, Status: status });

const savedPricing = { ...config.pricing };
beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(async () => {
  await clearDb();
  fakeGateway.reset();
  Object.assign(config.pricing, savedPricing);
  user = await makeUser();
  token = await tokenFor(user);
});
afterEach(() => {
  config.orders.requireVerifiedEmailForCheckout = false;
});

describe("quote", () => {
  it("returns server-computed totals, including shipping and tax", async () => {
    Object.assign(config.pricing, { shippingPrice: 30000, taxPercent: 10, freeShippingThreshold: 0 });
    const p = await makeProduct({ base_price: 100000 });
    await fill(token, [[p, 2]]);

    const res = await api().post("/api/customer/orders/quote").set(auth(token)).send({});
    expect(res.status).toBe(200);
    expect(res.body.data.totals).toEqual({ itemsPrice: 200000, discount: 0, shipping: 30000, tax: 20000, total: 250000 });
    expect(res.body.data.canCheckout).toBe(true);
  });

  it("reports problems instead of failing", async () => {
    const p = await makeProduct({ inventory: 5 });
    await fill(token, [[p, 4]]);
    await Product.updateOne({ _id: p._id }, { inventory: 1 });
    const res = await api().post("/api/customer/orders/quote").set(auth(token)).send({});
    expect(res.body.data.canCheckout).toBe(false);
    expect(res.body.data.problems[0]).toMatchObject({ reason: "insufficient_stock", available: 1 });
  });
});

describe("checkout (cash on delivery)", () => {
  it("creates order + invoice + pending cash payment, takes stock and empties the cart", async () => {
    const a = await makeProduct({ base_price: 100000, inventory: 5, discount: 10 });
    const b = await makeProduct({ base_price: 50000, inventory: 3 });
    await fill(token, [[a, 2], [b, 1]]);

    const res = await checkout(token);
    expect(res.status).toBe(201);
    const { order, invoice } = res.body.data;

    expect(order).toMatchObject({ status: "processing", paymentMethod: "cash", isPaid: false, itemsPrice: 230000, totalPrice: 230000 });
    expect(order.orderNumber).toMatch(/^ORD-\d{6}$/);
    expect(order.items.find((i) => i.name === a.name)).toMatchObject({ price: 90000, quantity: 2, totalPrice: 180000 });
    expect(invoice).toMatchObject({ status: "unpaid", totalAmount: 230000, subTotal: 230000 });
    expect(invoice.invoiceNumber).toMatch(/^INV-\d{4}-\d{6}$/);

    expect(await stock(a)).toBe(3);
    expect(await stock(b)).toBe(2);
    expect((await Product.findById(a.id)).sold_count).toBe(2);
    expect((await Cart.findOne({ user: user._id })).items).toHaveLength(0);
    expect(await Payment.findOne({ order: order._id })).toMatchObject({ method: "cash_on_delivery", status: "pending", amount: 230000 });
  });

  it("numbers orders and invoices sequentially", async () => {
    const p = await makeProduct({ inventory: 10 });
    await fill(token, [[p, 1]]);
    const first = (await checkout(token)).body.data.order.orderNumber;
    await fill(token, [[p, 1]]);
    const second = (await checkout(token)).body.data.order.orderNumber;
    expect([first, second]).toEqual(["ORD-000001", "ORD-000002"]);
  });

  it("rejects an empty cart and invalid addresses", async () => {
    expect((await checkout(token)).status).toBe(400);
    const p = await makeProduct();
    await fill(token, [[p, 1]]);
    expect((await checkout(token, { shippingAddress: { ...address, postalCode: "12" } })).status).toBe(400);
    expect((await checkout(token, { shippingAddress: { ...address, phone: "123" } })).status).toBe(400);
    expect((await checkout(token, { paymentMethod: "bitcoin" })).status).toBe(400);
    expect((await Cart.findOne({ user: user._id })).items).toHaveLength(1); // untouched
  });

  it("never trusts prices, totals or status from the client", async () => {
    const p = await makeProduct({ base_price: 100000 });
    await fill(token, [[p, 1]]);
    const res = await checkout(token, { totalPrice: 1, itemsPrice: 1, status: "delivered", isPaid: true, items: [{ product: p.id, price: 1, quantity: 1 }] });
    expect(res.status).toBe(201);
    expect(res.body.data.order).toMatchObject({ totalPrice: 100000, status: "processing", isPaid: false });
  });

  it("normalizes Persian digits in the address", async () => {
    const p = await makeProduct();
    await fill(token, [[p, 1]]);
    const res = await checkout(token, { shippingAddress: { ...address, postalCode: "۱۲۳۴۵۶۷۸۹۰", phone: "۰۹۱۲۱۲۳۴۵۶۷" } });
    expect(res.body.data.order.shippingAddress).toMatchObject({ postalCode: "1234567890", phone: "09121234567" });
  });

  it("fails with 409 when stock ran out and changes nothing", async () => {
    const p = await makeProduct({ inventory: 5 });
    await fill(token, [[p, 4]]);
    await Product.updateOne({ _id: p._id }, { inventory: 2 });

    const res = await checkout(token);
    expect(res.status).toBe(409);
    expect(res.body.errors[0]).toMatchObject({ reason: "insufficient_stock", available: 2 });
    expect(await stock(p)).toBe(2);
    expect(await Order.countDocuments()).toBe(0);
    expect((await Cart.findOne({ user: user._id })).items).toHaveLength(1); // cart restored
  });

  it("rolls back stock already taken when a later line fails (race)", async () => {
    const a = await makeProduct({ inventory: 5 });
    const b = await makeProduct({ inventory: 5 });
    await fill(token, [[a, 2], [b, 2]]);

    // Another buyer grabs b between our price check and our reservation:
    const { reserveStock } = await import("../src/services/inventory.service.js");
    await expect(
      reserveStock([
        { product: a._id, quantity: 2, name: "a" },
        { product: b._id, quantity: 99, name: "b" },
      ])
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(await stock(a)).toBe(5);
    expect(await stock(b)).toBe(5);
  });

  it("flags the last unit as out of stock and restores the flag on cancel", async () => {
    const p = await makeProduct({ inventory: 1 });
    await fill(token, [[p, 1]]);
    const { order } = (await checkout(token)).body.data;
    expect((await Product.findById(p.id)).is_in_stock).toBe(false);

    await api().post(`/api/customer/orders/my/${order._id}/cancel`).set(auth(token)).send({}).expect(200);
    const after = await Product.findById(p.id);
    expect(after).toMatchObject({ inventory: 1, is_in_stock: true, sold_count: 0 });
  });

  it("only one of two simultaneous checkouts of the same cart succeeds", async () => {
    const p = await makeProduct({ inventory: 10 });
    await fill(token, [[p, 3]]);
    const results = await Promise.all([checkout(token), checkout(token), checkout(token)]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await Order.countDocuments()).toBe(1);
    expect(await stock(p)).toBe(7);
  });

  it("never oversells under concurrent buyers", async () => {
    const p = await makeProduct({ inventory: 3 });
    const buyers = [];
    for (let i = 0; i < 6; i++) {
      const u = await makeUser();
      const t = await tokenFor(u);
      await fill(t, [[p, 1]]);
      buyers.push(t);
    }
    const results = await Promise.all(buyers.map((t) => checkout(t)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
    expect(await stock(p)).toBe(0);
  });

  it("applies the shipping/tax policy configured in env", async () => {
    Object.assign(config.pricing, { shippingPrice: 40000, taxPercent: 9, freeShippingThreshold: 0 });
    const p = await makeProduct({ base_price: 100000 });
    await fill(token, [[p, 1]]);
    const { order, invoice } = (await checkout(token)).body.data;
    expect(order).toMatchObject({ shippingPrice: 40000, taxPrice: 9000, totalPrice: 149000 });
    expect(invoice).toMatchObject({ shipping: 40000, tax: 9000, totalAmount: 149000 });
  });

  it("can require a verified email when configured", async () => {
    config.orders.requireVerifiedEmailForCheckout = true;
    const p = await makeProduct();
    await fill(token, [[p, 1]]);
    expect((await checkout(token)).status).toBe(403);
    await user.constructor.updateOne({ _id: user._id }, { emailVerified: true });
    expect((await checkout(token)).status).toBe(201);
  });
});

describe("coupons at checkout", () => {
  const coupon = (o = {}) => Coupon.create({ code: "SAVE10", type: "percentage", value: 10, ...o });

  it("applies a percentage coupon and counts its use", async () => {
    await coupon();
    const p = await makeProduct({ base_price: 100000 });
    await fill(token, [[p, 2]]);
    const res = await checkout(token, { couponCode: " save10 " });
    expect(res.body.data.order).toMatchObject({ discountPrice: 20000, totalPrice: 180000, couponCode: "SAVE10" });
    expect(res.body.data.invoice.discount).toBe(20000);
    expect((await Coupon.findOne({ code: "SAVE10" })).usedCount).toBe(1);
  });

  it("honours maxDiscount and minOrder", async () => {
    await coupon({ maxDiscount: 5000, minOrder: 50000 });
    const cheap = await makeProduct({ base_price: 10000 });
    const pricey = await makeProduct({ base_price: 100000 });
    await fill(token, [[cheap, 1]]);
    const low = await checkout(token, { couponCode: "SAVE10" });
    expect(low.status).toBe(400);

    await fill(token, [[pricey, 1]]);
    const ok = await checkout(token, { couponCode: "SAVE10" });
    expect(ok.body.data.order.discountPrice).toBe(5000);
  });

  it.each([
    ["unknown", {}, "NOPE"],
    ["inactive", { isActive: false }, "SAVE10"],
    ["expired", { expiresAt: new Date(Date.now() - 1000) }, "SAVE10"],
    ["not started", { startsAt: new Date(Date.now() + 60000) }, "SAVE10"],
    ["used up", { usageLimit: 1, usedCount: 1 }, "SAVE10"],
  ])("rejects %s coupons without touching stock or the cart", async (_l, over, code) => {
    await coupon(over);
    const p = await makeProduct({ inventory: 5 });
    await fill(token, [[p, 1]]);
    const res = await checkout(token, { couponCode: code });
    expect(res.status).toBe(400);
    expect(await stock(p)).toBe(5);
    expect((await Cart.findOne({ user: user._id })).items).toHaveLength(1);
  });

  it("respects the usage limit under concurrency and rolls stock back for the losers", async () => {
    await coupon({ usageLimit: 1 });
    const p = await makeProduct({ inventory: 10 });
    const buyers = [];
    for (let i = 0; i < 4; i++) {
      const t = await tokenFor(await makeUser());
      await fill(t, [[p, 1]]);
      buyers.push(t);
    }
    const results = await Promise.all(buyers.map((t) => checkout(t, { couponCode: "SAVE10" })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect((await Coupon.findOne({ code: "SAVE10" })).usedCount).toBe(1);
    expect(await stock(p)).toBe(9);
  });

  it("gives the coupon use back when the order is cancelled", async () => {
    await coupon({ usageLimit: 5 });
    const p = await makeProduct();
    await fill(token, [[p, 1]]);
    const { order } = (await checkout(token, { couponCode: "SAVE10" })).body.data;
    await api().post(`/api/customer/orders/my/${order._id}/cancel`).set(auth(token)).send({}).expect(200);
    expect((await Coupon.findOne({ code: "SAVE10" })).usedCount).toBe(0);
  });

  it("quote validates the coupon too", async () => {
    await coupon();
    const p = await makeProduct({ base_price: 100000 });
    await fill(token, [[p, 1]]);
    const ok = await api().post("/api/customer/orders/quote").set(auth(token)).send({ couponCode: "SAVE10" });
    expect(ok.body.data.totals.discount).toBe(10000);
    expect((await api().post("/api/customer/orders/quote").set(auth(token)).send({ couponCode: "BAD" })).status).toBe(400);
  });
});

describe("my orders", () => {
  it("lists and shows only my own orders", async () => {
    const p = await makeProduct({ inventory: 10 });
    await fill(token, [[p, 1]]);
    const mine = (await checkout(token)).body.data.order;

    const other = await tokenFor(await makeUser());
    await fill(other, [[p, 1]]);
    await checkout(other);

    const list = await api().get("/api/customer/orders/my").set(auth(token));
    expect(list.body.data).toHaveLength(1);
    expect(list.body.meta.total).toBe(1);

    const detail = await api().get(`/api/customer/orders/my/${mine._id}`).set(auth(token));
    expect(detail.status).toBe(200);
    expect(detail.body.data.invoice.order).toBe(mine._id);
    expect(detail.body.data.payments).toHaveLength(1);

    expect((await api().get(`/api/customer/orders/my/${mine._id}`).set(auth(other))).status).toBe(404);
    expect((await api().post(`/api/customer/orders/my/${mine._id}/cancel`).set(auth(other)).send({})).status).toBe(404);
    expect((await api().post(`/api/customer/orders/my/${mine._id}/pay`).set(auth(other))).status).toBe(404);
  });

  it("requires authentication", async () => {
    expect((await api().get("/api/customer/orders/my")).status).toBe(401);
    expect((await api().post("/api/customer/orders")).status).toBe(401);
  });
});

describe("cancel", () => {
  it("customer can cancel an unpaid order once; stock returns; invoice is cancelled", async () => {
    const p = await makeProduct({ inventory: 5 });
    await fill(token, [[p, 2]]);
    const { order } = (await checkout(token)).body.data;
    expect(await stock(p)).toBe(3);

    const res = await api().post(`/api/customer/orders/my/${order._id}/cancel`).set(auth(token)).send({ reason: "changed mind" });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: "cancelled", cancelReason: "changed mind" });
    expect(await stock(p)).toBe(5);
    expect((await Invoice.findOne({ order: order._id })).status).toBe("cancelled");
    expect((await Payment.findOne({ order: order._id })).status).toBe("failed");

    expect((await api().post(`/api/customer/orders/my/${order._id}/cancel`).set(auth(token)).send({})).status).toBe(409);
    expect(await stock(p)).toBe(5); // not restored twice
  });

  it("two simultaneous cancels restore stock only once", async () => {
    const p = await makeProduct({ inventory: 5 });
    await fill(token, [[p, 2]]);
    const { order } = (await checkout(token)).body.data;
    const res = await Promise.all([1, 2, 3].map(() => api().post(`/api/customer/orders/my/${order._id}/cancel`).set(auth(token)).send({})));
    expect(res.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await stock(p)).toBe(5);
  });

  it("customer cannot cancel a shipped or paid order", async () => {
    const p = await makeProduct({ inventory: 5 });
    await fill(token, [[p, 1]]);
    const { order } = (await checkout(token)).body.data;
    await Order.updateOne({ _id: order._id }, { status: "shipped" });
    expect((await api().post(`/api/customer/orders/my/${order._id}/cancel`).set(auth(token)).send({})).status).toBe(409);

    await fill(token, [[p, 1]]);
    const paid = (await checkout(token)).body.data.order;
    await Order.updateOne({ _id: paid._id }, { isPaid: true });
    expect((await api().post(`/api/customer/orders/my/${paid._id}/cancel`).set(auth(token)).send({})).status).toBe(409);
  });
});

describe("online payment", () => {
  const placeOnline = async (t = token, qty = 1, price = 100000) => {
    const p = await makeProduct({ base_price: price, inventory: 5 });
    await fill(t, [[p, qty]]);
    const res = await checkout(t, { paymentMethod: "online" });
    return { p, order: res.body.data.order, res };
  };

  it("creates a pending order with an expiry and tells the client to pay", async () => {
    const { res, order } = await placeOnline();
    expect(res.body.data.nextAction).toBe("pay");
    expect(order).toMatchObject({ status: "pending", isPaid: false });
    expect(new Date(order.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(await Payment.countDocuments({ order: order._id })).toBe(0);
  });

  it("starts a gateway session and re-uses it on repeated clicks", async () => {
    const { order } = await placeOnline();
    const first = await api().post(`/api/customer/orders/my/${order._id}/pay`).set(auth(token));
    expect(first.status).toBe(200);
    expect(first.body.data.paymentUrl).toContain(first.body.data.authority);

    const second = await api().post(`/api/customer/orders/my/${order._id}/pay`).set(auth(token));
    expect(second.body.data.authority).toBe(first.body.data.authority);
    expect(await Payment.countDocuments({ order: order._id })).toBe(1);
  });

  it("completes the order after a successful callback and verifies the amount from our DB", async () => {
    const { order } = await placeOnline(token, 2, 100000);
    const { authority } = (await api().post(`/api/customer/orders/my/${order._id}/pay`).set(auth(token))).body.data;

    const cb = await callback(authority);
    expect(cb.status).toBe(302);
    const loc = new URL(cb.headers.location);
    expect(loc.pathname).toBe("/payment/result");
    expect(loc.searchParams.get("status")).toBe("success");
    expect(loc.searchParams.get("order")).toBe(order._id);

    const after = await Order.findById(order._id);
    expect(after).toMatchObject({ isPaid: true, status: "processing" });
    expect(after.expiresAt).toBeUndefined();
    expect(await Invoice.findOne({ order: order._id })).toMatchObject({ status: "paid" });
    expect(await Payment.findOne({ order: order._id })).toMatchObject({ status: "completed", amount: 200000 });
    expect((await Payment.findOne({ order: order._id })).refId).toBeTruthy();
  });

  it("is idempotent when the callback is hit repeatedly or in parallel", async () => {
    const { order } = await placeOnline();
    const { authority } = (await api().post(`/api/customer/orders/my/${order._id}/pay`).set(auth(token))).body.data;
    const results = await Promise.all([1, 2, 3, 4].map(() => callback(authority)));
    for (const r of results) expect(new URL(r.headers.location).searchParams.get("status")).toBe("success");
    expect(await Payment.countDocuments({ order: order._id, status: "completed" })).toBe(1);
    expect((await Order.findById(order._id)).refundRequired).toBe(false);
  });

  it("keeps the order pending (and retryable) when the user abandons the payment", async () => {
    const { order } = await placeOnline();
    const { authority } = (await api().post(`/api/customer/orders/my/${order._id}/pay`).set(auth(token))).body.data;
    const cb = await callback(authority, "NOK");
    expect(new URL(cb.headers.location).searchParams.get("status")).toBe("failed");
    expect(await Order.findById(order._id)).toMatchObject({ status: "pending", isPaid: false });

    const retry = await api().post(`/api/customer/orders/my/${order._id}/pay`).set(auth(token));
    expect(retry.status).toBe(200);
    expect(retry.body.data.authority).not.toBe(authority);
  });

  it("does not mark the order paid when verification fails", async () => {
    const { order } = await placeOnline();
    const { authority } = (await api().post(`/api/customer/orders/my/${order._id}/pay`).set(auth(token))).body.data;
    fakeGateway.verifyOverride = { ok: false, reason: "not paid" };
    const cb = await callback(authority);
    expect(new URL(cb.headers.location).searchParams.get("status")).toBe("failed");
    expect(await Order.findById(order._id)).toMatchObject({ isPaid: false, status: "pending" });
  });

  it("leaves the payment pending when the gateway cannot be reached, so a retry can settle it", async () => {
    const { order } = await placeOnline();
    const { authority } = (await api().post(`/api/customer/orders/my/${order._id}/pay`).set(auth(token))).body.data;
    fakeGateway.verifyOverride = new Error("timeout");
    expect(new URL((await callback(authority)).headers.location).searchParams.get("status")).toBe("error");
    expect((await Payment.findOne({ authority })).status).toBe("pending");

    fakeGateway.verifyOverride = null;
    expect(new URL((await callback(authority)).headers.location).searchParams.get("status")).toBe("success");
    expect(await Order.findById(order._id)).toMatchObject({ isPaid: true });
  });

  it("rejects unknown/garbage callback parameters", async () => {
    expect(new URL((await callback("NOPE")).headers.location).searchParams.get("status")).toBe("invalid");
    const none = await api().get("/api/payments/callback");
    expect(new URL(none.headers.location).searchParams.get("status")).toBe("invalid");
    const injected = await api().get("/api/payments/callback?Authority[$ne]=x&Status=OK");
    expect(new URL(injected.headers.location).searchParams.get("status")).toBe("invalid");
  });

  it("cannot pay for cash orders, paid orders, expired orders or cancelled orders", async () => {
    const p = await makeProduct();
    await fill(token, [[p, 1]]);
    const cash = (await checkout(token)).body.data.order;
    expect((await api().post(`/api/customer/orders/my/${cash._id}/pay`).set(auth(token))).status).toBe(400);

    const { order } = await placeOnline();
    const { authority } = (await api().post(`/api/customer/orders/my/${order._id}/pay`).set(auth(token))).body.data;
    await callback(authority);
    expect((await api().post(`/api/customer/orders/my/${order._id}/pay`).set(auth(token))).status).toBe(409);

    const expired = (await placeOnline()).order;
    await Order.updateOne({ _id: expired._id }, { expiresAt: new Date(Date.now() - 1000) });
    expect((await api().post(`/api/customer/orders/my/${expired._id}/pay`).set(auth(token))).status).toBe(409);

    const cancelled = (await placeOnline()).order;
    await api().post(`/api/customer/orders/my/${cancelled._id}/cancel`).set(auth(token)).send({}).expect(200);
    expect((await api().post(`/api/customer/orders/my/${cancelled._id}/pay`).set(auth(token))).status).toBe(409);
  });

  it("marks the payment failed and reports 502 when the gateway refuses the request", async () => {
    const { order } = await placeOnline();
    fakeGateway.failRequest = true;
    const res = await api().post(`/api/customer/orders/my/${order._id}/pay`).set(auth(token));
    expect(res.status).toBe(502);
    expect(await Payment.findOne({ order: order._id })).toMatchObject({ status: "failed" });
    fakeGateway.failRequest = false;
    expect((await api().post(`/api/customer/orders/my/${order._id}/pay`).set(auth(token))).status).toBe(200);
  });

  it("flags a refund when money arrives for an order that was already cancelled", async () => {
    const { order, p } = await placeOnline();
    const { authority } = (await api().post(`/api/customer/orders/my/${order._id}/pay`).set(auth(token))).body.data;
    await api().post(`/api/customer/orders/my/${order._id}/cancel`).set(auth(token)).send({}).expect(200);

    // the user still completed the payment on the bank page in another tab
    const cb = await callback(authority);
    expect(new URL(cb.headers.location).searchParams.get("status")).toBe("refund");
    expect(await Order.findById(order._id)).toMatchObject({ status: "cancelled", isPaid: true, refundRequired: true });
    expect(await stock(p)).toBe(5); // stock was not taken twice or lost
  });
});

describe("expiry job", () => {
  it("cancels overdue unpaid online orders and frees their stock", async () => {
    const p = await makeProduct({ inventory: 5 });
    await fill(token, [[p, 2]]);
    const { order } = (await checkout(token, { paymentMethod: "online" })).body.data;
    expect(await stock(p)).toBe(3);

    expect(await expirePendingOrders()).toBe(0); // not due yet
    await Order.updateOne({ _id: order._id }, { expiresAt: new Date(Date.now() - 1000) });
    expect(await expirePendingOrders()).toBe(1);

    expect(await Order.findById(order._id)).toMatchObject({ status: "cancelled", cancelReason: "payment_timeout" });
    expect(await stock(p)).toBe(5);
    expect(await expirePendingOrders()).toBe(0);
  });

  it("skips orders with a payment session still in flight, and never touches cash or paid orders", async () => {
    const p = await makeProduct({ inventory: 9 });
    await fill(token, [[p, 1]]);
    const inFlight = (await checkout(token, { paymentMethod: "online" })).body.data.order;
    await api().post(`/api/customer/orders/my/${inFlight._id}/pay`).set(auth(token));
    await fill(token, [[p, 1]]);
    const cash = (await checkout(token)).body.data.order;
    await Order.updateMany({}, { expiresAt: new Date(Date.now() - 1000) });

    expect(await expirePendingOrders()).toBe(0);
    expect((await Order.findById(inFlight._id)).status).toBe("pending");
    expect((await Order.findById(cash._id)).status).toBe("processing");

    // once the session is old enough it goes
    // createdAt is immutable through Mongoose, so age the sessions with the raw driver
    await Payment.collection.updateMany({}, { $set: { createdAt: new Date(Date.now() - 60 * 60 * 1000) } });
    expect(await expirePendingOrders()).toBe(1);
  });
});
