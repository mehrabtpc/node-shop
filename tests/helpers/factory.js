import User from "../../src/models/user.model.js";

export const PASSWORD = "Passw0rd!x";
let counter = 0;

export const makeUser = (overrides = {}) =>
  User.create({
    name: "Test User",
    email: `user${++counter}_${Date.now()}@example.com`,
    password: PASSWORD,
    role: "customer",
    ...overrides,
  });

import Product from "../../src/models/product.model.js";
import request from "supertest";
import app from "../../src/app.js";

let productCounter = 0;
export const makeProduct = (overrides = {}) =>
  Product.create({
    name: `Product ${++productCounter}`,
    slug: `product-${productCounter}-${Date.now()}`,
    base_price: 100000,
    inventory: 10,
    status: "available",
    main_image: "img.jpg",
    ...overrides,
  });

export const tokenFor = async (user, portal = "customer") => {
  const url = portal === "admin" ? "/api/admin/auth/login" : "/api/customer/users/login";
  const res = await request(app).post(url).send({ email: user.email, password: PASSWORD });
  return res.body.data.accessToken;
};

export const address = {
  address: "تهران، خیابان آزادی، پلاک ۱۰",
  city: "تهران",
  postalCode: "1234567890",
  phone: "09121234567",
};

import Category from "../../src/models/category.model.js";
import Brand from "../../src/models/brand.model.js";
import Post from "../../src/models/post.model.js";
import PostCategory from "../../src/models/postCategory.model.js";
import Order from "../../src/models/order.model.js";

let seq = 0;
export const makeCategory = (overrides = {}) => {
  seq += 1;
  return Category.create({ name: `Category ${seq}`, slug: `category-${seq}-${Date.now()}`, ...overrides });
};
export const makeBrand = (overrides = {}) => {
  seq += 1;
  return Brand.create({ name: `Brand ${seq}`, slug: `brand-${seq}-${Date.now()}`, image: "b.jpg", ...overrides });
};
export const makePostCategory = (overrides = {}) => {
  seq += 1;
  return PostCategory.create({ name: `Topic ${seq}`, slug: `topic-${seq}-${Date.now()}`, ...overrides });
};
export const makePost = async (overrides = {}) => {
  const author = overrides.author ?? (await makeUser({ role: "admin", name: "Sara Author" }));
  const category = overrides.category ?? (await makePostCategory());
  return Post.create({ title: "A post", content: "<p>Hello <b>world</b></p>", published: true, ...overrides, author: author._id ?? author, category: category._id ?? category });
};

/** Real purchase through the API, then mark it delivered (so the buyer may review). */
export const buyProduct = async (token, product, { deliver = true } = {}) => {
  await request(app).post("/api/front/cart").set({ Authorization: `Bearer ${token}` }).send({ productId: product.id, quantity: 1 });
  const res = await request(app)
    .post("/api/customer/orders")
    .set({ Authorization: `Bearer ${token}` })
    .send({ shippingAddress: address, paymentMethod: "cash" });
  const order = res.body.data.order;
  if (deliver) await Order.updateOne({ _id: order._id }, { status: "delivered", isPaid: true });
  return order;
};
