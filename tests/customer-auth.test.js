import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import User from "../src/models/user.model.js";
import { outbox } from "../src/services/notifier.service.js";
import { startTestDb, stopTestDb, clearDb } from "./helpers/db.js";
import { makeUser, PASSWORD } from "./helpers/factory.js";

const base = "/api/customer/users";
const api = () => request(app);
const bearer = (t) => ({ Authorization: `Bearer ${t}` });
const lastMail = (type) => [...outbox].reverse().find((m) => m.meta.type === type);

const registerBody = (o = {}) => ({ name: "Ali Rezaei", email: "ali@example.com", password: PASSWORD, ...o });

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(async () => {
  await clearDb();
  outbox.length = 0;
});

describe("register", () => {
  it("creates a customer, returns tokens and never leaks secrets", async () => {
    const res = await api().post(`${base}/register`).send(registerBody({ phone: "۰۹۱۲۳۴۵۶۷۸۹" }));

    expect(res.status).toBe(201);
    expect(res.body.data.user).toMatchObject({ email: "ali@example.com", role: "customer", phone: "09123456789", emailVerified: false });
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.refreshToken).toBeTruthy();
    const json = JSON.stringify(res.body);
    expect(json).not.toMatch(/password|tokenHash|refreshTokens|emailVerifyToken/);

    const stored = await User.findOne({ email: "ali@example.com" }).select("+password");
    expect(stored.password).not.toBe(PASSWORD);
    expect(lastMail("verify-email").to).toBe("ali@example.com");
  });

  it("ignores attempts to set role/isActive (no privilege escalation)", async () => {
    const res = await api().post(`${base}/register`).send(registerBody({ role: "super_admin", isActive: false, emailVerified: true }));
    expect(res.status).toBe(201);
    expect(res.body.data.user.role).toBe("customer");
    expect(res.body.data.user.emailVerified).toBe(false);
    expect(res.body.data.user.isActive).toBe(true);
  });

  it("normalizes email case", async () => {
    await api().post(`${base}/register`).send(registerBody({ email: "  Ali@Example.COM " })).expect(201);
    await api().post(`${base}/login`).send({ email: "ali@example.com", password: PASSWORD }).expect(200);
  });

  it("rejects duplicate email with 409", async () => {
    await api().post(`${base}/register`).send(registerBody()).expect(201);
    const res = await api().post(`${base}/register`).send(registerBody({ email: "ALI@example.com" }));
    expect(res.status).toBe(409);
  });

  it.each([
    ["short password", { password: "a1" }],
    ["password without digit", { password: "onlyletters" }],
    ["password without letter", { password: "123456789" }],
    ["invalid email", { email: "not-an-email" }],
    ["missing name", { name: undefined }],
    ["bad phone", { phone: "12345" }],
    ["NoSQL operator as email", { email: { $gt: "" } }],
    ["NoSQL operator as password", { password: { $ne: null } }],
  ])("validates input: %s", async (_label, override) => {
    const res = await api().post(`${base}/register`).send(registerBody(override));
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.errors.length).toBeGreaterThan(0);
  });

  it("returns 400 for malformed JSON", async () => {
    const res = await api().post(`${base}/register`).set("Content-Type", "application/json").send("{bad json");
    expect(res.status).toBe(400);
  });
});

describe("login", () => {
  it("logs in with correct credentials", async () => {
    const user = await makeUser({ email: "a@example.com" });
    const res = await api().post(`${base}/login`).send({ email: "a@example.com", password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.user._id).toBe(user.id);
    expect(res.body.data.accessToken).toBeTruthy();
  });

  it("gives the same 401 message for wrong password and unknown email", async () => {
    await makeUser({ email: "a@example.com" });
    const wrong = await api().post(`${base}/login`).send({ email: "a@example.com", password: "Wrong123" });
    const unknown = await api().post(`${base}/login`).send({ email: "nobody@example.com", password: PASSWORD });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.message).toBe(unknown.body.message);
  });

  it("does not let admins log in through the customer endpoint", async () => {
    await makeUser({ email: "boss@example.com", role: "admin" });
    const res = await api().post(`${base}/login`).send({ email: "boss@example.com", password: PASSWORD });
    expect(res.status).toBe(401);
  });

  it("rejects deactivated accounts", async () => {
    await makeUser({ email: "a@example.com", isActive: false });
    const res = await api().post(`${base}/login`).send({ email: "a@example.com", password: PASSWORD });
    expect(res.status).toBe(403);
  });

  it("locks the account after 5 failed attempts, even for the right password", async () => {
    await makeUser({ email: "a@example.com" });
    for (let i = 0; i < 5; i++) {
      const r = await api().post(`${base}/login`).send({ email: "a@example.com", password: "Wrong123" });
      expect(r.status).toBe(401);
    }
    const locked = await api().post(`${base}/login`).send({ email: "a@example.com", password: PASSWORD });
    expect(locked.status).toBe(429);

    // lock expires -> login works again and counters reset
    await User.updateOne({ email: "a@example.com" }, { lockUntil: new Date(Date.now() - 1000) });
    const ok = await api().post(`${base}/login`).send({ email: "a@example.com", password: PASSWORD });
    expect(ok.status).toBe(200);
  });
});

describe("protected routes & profile", () => {
  const loginTokens = async () => {
    await makeUser({ email: "a@example.com" });
    const res = await api().post(`${base}/login`).send({ email: "a@example.com", password: PASSWORD });
    return res.body.data;
  };

  it("requires a valid bearer token", async () => {
    expect((await api().get(`${base}/profile`)).status).toBe(401);
    expect((await api().get(`${base}/profile`).set(bearer("garbage"))).status).toBe(401);
    expect((await api().get(`${base}/profile`).set("Authorization", "Token abc")).status).toBe(401);
  });

  it("does not accept a refresh token as an access token", async () => {
    const { refreshToken } = await loginTokens();
    expect((await api().get(`${base}/profile`).set(bearer(refreshToken))).status).toBe(401);
  });

  it("returns the profile without secrets", async () => {
    const { accessToken } = await loginTokens();
    const res = await api().get(`${base}/profile`).set(bearer(accessToken));
    expect(res.status).toBe(200);
    expect(res.body.data.email).toBe("a@example.com");
    expect(res.body.data.password).toBeUndefined();
  });

  it("updates name and phone but cannot change email or role", async () => {
    const { accessToken } = await loginTokens();
    const res = await api()
      .patch(`${base}/profile`)
      .set(bearer(accessToken))
      .send({ name: "New Name", phone: "+989121112233", email: "x@example.com", role: "admin" });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: "New Name", phone: "09121112233", email: "a@example.com", role: "customer" });
  });

  it("rejects an empty profile update", async () => {
    const { accessToken } = await loginTokens();
    expect((await api().patch(`${base}/profile`).set(bearer(accessToken)).send({})).status).toBe(400);
  });

  it("rejects tokens of a user that was deleted or deactivated", async () => {
    const { accessToken } = await loginTokens();
    await User.updateOne({ email: "a@example.com" }, { isActive: false });
    expect((await api().get(`${base}/profile`).set(bearer(accessToken))).status).toBe(401);
  });

  it("customers cannot reach the admin dashboard", async () => {
    const { accessToken } = await loginTokens();
    expect((await api().get("/api/admin/dashboard").set(bearer(accessToken))).status).toBe(403);
    expect((await api().get("/api/customer/dashboard").set(bearer(accessToken))).status).toBe(200);
  });
});

describe("refresh tokens", () => {
  const session = async () => {
    await makeUser({ email: "a@example.com" });
    return (await api().post(`${base}/login`).send({ email: "a@example.com", password: PASSWORD })).body.data;
  };

  it("rotates the refresh token", async () => {
    const s = await session();
    const res = await api().post(`${base}/refresh`).send({ refreshToken: s.refreshToken });
    expect(res.status).toBe(200);
    expect(res.body.data.refreshToken).not.toBe(s.refreshToken);
    expect((await api().get(`${base}/profile`).set(bearer(res.body.data.accessToken))).status).toBe(200);
  });

  it("detects reuse of a rotated token and revokes only that token family", async () => {
    const s = await session();
    const otherDevice = (await api().post(`${base}/login`).send({ email: "a@example.com", password: PASSWORD })).body.data;
    const rotated = (await api().post(`${base}/refresh`).send({ refreshToken: s.refreshToken })).body.data;

    const replay = await api().post(`${base}/refresh`).send({ refreshToken: s.refreshToken });
    expect(replay.status).toBe(401);

    // the chain that was replayed is dead, even its newest refresh token...
    expect((await api().post(`${base}/refresh`).send({ refreshToken: rotated.refreshToken })).status).toBe(401);
    // ...but the user's other device is untouched
    expect((await api().post(`${base}/refresh`).send({ refreshToken: otherDevice.refreshToken })).status).toBe(200);
  });

  it("rejects garbage and access tokens", async () => {
    const s = await session();
    expect((await api().post(`${base}/refresh`).send({ refreshToken: "nope" })).status).toBe(401);
    expect((await api().post(`${base}/refresh`).send({ refreshToken: s.accessToken })).status).toBe(401);
    expect((await api().post(`${base}/refresh`).send({})).status).toBe(400);
  });

  it("logout revokes only that refresh token", async () => {
    const s = await session();
    const other = (await api().post(`${base}/login`).send({ email: "a@example.com", password: PASSWORD })).body.data;

    expect((await api().post(`${base}/logout`).send({ refreshToken: s.refreshToken })).status).toBe(200);
    expect((await api().post(`${base}/refresh`).send({ refreshToken: other.refreshToken })).status).toBe(200);
    expect((await api().post(`${base}/refresh`).send({ refreshToken: s.refreshToken })).status).toBe(401);
  });

  it("logout-all kills every session including access tokens", async () => {
    const s = await session();
    expect((await api().post(`${base}/logout-all`).set(bearer(s.accessToken))).status).toBe(200);
    expect((await api().get(`${base}/profile`).set(bearer(s.accessToken))).status).toBe(401);
    expect((await api().post(`${base}/refresh`).send({ refreshToken: s.refreshToken })).status).toBe(401);
  });

  it("keeps at most 5 concurrent sessions", async () => {
    await makeUser({ email: "a@example.com" });
    const sessions = [];
    for (let i = 0; i < 6; i++) {
      sessions.push((await api().post(`${base}/login`).send({ email: "a@example.com", password: PASSWORD })).body.data);
    }
    expect((await api().post(`${base}/refresh`).send({ refreshToken: sessions[0].refreshToken })).status).toBe(401);
  });
});

describe("email verification", () => {
  it("verifies the email with the emailed token, once", async () => {
    await api().post(`${base}/register`).send(registerBody()).expect(201);
    const { token } = lastMail("verify-email").meta;

    await api().post(`${base}/verify-email`).send({ token }).expect(200);
    expect((await User.findOne({ email: "ali@example.com" })).emailVerified).toBe(true);
    await api().post(`${base}/verify-email`).send({ token }).expect(400);
  });

  it("rejects wrong and expired tokens", async () => {
    await api().post(`${base}/register`).send(registerBody()).expect(201);
    const { token } = lastMail("verify-email").meta;
    await api().post(`${base}/verify-email`).send({ token: "wrong" }).expect(400);

    await User.updateOne({ email: "ali@example.com" }, { emailVerifyExpires: new Date(Date.now() - 1000) });
    await api().post(`${base}/verify-email`).send({ token }).expect(400);
  });

  it("can resend the verification email until verified", async () => {
    const { accessToken } = (await api().post(`${base}/register`).send(registerBody())).body.data;
    outbox.length = 0;
    await api().post(`${base}/resend-verification`).set(bearer(accessToken)).expect(200);
    expect(lastMail("verify-email")).toBeTruthy();

    await api().post(`${base}/verify-email`).send({ token: lastMail("verify-email").meta.token }).expect(200);
    await api().post(`${base}/resend-verification`).set(bearer(accessToken)).expect(400);
  });
});

describe("forgot / reset password", () => {
  it("answers identically for unknown emails and sends nothing", async () => {
    const known = await makeUser({ email: "a@example.com" });
    const a = await api().post(`${base}/forgot-password`).send({ email: known.email });
    const b = await api().post(`${base}/forgot-password`).send({ email: "ghost@example.com" });
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.body).toEqual(b.body);
    expect(outbox.filter((m) => m.meta.type === "reset-password")).toHaveLength(1);
  });

  it("resets the password, revokes sessions and makes the token single-use", async () => {
    await makeUser({ email: "a@example.com" });
    const old = (await api().post(`${base}/login`).send({ email: "a@example.com", password: PASSWORD })).body.data;

    await api().post(`${base}/forgot-password`).send({ email: "a@example.com" }).expect(200);
    const { token } = lastMail("reset-password").meta;

    await api().post(`${base}/reset-password`).send({ token, password: "NewPassw0rd" }).expect(200);
    await api().post(`${base}/reset-password`).send({ token, password: "Another1pass" }).expect(400);

    expect((await api().get(`${base}/profile`).set(bearer(old.accessToken))).status).toBe(401);
    expect((await api().post(`${base}/refresh`).send({ refreshToken: old.refreshToken })).status).toBe(401);
    expect((await api().post(`${base}/login`).send({ email: "a@example.com", password: PASSWORD })).status).toBe(401);
    expect((await api().post(`${base}/login`).send({ email: "a@example.com", password: "NewPassw0rd" })).status).toBe(200);
  });

  it("rejects expired tokens and weak new passwords", async () => {
    await makeUser({ email: "a@example.com" });
    await api().post(`${base}/forgot-password`).send({ email: "a@example.com" });
    const { token } = lastMail("reset-password").meta;

    await api().post(`${base}/reset-password`).send({ token, password: "weak" }).expect(400);
    await User.updateOne({ email: "a@example.com" }, { resetPasswordExpires: new Date(Date.now() - 1000) });
    await api().post(`${base}/reset-password`).send({ token, password: "NewPassw0rd" }).expect(400);
  });
});

describe("change password", () => {
  it("requires the current password, then invalidates old sessions and returns fresh tokens", async () => {
    await makeUser({ email: "a@example.com" });
    const s = (await api().post(`${base}/login`).send({ email: "a@example.com", password: PASSWORD })).body.data;

    const bad = await api().put(`${base}/change-password`).set(bearer(s.accessToken)).send({ currentPassword: "Wrong123", newPassword: "NewPassw0rd" });
    expect(bad.status).toBe(400);

    const ok = await api().put(`${base}/change-password`).set(bearer(s.accessToken)).send({ currentPassword: PASSWORD, newPassword: "NewPassw0rd" });
    expect(ok.status).toBe(200);

    expect((await api().get(`${base}/profile`).set(bearer(s.accessToken))).status).toBe(401);
    expect((await api().post(`${base}/refresh`).send({ refreshToken: s.refreshToken })).status).toBe(401);
    expect((await api().get(`${base}/profile`).set(bearer(ok.body.data.accessToken))).status).toBe(200);
    expect((await api().post(`${base}/login`).send({ email: "a@example.com", password: "NewPassw0rd" })).status).toBe(200);
  });
});
