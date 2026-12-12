import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import Product from "../src/models/product.model.js";
import Review from "../src/models/review.model.js";
import Banner from "../src/models/banner.model.js";
import Story from "../src/models/story.model.js";
import PostComment from "../src/models/postComment.model.js";
import { startTestDb, stopTestDb, clearDb } from "./helpers/db.js";
import { makeUser, makeProduct, makeCategory, makeBrand, makePost, makePostCategory, tokenFor } from "./helpers/factory.js";

const api = () => request(app);
const names = (res) => res.body.data.map((p) => p.name);

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearDb);

describe("GET /api/front/products", () => {
  it("lists only available products and never leaks internal fields", async () => {
    await makeProduct({ name: "Visible", inventory: 7, description: "long text" });
    await makeProduct({ name: "Draft", status: "draft" });
    await makeProduct({ name: "Gone", status: "discontinued" });

    const res = await api().get("/api/front/products");
    expect(res.status).toBe(200);
    expect(names(res)).toEqual(["Visible"]);
    expect(res.body.meta).toMatchObject({ total: 1, page: 1, limit: 12, pages: 1 });

    const p = res.body.data[0];
    expect(p).toMatchObject({ finalPrice: 100000, hasDiscount: false, discountPercent: 0, inStock: true });
    for (const hidden of ["inventory", "is_in_stock", "description", "__v", "status", "discount_until"]) expect(p).not.toHaveProperty(hidden);
  });

  it("paginates", async () => {
    for (let i = 0; i < 5; i++) await makeProduct({ name: `P${i}` });
    const res = await api().get("/api/front/products?limit=2&page=3");
    expect(res.body.data).toHaveLength(1);
    expect(res.body.meta).toMatchObject({ total: 5, page: 3, limit: 2, pages: 3 });
  });

  it("searches name/tags/description partially and case-insensitively, treating input literally", async () => {
    await makeProduct({ name: "Samsung Galaxy Phone" });
    await makeProduct({ name: "Plain Chair", tags: ["wooden"] });
    await makeProduct({ name: "گوشی هوشمند" });

    expect(names(await api().get("/api/front/products?q=galax"))).toEqual(["Samsung Galaxy Phone"]);
    expect(names(await api().get("/api/front/products?q=WOOD"))).toEqual(["Plain Chair"]);
    expect(names(await api().get(`/api/front/products?q=${encodeURIComponent("گوش")}`))).toEqual(["گوشی هوشمند"]);
    expect((await api().get("/api/front/products?q=.*")).body.data).toHaveLength(0); // regex chars escaped
  });

  it("filters by category (including sub-categories) and brand; unknown slugs give an empty list", async () => {
    const parent = await makeCategory();
    const child = await makeCategory({ parent: parent._id });
    const grandchild = await makeCategory({ parent: child._id });
    const other = await makeCategory();
    const brand = await makeBrand();
    await makeProduct({ name: "In grandchild", categories: [grandchild._id], brand: brand._id });
    await makeProduct({ name: "In other", categories: [other._id] });
    await makeProduct({ name: "No category" });

    expect(names(await api().get(`/api/front/products?category=${parent.slug}`))).toEqual(["In grandchild"]);
    expect(names(await api().get(`/api/front/products?category=${other.slug}`))).toEqual(["In other"]);
    expect(names(await api().get(`/api/front/products?brand=${brand.slug}`))).toEqual(["In grandchild"]);
    expect((await api().get("/api/front/products?category=nope")).body.data).toEqual([]);
    expect((await api().get("/api/front/products?brand=nope")).body.data).toEqual([]);

    await parent.updateOne({ status: "inactive" });
    expect((await api().get(`/api/front/products?category=${parent.slug}`)).body.data).toEqual([]);
  });

  describe("pricing, filters and sorting use the effective price", () => {
    beforeEach(async () => {
      await makeProduct({ name: "A half price", base_price: 100000, discount: 50, discount_type: "percentage", inventory: 3, sold_count: 5, rating: 4 });
      await makeProduct({ name: "B plain", base_price: 70000, sold_count: 50, rating: 5 });
      await makeProduct({ name: "C cheap", base_price: 60000, inventory: 0, sold_count: 1, rating: 3 });
      await makeProduct({ name: "D flat off", base_price: 90000, discount: 30000, discount_type: "flat", sold_count: 9 });
      await makeProduct({ name: "E expired", base_price: 80000, discount: 90, discount_until: new Date(Date.now() - 1000) });
    });

    it("computes finalPrice, hasDiscount and discountPercent", async () => {
      const byName = Object.fromEntries((await api().get("/api/front/products")).body.data.map((p) => [p.name, p]));
      expect(byName["A half price"]).toMatchObject({ finalPrice: 50000, hasDiscount: true, discountPercent: 50 });
      expect(byName["D flat off"]).toMatchObject({ finalPrice: 60000, hasDiscount: true, discountPercent: 33 });
      expect(byName["E expired"]).toMatchObject({ finalPrice: 80000, hasDiscount: false });
      expect(byName["C cheap"].inStock).toBe(false);
    });

    it("sorts by effective price", async () => {
      expect(names(await api().get("/api/front/products?sort=price_asc"))[0]).toBe("A half price");
      expect(names(await api().get("/api/front/products?sort=price_desc"))[0]).toBe("E expired");
    });

    it("sorts by popularity, rating, discount, newest and oldest", async () => {
      expect(names(await api().get("/api/front/products?sort=popular"))[0]).toBe("B plain");
      expect(names(await api().get("/api/front/products?sort=rating"))[0]).toBe("B plain");
      expect(names(await api().get("/api/front/products?sort=discount"))[0]).toBe("A half price");
      expect(names(await api().get("/api/front/products?sort=newest"))[0]).toBe("E expired");
      expect(names(await api().get("/api/front/products?sort=oldest"))[0]).toBe("A half price");
    });

    it("filters by price range on the discounted price", async () => {
      const res = await api().get("/api/front/products?minPrice=55000&maxPrice=65000&sort=price_asc");
      // C (60000) and D (90000 - 30000 flat = 60000) tie on price; A (50000) and B (70000) fall outside
      expect(names(res).sort()).toEqual(["C cheap", "D flat off"]);
      expect(res.body.meta.total).toBe(2);
    });

    it("filters in-stock and on-sale items, and combines filters", async () => {
      expect((await api().get("/api/front/products?inStock=true")).body.meta.total).toBe(4);
      expect(names(await api().get("/api/front/products?onSale=true&sort=price_asc"))).toEqual(["A half price", "D flat off"]);
      expect(names(await api().get("/api/front/products?onSale=true&inStock=true&maxPrice=55000"))).toEqual(["A half price"]);
    });
  });

  it("shows the same price in the list, the detail page and the cart (rounding edge cases)", async () => {
    const p = await makeProduct({ base_price: 1001, discount: 50, discount_type: "percentage" }); // 500.5
    const q = await makeProduct({ base_price: 99999, discount: 33, discount_type: "percentage" });
    const customerToken = await tokenFor(await makeUser());

    for (const product of [p, q]) {
      const list = (await api().get("/api/front/products?limit=48")).body.data.find((x) => x.slug === product.slug);
      const detail = (await api().get(`/api/front/products/${product.slug}`)).body.data;
      const cart = await api().post("/api/front/cart").set({ Authorization: `Bearer ${customerToken}` }).send({ productId: product.id });
      const unit = cart.body.data.items.find((i) => String(i.productId) === product.id).unitPrice;
      expect(new Set([list.finalPrice, detail.finalPrice, unit]).size).toBe(1);
    }
  });

  it.each([
    ["operator as q", "q[$ne]=x"],
    ["operator as category", "category[$ne]=x"],
    ["repeated q", "q=a&q=b"],
    ["unknown sort", "sort=hacked"],
    ["limit too big", "limit=1000"],
    ["page zero", "page=0"],
    ["bad price", "minPrice=abc"],
    ["inverted range", "minPrice=100&maxPrice=1"],
    ["bad boolean", "inStock=yes"],
  ])("rejects bad query: %s", async (_l, qs) => {
    expect((await api().get(`/api/front/products?${qs}`)).status).toBe(400);
  });
});

describe("product detail, related, suggest", () => {
  it("returns the public detail and hides exact stock unless it is low", async () => {
    const cat = await makeCategory();
    const brand = await makeBrand();
    await makeProduct({ name: "Many", slug: "many", inventory: 50, description: "desc", categories: [cat._id], brand: brand._id, attributes: [{ title: "Color", value: "Red" }], images: ["1.jpg"] });
    await makeProduct({ name: "Few", slug: "few", inventory: 3 });
    await makeProduct({ name: "None", slug: "none", inventory: 0 });

    const many = (await api().get("/api/front/products/many")).body.data;
    expect(many).toMatchObject({ name: "Many", description: "desc", stockLeft: null, inStock: true });
    expect(many.brand.name).toBeTruthy();
    expect(many.categories[0].slug).toBe(cat.slug);
    expect(many.attributes[0]).toMatchObject({ title: "Color", value: "Red" });
    expect(many).not.toHaveProperty("inventory");

    expect((await api().get("/api/front/products/few")).body.data.stockLeft).toBe(3);
    expect((await api().get("/api/front/products/none")).body.data).toMatchObject({ inStock: false, stockLeft: null });
  });

  it("404s for unknown and non-public products", async () => {
    await makeProduct({ slug: "draft-one", status: "draft" });
    expect((await api().get("/api/front/products/draft-one")).status).toBe(404);
    expect((await api().get("/api/front/products/nope")).status).toBe(404);
    expect((await api().get("/api/front/products/nope/related")).status).toBe(404);
  });

  it("related products share a category, exclude the product itself and out-of-stock items", async () => {
    const a = await makeCategory();
    const b = await makeCategory();
    const main = await makeProduct({ slug: "main", categories: [a._id] });
    await makeProduct({ name: "Sibling", categories: [a._id] });
    await makeProduct({ name: "Sold out sibling", categories: [a._id], inventory: 0 });
    await makeProduct({ name: "Stranger", categories: [b._id] });

    const res = await api().get(`/api/front/products/${main.slug}/related`);
    expect(names(res)).toEqual(["Sibling"]);
    const lonely = await makeProduct({ slug: "lonely" });
    expect((await api().get(`/api/front/products/${lonely.slug}/related`)).body.data).toEqual([]);
  });

  it("suggests products by name, needs 2+ characters and returns at most 6", async () => {
    for (let i = 0; i < 8; i++) await makeProduct({ name: `Laptop ${i}` });
    await makeProduct({ name: "Mouse" });
    const res = await api().get("/api/front/products/suggest?q=lap");
    expect(res.body.data).toHaveLength(6);
    expect(res.body.data[0]).toHaveProperty("finalPrice");
    expect(res.body.data[0]).not.toHaveProperty("inventory");
    expect((await api().get("/api/front/products/suggest?q=l")).status).toBe(400);
    expect((await api().get("/api/front/products/suggest")).status).toBe(400);
  });

  it("serves approved reviews only, with first names and a rating distribution", async () => {
    const p = await makeProduct({ slug: "rated", rating: 4.5, num_reviews: 2 });
    const u1 = await makeUser({ name: "Ali Rezaei", email: "ali@secret.com" });
    const u2 = await makeUser({ name: "Sara Karimi" });
    const u3 = await makeUser({ name: "Pending Person" });
    await Review.create({ product: p._id, user: u1._id, rating: 5, comment: "great", status: "approved" });
    await Review.create({ product: p._id, user: u2._id, rating: 4, comment: "good", status: "approved" });
    await Review.create({ product: p._id, user: u3._id, rating: 1, comment: "pending one", status: "pending" });

    const res = await api().get("/api/front/products/rated/reviews");
    expect(res.body.data.summary).toEqual({ average: 4.5, count: 2, distribution: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 1 } });
    expect(res.body.data.reviews).toHaveLength(2);
    expect(res.body.meta.total).toBe(2);
    const json = JSON.stringify(res.body);
    expect(json).not.toContain("secret.com");
    expect(json).not.toContain("Rezaei");
    expect(json).not.toContain("pending one");
    expect(res.body.data.reviews.map((r) => r.userName).sort()).toEqual(["Ali", "Sara"]);
  });
});

describe("categories & brands", () => {
  it("lists active categories flat, or as a tree with product counts", async () => {
    const parent = await makeCategory({ name: "Electronics" });
    const child = await makeCategory({ name: "Phones", parent: parent._id });
    const hidden = await makeCategory({ name: "Hidden", status: "inactive" });
    const underHidden = await makeCategory({ name: "UnderHidden", parent: hidden._id });
    await makeProduct({ categories: [child._id] });
    await makeProduct({ categories: [child._id] });
    await makeProduct({ categories: [child._id], status: "draft" });

    const flat = await api().get("/api/front/categories");
    expect(flat.body.data.map((c) => c.name).sort()).toEqual(["Electronics", "Phones", "UnderHidden"]);

    const tree = (await api().get("/api/front/categories?tree=true")).body.data;
    expect(tree).toHaveLength(1);
    expect(tree[0]).toMatchObject({ name: "Electronics", productCount: 0 });
    expect(tree[0].children[0]).toMatchObject({ name: "Phones", productCount: 2, children: [] });
    expect(JSON.stringify(tree)).not.toContain(underHidden.name);
    expect((await api().get("/api/front/categories?tree=maybe")).status).toBe(400);
  });

  it("shows a category with children and breadcrumb, and its products including sub-categories", async () => {
    const root = await makeCategory({ name: "Root" });
    const mid = await makeCategory({ name: "Mid", parent: root._id });
    const leaf = await makeCategory({ name: "Leaf", parent: mid._id });
    await makeProduct({ name: "Leaf product", categories: [leaf._id], base_price: 5000 });
    await makeProduct({ name: "Mid product", categories: [mid._id], base_price: 9000 });

    const res = await api().get(`/api/front/categories/${leaf.slug}`);
    expect(res.body.data.breadcrumb.map((c) => c.name)).toEqual(["Root", "Mid"]);
    const midRes = await api().get(`/api/front/categories/${mid.slug}`);
    expect(midRes.body.data.children.map((c) => c.name)).toEqual(["Leaf"]);

    const products = await api().get(`/api/front/categories/${mid.slug}/products?sort=price_asc`);
    expect(names(products)).toEqual(["Leaf product", "Mid product"]);
    expect(names(await api().get(`/api/front/categories/${leaf.slug}/products`))).toEqual(["Leaf product"]);
    expect((await api().get("/api/front/categories/nope")).status).toBe(404);
    expect((await api().get("/api/front/categories/nope/products")).status).toBe(404);
  });

  it("lists active brands only", async () => {
    const b = await makeBrand({ name: "Acme" });
    await makeBrand({ name: "Ghost", status: "inactive" });
    const list = await api().get("/api/front/brands");
    expect(list.body.data.map((x) => x.name)).toEqual(["Acme"]);
    expect((await api().get(`/api/front/brands/${b.slug}`)).body.data.name).toBe("Acme");
    expect((await api().get("/api/front/brands/ghost")).status).toBe(404);
  });
});

describe("home", () => {
  it("is empty-safe", async () => {
    const res = await api().get("/api/front/home");
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ banners: { home_top: [], home_middle: [], home_bottom: [] }, stories: [], categories: [], newest: [], bestSellers: [], onSale: [], posts: [] });
  });

  it("assembles banners, stories, categories, product sections and posts", async () => {
    await Banner.create([
      { title: "top", image: "a.jpg", position: "home_top" },
      { title: "mid", image: "b.jpg", position: "home_middle" },
      { title: "off", image: "c.jpg", position: "home_top", status: "inactive" },
    ]);
    await Story.create([
      { title: "live", image: "s.jpg" },
      { title: "expired", image: "s.jpg", expires_at: new Date(Date.now() - 1000) },
      { title: "future", image: "s.jpg", expires_at: new Date(Date.now() + 86400000) },
    ]);
    const root = await makeCategory();
    await makeCategory({ parent: root._id });
    await makeProduct({ name: "Hot", sold_count: 99 });
    await makeProduct({ name: "Sale", discount: 20 });
    await makeProduct({ name: "Sold out", inventory: 0, sold_count: 500 });
    await makePost({ title: "Published" });
    await makePost({ title: "Draft post", published: false });

    const { data } = (await api().get("/api/front/home")).body;
    expect(data.banners.home_top.map((b) => b.title)).toEqual(["top"]);
    expect(data.banners.home_middle).toHaveLength(1);
    expect(data.stories.map((s) => s.title).sort()).toEqual(["future", "live"]);
    expect(data.categories).toHaveLength(1);
    expect(data.bestSellers[0].name).toBe("Hot"); // sold-out items are not promoted
    expect(data.bestSellers.map((p) => p.name)).not.toContain("Sold out");
    expect(data.onSale.map((p) => p.name)).toEqual(["Sale"]);
    expect(data.newest).toHaveLength(2);
    expect(data.posts.map((p) => p.title)).toEqual(["Published"]);
  });
});

describe("blog", () => {
  it("lists published posts with excerpts and exposes only the author's name", async () => {
    const cat = await makePostCategory();
    const author = await makeUser({ role: "admin", name: "Sara Author", email: "sara@private.com" });
    await makePost({ title: "One", category: cat, author, content: `<h1>Title</h1><p>${"word ".repeat(80)}</p>` });
    await makePost({ title: "Secret draft", published: false });
    await makePost({ title: "Elsewhere" });

    const res = await api().get(`/api/front/posts?category=${cat.slug}`);
    expect(res.body.data.map((p) => p.title)).toEqual(["One"]);
    const post = res.body.data[0];
    expect(post.authorName).toBe("Sara Author");
    expect(post.excerpt.length).toBeLessThanOrEqual(160);
    expect(post.excerpt).not.toContain("<");
    expect(post).not.toHaveProperty("content");
    expect(JSON.stringify(res.body)).not.toContain("private.com");

    expect((await api().get("/api/front/posts?q=else")).body.data.map((p) => p.title)).toEqual(["Elsewhere"]);
    expect((await api().get("/api/front/posts?category=nope")).body.data).toEqual([]);
    expect((await api().get("/api/front/posts/categories")).body.data.length).toBeGreaterThan(0);
  });

  it("shows a published post and 404s for drafts and bad ids", async () => {
    const post = await makePost({ title: "Full", content: "<p>full text</p>" });
    const draft = await makePost({ published: false });
    const res = await api().get(`/api/front/posts/${post.id}`);
    expect(res.body.data).toMatchObject({ title: "Full", content: "<p>full text</p>" });
    expect((await api().get(`/api/front/posts/${draft.id}`)).status).toBe(404);
    expect((await api().get("/api/front/posts/not-an-id")).status).toBe(400);
  });

  it("serves approved comments only", async () => {
    const post = await makePost();
    const u = await makeUser({ name: "Reza Ahmadi", email: "reza@private.com" });
    await PostComment.create([
      { post: post._id, user: u._id, content: "visible", status: "approved" },
      { post: post._id, user: u._id, content: "waiting", status: "pending" },
      { post: post._id, user: u._id, content: "nope", status: "rejected" },
    ]);
    const res = await api().get(`/api/front/posts/${post.id}/comments`);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ content: "visible", userName: "Reza" });
    expect(JSON.stringify(res.body)).not.toContain("private.com");
    const draft = await makePost({ published: false });
    expect((await api().get(`/api/front/posts/${draft.id}/comments`)).status).toBe(404);
  });
});
