import { describe, it, expect } from "vitest";
import { normalizePhone, registerSchema, passwordRule } from "../src/validators/auth.validator.js";
import { hashToken, randomToken } from "../src/utils/tokens.js";
import { escapeRegex, parsePagination } from "../src/utils/helpers.js";

describe("normalizePhone", () => {
  it.each([
    ["09121234567", "09121234567"],
    ["+989121234567", "09121234567"],
    ["00989121234567", "09121234567"],
    ["989121234567", "09121234567"],
    ["9121234567", "09121234567"],
    ["۰۹۱۲ ۱۲۳ ۴۵۶۷", "09121234567"],
    ["0912-123-4567", "09121234567"],
  ])("%s -> %s", (input, expected) => expect(normalizePhone(input)).toBe(expected));
});

describe("schemas", () => {
  it("strips unknown fields such as role", () => {
    const r = registerSchema.parse({ name: "Ali", email: "A@B.com", password: "abcdefg1", role: "admin" });
    expect(r).toEqual({ name: "Ali", email: "a@b.com", password: "abcdefg1" });
  });

  it("accepts non-latin letters in passwords but requires a digit", () => {
    expect(passwordRule.safeParse("رمزعبور۱۲").success).toBe(false); // persian digits are not \d
    expect(passwordRule.safeParse("رمزعبور12").success).toBe(true);
  });

  it("caps password length at bcrypt's 72 byte limit", () => {
    expect(passwordRule.safeParse("a1" + "x".repeat(71)).success).toBe(false);
  });
});

describe("utils", () => {
  it("hashes tokens deterministically and generates unique random tokens", () => {
    expect(hashToken("abc")).toBe(hashToken("abc"));
    expect(randomToken()).not.toBe(randomToken());
  });

  it("escapes regex input", () => {
    expect(new RegExp(escapeRegex("a.b*c")).test("a.b*c")).toBe(true);
    expect(new RegExp(escapeRegex("a.b*c")).test("axbbc")).toBe(false);
  });

  it("clamps pagination", () => {
    expect(parsePagination({ page: "-3", limit: "9999" })).toEqual({ page: 1, limit: 100, skip: 0 });
    expect(parsePagination({ page: "3", limit: "10" })).toEqual({ page: 3, limit: 10, skip: 20 });
    expect(parsePagination({})).toEqual({ page: 1, limit: 10, skip: 0 });
  });
});
