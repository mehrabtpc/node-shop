import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import Product from "../src/models/product.model.js";
import Order from "../src/models/order.model.js";
import Invoice from "../src/models/invoice.model.js";
import Payment from "../src/models/payment.model.js";
import Coupon from "../src/models/coupon.model.js";
import { startTestDb, stopTestDb, clearDb } from "./helpers/db.js";
import { makeUser, makeProduct, tokenFor, address } from "./helpers/factory.js";

const api = () => request(app);
const auth = (t) => ({ Authorization: `Bearer ${t}` });

let admin;
let customer;
let customerToken;

const placeOrder = async (paymentMethod = "cash", product) => {
  const p = product ?? (await makeProduct({ inventory: 10 }));
  await api().post("/api/front/cart").set(auth(customerToken)).send({ productId: p.id, quantity: 1 });
  const res = await api().post("/api/customer/orders").set(auth(customerToken)).send({ shippingAddress: address, paymentMethod });
  return { p, order: res.body.data.order };
};

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(async () => {
  await clearDb();
  admin = await tokenFor(await makeUser({ role: "admin", email: "adm@example.com" }), "admin");
  customer = await makeUser();
  customerToken = await tokenFor(customer);
});

describe("admin orders", () => {
  it("is closed to customers and anonymous users", async () => {
    expect((await api().get("/api/admin/orders")).status).toBe(401);
    expect((await api().get("/api/admin/orders").set(auth(customerToken))).status).toBe(403);
  });

  it("lists with filters and pagination, and shows details", async () => {
    await placeOrder("cash");
    await placeOrder("online");
    await placeOrder("cash");

    const all = await api().get("/api/admin/orders?limit=2").set(auth(admin));
    expect(all.body.meta).toMatchObject({ total: 3, pages: 2 });
    expect(all.body.data[0].user.email).toBe(customer.email);

    expect((await api().get("/api/admin/orders?status=pending").set(auth(admin))).body.data).toHaveLength(1);
    expect((await api().get("/api/admin/orders?paymentMethod=cash").set(auth(admin))).body.data).toHaveLength(2);
    expect((await api().get("/api/admin/orders?orderNumber=ord-000002").set(auth(admin))).body.data).toHaveLength(1);
    expect((await api().get("/api/admin/orders?from=garbage").set(auth(admin))).status).toBe(400);
    expect((await api().get("/api/admin/orders").query({ status: { $ne: "x" } }).set(auth(admin))).status).toBe(200);

    const one = all.body.data[0];
    const detail = await api().get(`/api/admin/orders/${one._id}`).set(auth(admin));
    expect(detail.body.data).toHaveProperty("invoice");
    expect(detail.body.data).toHaveProperty("payments");
  });

  it("walks a cash order through shipped -> delivered and marks it paid on delivery", async () => {
    const { order } = await placeOrder("cash");
    const patch = (status) => api().patch(`/api/admin/orders/${order._id}/status`).set(auth(admin)).send({ status });

    expect((await patch("delivered")).status).toBe(409); // cannot skip shipping
    const shipped = await patch("shipped");
    expect(shipped.body.data).toMatchObject({ status: "shipped" });
    expect(shipped.body.data.shippedAt).toBeTruthy();
    expect((await patch("shipped")).status).toBe(409);

    const delivered = await patch("delivered");
    expect(delivered.body.data).toMatchObject({ status: "delivered", isPaid: true });
    expect(await Invoice.findOne({ order: order._id })).toMatchObject({ status: "paid" });
    expect(await Payment.findOne({ order: order._id })).toMatchObject({ status: "completed" });
    expect((await patch("cancelled")).status).toBe(409); // delivered orders are final
  });

  it("cannot ship an unpaid online order", async () => {
    const { order } = await placeOrder("online");
    const res = await api().patch(`/api/admin/orders/${order._id}/status`).set(auth(admin)).send({ status: "shipped" });
    expect(res.status).toBe(409);
  });

  it("cancels a paid order, restores stock and flags the refund", async () => {
    const { order, p } = await placeOrder("online");
    await Order.updateOne({ _id: order._id }, { isPaid: true, status: "processing" });

    const res = await api().patch(`/api/admin/orders/${order._id}/status`).set(auth(admin)).send({ status: "cancelled", reason: "out of delivery area" });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: "cancelled", refundRequired: true, cancelReason: "out of delivery area" });
    expect((await Product.findById(p.id)).inventory).toBe(10);

    const refunds = await api().get("/api/admin/orders?refundRequired=true").set(auth(admin));
    expect(refunds.body.data).toHaveLength(1);
  });

  it("validates the requested status and the order id", async () => {
    const { order } = await placeOrder("cash");
    expect((await api().patch(`/api/admin/orders/${order._id}/status`).set(auth(admin)).send({ status: "teleported" })).status).toBe(400);
    expect((await api().patch(`/api/admin/orders/${order._id}/status`).set(auth(admin)).send({ status: "processing" })).status).toBe(400);
    expect((await api().patch(`/api/admin/orders/5f1d7f3e1c9d440000a1b2c3/status`).set(auth(admin)).send({ status: "shipped" })).status).toBe(404);
    expect((await api().get("/api/admin/orders/not-an-id").set(auth(admin))).status).toBe(400);
  });
});

describe("admin coupons", () => {
  const body = (o = {}) => ({ code: "welcome10", type: "percentage", value: 10, ...o });

  it("is admin-only", async () => {
    expect((await api().get("/api/admin/coupons").set(auth(customerToken))).status).toBe(403);
  });

  it("creates (upper-casing the code), lists, updates and deletes", async () => {
    const created = await api().post("/api/admin/coupons").set(auth(admin)).send(body({ usageLimit: 5, expiresAt: "2030-01-01" }));
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ code: "WELCOME10", usedCount: 0, isActive: true });

    expect((await api().post("/api/admin/coupons").set(auth(admin)).send(body())).status).toBe(409);
    expect((await api().get("/api/admin/coupons?search=welcome").set(auth(admin))).body.data).toHaveLength(1);

    const id = created.body.data._id;
    const upd = await api().put(`/api/admin/coupons/${id}`).set(auth(admin)).send({ value: 20, isActive: false });
    expect(upd.body.data).toMatchObject({ value: 20, isActive: false });
    expect((await api().put(`/api/admin/coupons/${id}`).set(auth(admin)).send({ code: "NEW" })).status).toBe(400); // empty after stripping
    expect((await api().delete(`/api/admin/coupons/${id}`).set(auth(admin))).status).toBe(200);
    expect(await Coupon.countDocuments()).toBe(0);
  });

  it("validates values", async () => {
    for (const bad of [{ value: 150 }, { value: 0 }, { type: "bogus" }, { code: "a b" }, { value: "10" }, { expiresAt: "not-a-date" }]) {
      expect((await api().post("/api/admin/coupons").set(auth(admin)).send(body(bad))).status).toBe(400);
    }
    // a flat coupon may exceed 100
    expect((await api().post("/api/admin/coupons").set(auth(admin)).send(body({ type: "flat", value: 50000 }))).status).toBe(201);
  });

  it("refuses to delete a coupon that has been used", async () => {
    const c = await Coupon.create({ code: "USED", type: "flat", value: 1000, usedCount: 2 });
    expect((await api().delete(`/api/admin/coupons/${c.id}`).set(auth(admin))).status).toBe(409);
  });
});

describe("admin products (inventory safety)", () => {
  it("cannot overwrite system counters and validates updates", async () => {
    const p = await makeProduct({ inventory: 5 });
    const res = await api().put(`/api/admin/products/${p.id}`).set(auth(admin)).send({ inventory: 8, sold_count: 999, rating: 5, name: "Renamed" });
    expect(res.status).toBe(200);
    const stored = await Product.findById(p.id);
    expect(stored).toMatchObject({ inventory: 8, name: "Renamed", sold_count: 0, rating: 0 });

    expect((await api().put(`/api/admin/products/${p.id}`).set(auth(admin)).send({ status: "bogus" })).status).toBe(400);
    expect((await api().put(`/api/admin/products/${p.id}`).set(auth(admin)).send({ inventory: -3 })).status).toBe(400);
  });
});
