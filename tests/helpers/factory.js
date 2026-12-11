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
