import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import Address from "../src/models/address.model.js";
import Order from "../src/models/order.model.js";
import Product from "../src/models/product.model.js";
import Review from "../src/models/review.model.js";
import PostComment from "../src/models/postComment.model.js";
import { startTestDb, stopTestDb, clearDb } from "./helpers/db.js";
import { makeUser, makeProduct, makePost, tokenFor, buyProduct, address } from "./helpers/factory.js";

const api = () => request(app);
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const OID = "5f1d7f3e1c9d440000a1b2c3";

let user;
let token;
let adminToken;

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(async () => {
  await clearDb();
  user = await makeUser();
  token = await tokenFor(user);
  adminToken = await tokenFor(await makeUser({ role: "admin", email: "adm@example.com" }), "admin");
});

describe("addresses", () => {
  const body = (o = {}) => ({ title: "Home", recipient: "Ali Rezaei", phone: "09121234567", city: "Tehran", address: "Azadi St, No 10", postalCode: "1234567890", ...o });
  const add = (o, t = token) => api().post("/api/customer/addresses").set(auth(t)).send(body(o));
  const defaults = async () => Address.countDocuments({ user: user._id, isDefault: true });

  it("requires a customer account", async () => {
    expect((await api().get("/api/customer/addresses")).status).toBe(401);
    expect((await api().get("/api/customer/addresses").set(auth(adminToken))).status).toBe(403);
  });

  it("makes the first address the default and keeps exactly one default", async () => {
    const first = (await add()).body.data;
    expect(first.isDefault).toBe(true);
    const second = (await add({ title: "Work" })).body.data;
    expect(second.isDefault).toBe(false);
    expect(await defaults()).toBe(1);

    const third = (await add({ title: "Gym", isDefault: true })).body.data;
    expect(third.isDefault).toBe(true);
    expect(await defaults()).toBe(1);

    await api().patch(`/api/customer/addresses/${first._id}/default`).set(auth(token)).expect(200);
    const list = (await api().get("/api/customer/addresses").set(auth(token))).body.data;
    expect(list[0]._id).toBe(first._id); // default is listed first
    expect(list.filter((a) => a.isDefault)).toHaveLength(1);
  });

  it("normalizes phone and postal code and ignores a forged owner", async () => {
    const res = await add({ phone: "+98 912 123 4567", postalCode: "۱۲۳۴۵ ۶۷۸۹۰", user: OID });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ phone: "09121234567", postalCode: "1234567890", user: user.id });
  });

  it.each([
    ["short postal code", { postalCode: "123" }],
    ["bad phone", { phone: "12345" }],
    ["missing city", { city: undefined }],
    ["tiny address", { address: "ab" }],
    ["operator injection", { city: { $ne: "" } }],
  ])("validates: %s", async (_l, o) => expect((await add(o)).status).toBe(400));

  it("updates, but refuses to un-default the default address directly", async () => {
    const a = (await add()).body.data;
    const b = (await add({ title: "B" })).body.data;
    const upd = await api().put(`/api/customer/addresses/${b._id}`).set(auth(token)).send({ city: "Shiraz", isDefault: true });
    expect(upd.body.data).toMatchObject({ city: "Shiraz", isDefault: true });
    expect(await defaults()).toBe(1);
    expect((await api().put(`/api/customer/addresses/${b._id}`).set(auth(token)).send({ isDefault: false })).status).toBe(400);
    expect((await api().put(`/api/customer/addresses/${a._id}`).set(auth(token)).send({})).status).toBe(400);
  });

  it("promotes another address when the default one is deleted", async () => {
    const a = (await add()).body.data;
    await add({ title: "B" });
    await api().delete(`/api/customer/addresses/${a._id}`).set(auth(token)).expect(200);
    expect(await Address.countDocuments({ user: user._id })).toBe(1);
    expect(await defaults()).toBe(1);
  });

  it("keeps addresses private per user", async () => {
    const mine = (await add()).body.data;
    const other = await tokenFor(await makeUser());
    for (const r of [
      api().get(`/api/customer/addresses/${mine._id}`).set(auth(other)),
      api().put(`/api/customer/addresses/${mine._id}`).set(auth(other)).send({ city: "Hack" }),
      api().patch(`/api/customer/addresses/${mine._id}/default`).set(auth(other)),
      api().delete(`/api/customer/addresses/${mine._id}`).set(auth(other)),
    ]) expect((await r).status).toBe(404);
    expect((await api().get("/api/customer/addresses").set(auth(other))).body.data).toEqual([]);
    expect((await Address.findById(mine._id)).city).toBe("Tehran");
  });

  it("limits the number of saved addresses", async () => {
    for (let i = 0; i < 10; i++) expect((await add({ title: `A${i}` })).status).toBe(201);
    expect((await add({ title: "one too many" })).status).toBe(409);
  });

  describe("checkout with a saved address", () => {
    const checkoutWith = async (extra) => {
      const p = await makeProduct();
      await api().post("/api/front/cart").set(auth(token)).send({ productId: p.id });
      return api().post("/api/customer/orders").set(auth(token)).send({ paymentMethod: "cash", ...extra });
    };

    it("snapshots the address into the order", async () => {
      const saved = (await add({ recipient: "Sara Karimi" })).body.data;
      const res = await checkoutWith({ addressId: saved._id });
      expect(res.status).toBe(201);
      expect(res.body.data.order.shippingAddress).toMatchObject({ recipient: "Sara Karimi", city: "Tehran", postalCode: "1234567890", phone: "09121234567" });

      await api().put(`/api/customer/addresses/${saved._id}`).set(auth(token)).send({ city: "Moved" });
      expect((await Order.findById(res.body.data.order._id)).shippingAddress.city).toBe("Tehran"); // history is not rewritten
    });

    it("rejects someone else's address, a missing address, and ambiguous input", async () => {
      const otherUser = await makeUser();
      const foreign = await Address.create({ user: otherUser._id, recipient: "X Y", phone: "09121234567", city: "Qom", address: "Somewhere 12", postalCode: "1234567890" });
      expect((await checkoutWith({ addressId: foreign.id })).status).toBe(404);
      expect((await checkoutWith({})).status).toBe(400);
      expect((await checkoutWith({ addressId: OID, shippingAddress: address })).status).toBe(400);
      expect((await checkoutWith({ shippingAddress: address })).status).toBe(201); // inline address still works
    });
  });
});

describe("wishlist", () => {
  const add = (productId, t = token) => api().post("/api/customer/wishlist").set(auth(t)).send({ productId });

  it("adds idempotently, lists newest first with live prices, and removes", async () => {
    const a = await makeProduct({ name: "A", base_price: 1000, discount: 50 });
    const b = await makeProduct({ name: "B" });
    await add(a.id);
    await add(a.id);
    const res = await add(b.id);
    expect(res.body.data.count).toBe(2);

    const list = (await api().get("/api/customer/wishlist").set(auth(token))).body.data;
    expect(list.items.map((p) => p.name)).toEqual(["B", "A"]);
    expect(list.items[1]).toMatchObject({ finalPrice: 500, hasDiscount: true });
    expect(list.items[0]).not.toHaveProperty("inventory");

    const del = await api().delete(`/api/customer/wishlist/${a.id}`).set(auth(token));
    expect(del.body.data.items.map((p) => p.name)).toEqual(["B"]);
  });

  it("hides products that stopped being available, and rejects drafts/unknown/bad ids", async () => {
    const a = await makeProduct({ name: "A" });
    await add(a.id);
    await Product.updateOne({ _id: a._id }, { status: "discontinued" });
    expect((await api().get("/api/customer/wishlist").set(auth(token))).body.data.count).toBe(0);

    const draft = await makeProduct({ status: "draft" });
    expect((await add(draft.id)).status).toBe(404);
    expect((await add(OID)).status).toBe(404);
    expect((await add("abc")).status).toBe(400);
    expect((await api().post("/api/customer/wishlist").set(auth(token)).send({ productId: { $ne: null } })).status).toBe(400);
  });

  it("is private and customer-only", async () => {
    const a = await makeProduct();
    await add(a.id);
    const other = await tokenFor(await makeUser());
    expect((await api().get("/api/customer/wishlist").set(auth(other))).body.data.count).toBe(0);
    expect((await api().get("/api/customer/wishlist")).status).toBe(401);
    expect((await api().get("/api/customer/wishlist").set(auth(adminToken))).status).toBe(403);
  });
});

describe("product reviews", () => {
  const post = (body, t = token) => api().post("/api/customer/reviews").set(auth(t)).send(body);
  const moderate = (id, status) => api().patch(`/api/admin/reviews/${id}/status`).set(auth(adminToken)).send({ status });
  const stats = async (p) => {
    const { rating, num_reviews } = await Product.findById(p.id);
    return { rating, num_reviews };
  };

  it("only buyers of delivered/paid orders may review", async () => {
    const p = await makeProduct();
    expect((await post({ productId: p.id, rating: 5, comment: "never bought" })).status).toBe(403);

    await buyProduct(token, p, { deliver: false }); // unpaid, still processing
    expect((await post({ productId: p.id, rating: 5, comment: "not yet delivered" })).status).toBe(403);

    const cancelled = await makeProduct();
    const order = await buyProduct(token, cancelled, { deliver: false });
    await Order.updateOne({ _id: order._id }, { status: "cancelled", isPaid: true });
    expect((await post({ productId: cancelled.id, rating: 5, comment: "cancelled order" })).status).toBe(403);

    const delivered = await makeProduct();
    await buyProduct(token, delivered);
    expect((await post({ productId: delivered.id, rating: 5, comment: "delivered, fine" })).status).toBe(201);
  });

  it("creates pending reviews that stay invisible until approved, then drive the product rating", async () => {
    const p = await makeProduct({ slug: "rate-me" });
    await buyProduct(token, p);
    const created = await post({ productId: p.id, rating: 4, title: "Good", comment: "works well" });
    expect(created.body.data).toMatchObject({ status: "pending", verifiedPurchase: true, user: user.id });
    expect(await stats(p)).toEqual({ rating: 0, num_reviews: 0 });
    expect((await api().get("/api/front/products/rate-me/reviews")).body.data.reviews).toHaveLength(0);

    expect((await moderate(created.body.data._id, "approved")).status).toBe(200);
    expect(await stats(p)).toEqual({ rating: 4, num_reviews: 1 });
    expect((await api().get("/api/front/products/rate-me/reviews")).body.data.reviews).toHaveLength(1);

    // a second buyer averages in
    const other = await makeUser({ name: "Sara" });
    const t2 = await tokenFor(other);
    await buyProduct(t2, p);
    const second = await post({ productId: p.id, rating: 5, comment: "excellent" }, t2);
    await moderate(second.body.data._id, "approved");
    expect(await stats(p)).toEqual({ rating: 4.5, num_reviews: 2 });

    await moderate(second.body.data._id, "rejected");
    expect(await stats(p)).toEqual({ rating: 4, num_reviews: 1 });
  });

  it("allows one review per product per user", async () => {
    const p = await makeProduct();
    await buyProduct(token, p);
    expect((await post({ productId: p.id, rating: 5, comment: "first" })).status).toBe(201);
    expect((await post({ productId: p.id, rating: 1, comment: "second" })).status).toBe(409);
    expect(await Review.countDocuments({ product: p._id })).toBe(1);
  });

  it("sends edited reviews back to moderation and removes them from the rating until re-approved", async () => {
    const p = await makeProduct();
    await buyProduct(token, p);
    const id = (await post({ productId: p.id, rating: 5, comment: "great" })).body.data._id;
    await moderate(id, "approved");
    expect(await stats(p)).toEqual({ rating: 5, num_reviews: 1 });

    const upd = await api().put(`/api/customer/reviews/${id}`).set(auth(token)).send({ rating: 3, comment: "changed my mind" });
    expect(upd.body.data).toMatchObject({ rating: 3, status: "pending" });
    expect(await stats(p)).toEqual({ rating: 0, num_reviews: 0 });

    await moderate(id, "approved");
    expect(await stats(p)).toEqual({ rating: 3, num_reviews: 1 });
  });

  it("lets owners delete (recalculating) and nobody else touch their review", async () => {
    const p = await makeProduct();
    await buyProduct(token, p);
    const id = (await post({ productId: p.id, rating: 5, comment: "mine" })).body.data._id;
    await moderate(id, "approved");

    const other = await tokenFor(await makeUser());
    expect((await api().put(`/api/customer/reviews/${id}`).set(auth(other)).send({ rating: 1 })).status).toBe(404);
    expect((await api().delete(`/api/customer/reviews/${id}`).set(auth(other))).status).toBe(404);

    expect((await api().get("/api/customer/reviews").set(auth(token))).body.data).toHaveLength(1);
    await api().delete(`/api/customer/reviews/${id}`).set(auth(token)).expect(200);
    expect(await stats(p)).toEqual({ rating: 0, num_reviews: 0 });
  });

  it("validates input and protects moderation", async () => {
    const p = await makeProduct();
    await buyProduct(token, p);
    for (const bad of [{ rating: 0 }, { rating: 6 }, { rating: 4.5 }, { rating: "5" }, { comment: "x" }, { productId: "abc" }, { productId: { $ne: null } }]) {
      expect((await post({ productId: p.id, rating: 5, comment: "valid text", ...bad })).status).toBe(400);
    }
    expect((await post({ productId: OID, rating: 5, comment: "valid text" })).status).toBe(404);

    const id = (await post({ productId: p.id, rating: 5, comment: "valid text" })).body.data._id;
    expect((await api().patch(`/api/admin/reviews/${id}/status`).set(auth(token)).send({ status: "approved" })).status).toBe(403);
    expect((await moderate(id, "bogus")).status).toBe(400);
    expect((await moderate(OID, "approved")).status).toBe(404);

    const list = await api().get("/api/admin/reviews?status=pending").set(auth(adminToken));
    expect(list.body.data[0]).toMatchObject({ comment: "valid text" });
    expect(list.body.data[0].product.name).toBeTruthy();
    expect((await api().delete(`/api/admin/reviews/${id}`).set(auth(adminToken))).status).toBe(200);
  });
});

describe("blog comments", () => {
  it("are moderated: pending -> approved shows publicly", async () => {
    const post = await makePost();
    const res = await api().post(`/api/customer/posts/${post.id}/comments`).set(auth(token)).send({ content: "nice article" });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe("pending");
    expect((await api().get(`/api/front/posts/${post.id}/comments`)).body.data).toHaveLength(0);

    await api().patch(`/api/admin/post-comments/${res.body.data._id}/status`).set(auth(adminToken)).send({ status: "approved" }).expect(200);
    expect((await api().get(`/api/front/posts/${post.id}/comments`)).body.data).toHaveLength(1);

    const pending = await api().get("/api/admin/post-comments?status=pending").set(auth(adminToken));
    expect(pending.body.data).toHaveLength(0);
  });

  it("cannot target unpublished posts, needs real content and a customer account", async () => {
    const draft = await makePost({ published: false });
    expect((await api().post(`/api/customer/posts/${draft.id}/comments`).set(auth(token)).send({ content: "hello" })).status).toBe(404);
    const post = await makePost();
    expect((await api().post(`/api/customer/posts/${post.id}/comments`).set(auth(token)).send({ content: "x" })).status).toBe(400);
    expect((await api().post(`/api/customer/posts/${post.id}/comments`).send({ content: "hello" })).status).toBe(401);
    expect((await api().post(`/api/customer/posts/${post.id}/comments`).set(auth(adminToken)).send({ content: "hello" })).status).toBe(403);
  });

  it("lets users list and delete only their own comments", async () => {
    const post = await makePost();
    const mine = await PostComment.create({ post: post._id, user: user._id, content: "mine" });
    const theirs = await PostComment.create({ post: post._id, user: (await makeUser())._id, content: "theirs" });

    const list = await api().get("/api/customer/posts/comments").set(auth(token));
    expect(list.body.data.map((c) => c.content)).toEqual(["mine"]);
    expect((await api().delete(`/api/customer/posts/comments/${theirs.id}`).set(auth(token))).status).toBe(404);
    expect((await api().delete(`/api/customer/posts/comments/${mine.id}`).set(auth(token))).status).toBe(200);
    expect(await PostComment.countDocuments()).toBe(1);
  });

  it("moderation endpoints are admin-only", async () => {
    expect((await api().get("/api/admin/post-comments").set(auth(token))).status).toBe(403);
    expect((await api().patch(`/api/admin/post-comments/${OID}/status`).set(auth(adminToken)).send({ status: "approved" })).status).toBe(404);
  });
});

describe("customer dashboard", () => {
  it("summarises orders, spending, addresses, wishlist and reviews", async () => {
    let res = await api().get("/api/customer/dashboard").set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.data.orders).toMatchObject({ total: 0, totalSpent: 0, recent: [] });

    const a = await makeProduct({ base_price: 100000, inventory: 10 });
    const b = await makeProduct({ base_price: 50000, inventory: 10 });
    const c = await makeProduct({ base_price: 20000, inventory: 10 });
    await buyProduct(token, a); // delivered + paid
    const paid = await buyProduct(token, b, { deliver: false });
    await Order.updateOne({ _id: paid._id }, { isPaid: true }); // paid, still processing
    const cancelled = await buyProduct(token, c, { deliver: false });
    await Order.updateOne({ _id: cancelled._id }, { status: "cancelled", isPaid: true });

    await api().post("/api/customer/addresses").set(auth(token)).send({ recipient: "Ali R", phone: "09121234567", city: "Tehran", address: "Azadi St 10", postalCode: "1234567890" });
    await api().post("/api/customer/wishlist").set(auth(token)).send({ productId: a.id });
    await api().post("/api/customer/reviews").set(auth(token)).send({ productId: a.id, rating: 5, comment: "great stuff" });

    res = await api().get("/api/customer/dashboard").set(auth(token));
    const d = res.body.data;
    expect(d.orders.total).toBe(3);
    expect(d.orders.byStatus).toMatchObject({ delivered: 1, processing: 1, cancelled: 1, pending: 0 });
    expect(d.orders.totalSpent).toBe(150000); // cancelled order not counted
    expect(d.orders.recent).toHaveLength(3);
    expect(d).toMatchObject({ addresses: 1, wishlist: 1, reviews: 1 });
    expect(d.user.email).toBe(user.email);
    expect(JSON.stringify(d)).not.toMatch(/password|refreshTokens/);
  });

  it("is customer-only and sees only its own data", async () => {
    expect((await api().get("/api/customer/dashboard")).status).toBe(401);
    expect((await api().get("/api/customer/dashboard").set(auth(adminToken))).status).toBe(403);
    await buyProduct(token, await makeProduct());
    const other = await tokenFor(await makeUser());
    expect((await api().get("/api/customer/dashboard").set(auth(other))).body.data.orders.total).toBe(0);
  });
});
