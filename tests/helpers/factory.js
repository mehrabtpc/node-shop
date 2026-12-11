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
