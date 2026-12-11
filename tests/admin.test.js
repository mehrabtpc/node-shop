import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import User from "../src/models/user.model.js";
import { startTestDb, stopTestDb, clearDb } from "./helpers/db.js";
import { makeUser, PASSWORD } from "./helpers/factory.js";

const api = () => request(app);
const bearer = (t) => ({ Authorization: `Bearer ${t}` });

const loginAdminToken = async (email) => {
  const res = await api().post("/api/admin/auth/login").send({ email, password: PASSWORD });
  return res.body.data?.accessToken;
};

let superToken;
let superAdmin;

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(async () => {
  await clearDb();
  superAdmin = await makeUser({ email: "root@example.com", role: "super_admin" });
  superToken = await loginAdminToken("root@example.com");
});

describe("admin auth", () => {
  it("has no public admin registration", async () => {
    const res = await api().post("/api/admin/auth/register").send({ name: "Evil", email: "e@example.com", password: PASSWORD });
    expect(res.status).toBe(404);
  });

  it("logs in admins and exposes the profile", async () => {
    expect(superToken).toBeTruthy();
    const res = await api().get("/api/admin/auth/profile").set(bearer(superToken));
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe("super_admin");
    expect(res.body.data.password).toBeUndefined();
  });

  it("customers cannot log in to the admin portal", async () => {
    await makeUser({ email: "c@example.com" });
    const res = await api().post("/api/admin/auth/login").send({ email: "c@example.com", password: PASSWORD });
    expect(res.status).toBe(401);
  });

  it("admin refresh works and rejects customer refresh tokens", async () => {
    const login = await api().post("/api/admin/auth/login").send({ email: "root@example.com", password: PASSWORD });
    expect((await api().post("/api/admin/auth/refresh").send({ refreshToken: login.body.data.refreshToken })).status).toBe(200);

    await makeUser({ email: "c@example.com" });
    const c = await api().post("/api/customer/users/login").send({ email: "c@example.com", password: PASSWORD });
    expect((await api().post("/api/admin/auth/refresh").send({ refreshToken: c.body.data.refreshToken })).status).toBe(401);
  });

  it("protects the dashboard", async () => {
    expect((await api().get("/api/admin/dashboard")).status).toBe(401);
    expect((await api().get("/api/admin/dashboard").set(bearer(superToken))).status).toBe(200);
  });
});

describe("admin management (/api/admin/admins)", () => {
  const newAdmin = (o = {}) => ({ name: "Second Admin", email: "second@example.com", password: PASSWORD, ...o });

  it("is closed to anonymous users, customers and plain admins", async () => {
    expect((await api().get("/api/admin/admins")).status).toBe(401);

    await makeUser({ email: "c@example.com" });
    const customer = (await api().post("/api/customer/users/login").send({ email: "c@example.com", password: PASSWORD })).body.data.accessToken;
    expect((await api().get("/api/admin/admins").set(bearer(customer))).status).toBe(403);

    await makeUser({ email: "plain@example.com", role: "admin" });
    const plain = await loginAdminToken("plain@example.com");
    expect((await api().get("/api/admin/admins").set(bearer(plain))).status).toBe(403);
    expect((await api().post("/api/admin/admins").set(bearer(plain)).send(newAdmin())).status).toBe(403);
  });

  it("creates an admin (default role admin) who can then log in", async () => {
    const res = await api().post("/api/admin/admins").set(bearer(superToken)).send(newAdmin());
    expect(res.status).toBe(201);
    expect(res.body.data.role).toBe("admin");
    expect(res.body.data.password).toBeUndefined();
    expect(await loginAdminToken("second@example.com")).toBeTruthy();
  });

  it("rejects duplicates, weak passwords and bad roles", async () => {
    await api().post("/api/admin/admins").set(bearer(superToken)).send(newAdmin()).expect(201);
    await api().post("/api/admin/admins").set(bearer(superToken)).send(newAdmin()).expect(409);
    await api().post("/api/admin/admins").set(bearer(superToken)).send(newAdmin({ email: "x@example.com", password: "weak" })).expect(400);
    await api().post("/api/admin/admins").set(bearer(superToken)).send(newAdmin({ email: "y@example.com", role: "customer" })).expect(400);
  });

  it("lists only admins, with pagination and search", async () => {
    await makeUser({ email: "c@example.com" });
    for (let i = 0; i < 3; i++) await makeUser({ email: `adm${i}@example.com`, role: "admin", name: `Admin ${i}` });

    const all = await api().get("/api/admin/admins?limit=2&page=1").set(bearer(superToken));
    expect(all.status).toBe(200);
    expect(all.body.meta).toMatchObject({ total: 4, page: 1, limit: 2, pages: 2 });
    expect(all.body.data.every((u) => ["admin", "super_admin"].includes(u.role))).toBe(true);

    const search = await api().get("/api/admin/admins?search=Admin 1").set(bearer(superToken));
    expect(search.body.data).toHaveLength(1);

    // regex metacharacters are treated literally (no ReDoS / injection)
    const evil = await api().get("/api/admin/admins").query({ search: ".*" }).set(bearer(superToken));
    expect(evil.body.data).toHaveLength(0);
  });

  it("shows one admin and 404s for customers / unknown ids", async () => {
    const customer = await makeUser({ email: "c@example.com" });
    const admin = await makeUser({ email: "a@example.com", role: "admin" });
    expect((await api().get(`/api/admin/admins/${admin.id}`).set(bearer(superToken))).status).toBe(200);
    expect((await api().get(`/api/admin/admins/${customer.id}`).set(bearer(superToken))).status).toBe(404);
    expect((await api().get("/api/admin/admins/not-an-id").set(bearer(superToken))).status).toBe(400);
  });

  it("updates an admin and revokes sessions when the password changes", async () => {
    const admin = await makeUser({ email: "a@example.com", role: "admin" });
    const adminToken = await loginAdminToken("a@example.com");

    const res = await api().put(`/api/admin/admins/${admin.id}`).set(bearer(superToken)).send({ name: "Renamed", password: "BrandNew123" });
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe("Renamed");

    expect((await api().get("/api/admin/auth/profile").set(bearer(adminToken))).status).toBe(401);
    const relog = await api().post("/api/admin/auth/login").send({ email: "a@example.com", password: "BrandNew123" });
    expect(relog.status).toBe(200);
  });

  it("deactivating an admin kicks them out immediately", async () => {
    const admin = await makeUser({ email: "a@example.com", role: "admin" });
    const adminToken = await loginAdminToken("a@example.com");

    await api().put(`/api/admin/admins/${admin.id}`).set(bearer(superToken)).send({ isActive: false }).expect(200);
    expect((await api().get("/api/admin/auth/profile").set(bearer(adminToken))).status).toBe(401);
    expect((await api().post("/api/admin/auth/login").send({ email: "a@example.com", password: PASSWORD })).status).toBe(403);
  });

  it("prevents self-demotion, self-deletion and removing the last super admin", async () => {
    await api().put(`/api/admin/admins/${superAdmin.id}`).set(bearer(superToken)).send({ role: "admin" }).expect(400);
    await api().put(`/api/admin/admins/${superAdmin.id}`).set(bearer(superToken)).send({ isActive: false }).expect(400);
    await api().delete(`/api/admin/admins/${superAdmin.id}`).set(bearer(superToken)).expect(400);

    const second = await makeUser({ email: "s2@example.com", role: "super_admin" });
    // two super admins exist: demoting the other one is fine...
    await api().put(`/api/admin/admins/${second.id}`).set(bearer(superToken)).send({ role: "admin" }).expect(200);
    // ...and a super admin cannot be hard-deleted directly
    const third = await makeUser({ email: "s3@example.com", role: "super_admin" });
    await api().delete(`/api/admin/admins/${third.id}`).set(bearer(superToken)).expect(403);
  });

  it("a demoted super admin loses access to admin management at once", async () => {
    const second = await makeUser({ email: "s2@example.com", role: "super_admin" });
    const secondToken = await loginAdminToken("s2@example.com");
    await api().put(`/api/admin/admins/${second.id}`).set(bearer(superToken)).send({ role: "admin" }).expect(200);
    expect((await api().get("/api/admin/admins").set(bearer(secondToken))).status).toBe(403);
  });

  it("deletes a regular admin", async () => {
    const admin = await makeUser({ email: "a@example.com", role: "admin" });
    await api().delete(`/api/admin/admins/${admin.id}`).set(bearer(superToken)).expect(200);
    expect(await User.findById(admin.id)).toBeNull();
  });
});
