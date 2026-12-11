import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { startTestDb, stopTestDb, clearDb } from "./helpers/db.js";
import { makeUser, makeProduct, tokenFor } from "./helpers/factory.js";

const api = () => request(app);
const auth = (t) => ({ Authorization: `Bearer ${t}` });
let token;

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(async () => {
  await clearDb();
  token = await tokenFor(await makeUser());
});

describe("cart", () => {
  it("requires a customer account", async () => {
    expect((await api().get("/api/front/cart")).status).toBe(401);
    const admin = await makeUser({ role: "admin" });
    expect((await api().get("/api/front/cart").set(auth(await tokenFor(admin, "admin")))).status).toBe(403);
  });

  it("starts empty", async () => {
    const res = await api().get("/api/front/cart").set(auth(token));
    expect(res.body.data).toEqual({ items: [], itemsPrice: 0, totalQuantity: 0 });
  });

  it("adds products, merges quantities and prices them server-side", async () => {
    const p = await makeProduct({ base_price: 200000, discount: 10, discount_type: "percentage", inventory: 5 });
    await api().post("/api/front/cart").set(auth(token)).send({ productId: p.id, quantity: 2 }).expect(200);
    const res = await api().post("/api/front/cart").set(auth(token)).send({ productId: p.id }).expect(200);

    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0]).toMatchObject({ quantity: 3, unitPrice: 180000, lineTotal: 540000, available: true });
    expect(res.body.data.itemsPrice).toBe(540000);
  });

  it("ignores a client-supplied price", async () => {
    const p = await makeProduct({ base_price: 100000 });
    const res = await api().post("/api/front/cart").set(auth(token)).send({ productId: p.id, quantity: 1, price: 1 });
    expect(res.body.data.items[0].unitPrice).toBe(100000);
  });

  it("refuses more than the stock, unavailable and unknown products", async () => {
    const p = await makeProduct({ inventory: 2 });
    await api().post("/api/front/cart").set(auth(token)).send({ productId: p.id, quantity: 3 }).expect(409);
    await api().post("/api/front/cart").set(auth(token)).send({ productId: p.id, quantity: 2 }).expect(200);
    await api().post("/api/front/cart").set(auth(token)).send({ productId: p.id, quantity: 1 }).expect(409);

    const sold = await makeProduct({ inventory: 0 });
    await api().post("/api/front/cart").set(auth(token)).send({ productId: sold.id }).expect(409);
    const draft = await makeProduct({ status: "draft" });
    await api().post("/api/front/cart").set(auth(token)).send({ productId: draft.id }).expect(404);
    await api().post("/api/front/cart").set(auth(token)).send({ productId: "5f1d7f3e1c9d440000a1b2c3" }).expect(404);
  });

  it.each([
    ["zero", { quantity: 0 }],
    ["negative", { quantity: -1 }],
    ["fraction", { quantity: 1.5 }],
    ["string", { quantity: "2" }],
    ["huge", { quantity: 1000 }],
    ["bad id", { productId: "abc" }],
    ["operator id", { productId: { $ne: null } }],
  ])("validates input: %s", async (_l, override) => {
    const p = await makeProduct();
    const res = await api().post("/api/front/cart").set(auth(token)).send({ productId: p.id, quantity: 1, ...override });
    expect(res.status).toBe(400);
  });

  it("updates, removes and clears items", async () => {
    const a = await makeProduct({ inventory: 5 });
    const b = await makeProduct({ inventory: 5 });
    await api().post("/api/front/cart").set(auth(token)).send({ productId: a.id });
    await api().post("/api/front/cart").set(auth(token)).send({ productId: b.id });

    const up = await api().put(`/api/front/cart/${a.id}`).set(auth(token)).send({ quantity: 4 }).expect(200);
    expect(up.body.data.items.find((i) => i.productId === a.id).quantity).toBe(4);
    await api().put(`/api/front/cart/${a.id}`).set(auth(token)).send({ quantity: 6 }).expect(409);
    await api().put(`/api/front/cart/5f1d7f3e1c9d440000a1b2c3`).set(auth(token)).send({ quantity: 1 }).expect(404);

    const del = await api().delete(`/api/front/cart/${a.id}`).set(auth(token)).expect(200);
    expect(del.body.data.items).toHaveLength(1);
    const clear = await api().delete("/api/front/cart").set(auth(token)).expect(200);
    expect(clear.body.data.items).toHaveLength(0);
  });

  it("flags items that became unavailable or exceed stock and leaves them out of the total", async () => {
    const p = await makeProduct({ inventory: 5, base_price: 1000 });
    await api().post("/api/front/cart").set(auth(token)).send({ productId: p.id, quantity: 4 });
    p.inventory = 2;
    await p.save();

    const res = await api().get("/api/front/cart").set(auth(token));
    expect(res.body.data.items[0]).toMatchObject({ available: false, problem: "insufficient_stock", stock: 2 });
    expect(res.body.data.itemsPrice).toBe(0);
  });

  it("keeps carts separate per user", async () => {
    const p = await makeProduct();
    await api().post("/api/front/cart").set(auth(token)).send({ productId: p.id });
    const other = await tokenFor(await makeUser());
    expect((await api().get("/api/front/cart").set(auth(other))).body.data.items).toHaveLength(0);
  });
});
