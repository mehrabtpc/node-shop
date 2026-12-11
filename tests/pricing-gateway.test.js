import { describe, it, expect, vi } from "vitest";
import { getUnitPrice, isPurchasable, computeTotals } from "../src/services/pricing.service.js";
import { calcDiscount } from "../src/services/coupon.service.js";
import { ZarinpalGateway } from "../src/services/gateways/zarinpal.gateway.js";

describe("getUnitPrice", () => {
  const base = { base_price: 200000 };
  it("returns base price without discount", () => expect(getUnitPrice(base)).toBe(200000));
  it("applies percentage discounts", () =>
    expect(getUnitPrice({ ...base, discount: 25, discount_type: "percentage" })).toBe(150000));
  it("applies flat discounts and never goes below zero", () => {
    expect(getUnitPrice({ ...base, discount: 50000, discount_type: "flat" })).toBe(150000);
    expect(getUnitPrice({ ...base, discount: 999999, discount_type: "flat" })).toBe(0);
  });
  it("caps percentage at 100", () => expect(getUnitPrice({ ...base, discount: 150, discount_type: "percentage" })).toBe(0));
  it("ignores expired discounts, honours future ones", () => {
    expect(getUnitPrice({ ...base, discount: 50, discount_until: new Date(Date.now() - 1000) })).toBe(200000);
    expect(getUnitPrice({ ...base, discount: 50, discount_until: new Date(Date.now() + 60000) })).toBe(100000);
  });
  it("rounds to whole units", () => expect(Number.isInteger(getUnitPrice({ base_price: 99999, discount: 33 }))).toBe(true));
});

describe("isPurchasable", () => {
  it.each([
    [{ status: "available", inventory: 1 }, true],
    [{ status: "available", inventory: 0 }, false],
    [{ status: "draft", inventory: 5 }, false],
    [{ status: "available", inventory: 5, is_in_stock: false }, false],
  ])("%j -> %s", (p, expected) => expect(isPurchasable(p)).toBe(expected));
});

describe("computeTotals", () => {
  const pricing = { shippingPrice: 30000, freeShippingThreshold: 500000, taxPercent: 9 };
  it("adds shipping and tax", () =>
    expect(computeTotals({ itemsPrice: 100000, pricing })).toEqual({ itemsPrice: 100000, discount: 0, shipping: 30000, tax: 9000, total: 139000 }));
  it("gives free shipping over the threshold (after discount)", () => {
    expect(computeTotals({ itemsPrice: 600000, pricing }).shipping).toBe(0);
    expect(computeTotals({ itemsPrice: 600000, discount: 200000, pricing }).shipping).toBe(30000);
  });
  it("never lets the discount exceed the items price", () => {
    const t = computeTotals({ itemsPrice: 1000, discount: 5000, pricing: { shippingPrice: 0, freeShippingThreshold: 0, taxPercent: 0 } });
    expect(t).toMatchObject({ discount: 1000, total: 0 });
  });
});

describe("calcDiscount", () => {
  it("percentage with cap", () => {
    expect(calcDiscount({ type: "percentage", value: 20, maxDiscount: 15000 }, 100000)).toBe(15000);
    expect(calcDiscount({ type: "percentage", value: 20, maxDiscount: null }, 100000)).toBe(20000);
  });
  it("flat is limited to the order value", () => expect(calcDiscount({ type: "flat", value: 90000 }, 50000)).toBe(50000));
});

describe("ZarinpalGateway (mocked HTTP)", () => {
  const json = (body) => ({ json: async () => body });
  const make = (fetchImpl, opts = {}) => new ZarinpalGateway({ merchantId: "mid", fetchImpl, ...opts });

  it("requests a payment in Rials and builds the StartPay URL", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ data: { code: 100, authority: "A0001" }, errors: [] }));
    const r = await make(fetchImpl).request({ amount: 50000, callbackUrl: "https://api/cb", description: "d", email: "a@b.com", mobile: "09121234567", orderId: "o1" });

    expect(r).toEqual({ authority: "A0001", paymentUrl: "https://www.zarinpal.com/pg/StartPay/A0001" });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://payment.zarinpal.com/pg/v4/payment/request.json");
    expect(JSON.parse(init.body)).toMatchObject({ merchant_id: "mid", amount: 500000, callback_url: "https://api/cb", metadata: { email: "a@b.com", mobile: "09121234567", order_id: "o1" } });
  });

  it("uses the sandbox hosts and keeps Rials untouched when the shop prices in Rials", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ data: { code: 100, authority: "S1" }, errors: [] }));
    const r = await make(fetchImpl, { sandbox: true, priceUnit: "rial" }).request({ amount: 5000, callbackUrl: "u", description: "d" });
    expect(r.paymentUrl).toBe("https://sandbox.zarinpal.com/pg/StartPay/S1");
    expect(fetchImpl.mock.calls[0][0]).toContain("sandbox.zarinpal.com");
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).amount).toBe(5000);
  });

  it("throws when the gateway rejects the request", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ data: [], errors: { code: -9, message: "bad merchant" } }));
    await expect(make(fetchImpl).request({ amount: 1, callbackUrl: "u", description: "d" })).rejects.toMatchObject({ statusCode: 502 });
  });

  it("turns network failures into a 502", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("ECONNRESET"));
    await expect(make(fetchImpl).request({ amount: 1, callbackUrl: "u", description: "d" })).rejects.toMatchObject({ statusCode: 502 });
  });

  it("verifies codes 100 and 101 as success", async () => {
    const f100 = vi.fn().mockResolvedValue(json({ data: { code: 100, ref_id: 777, card_pan: "6037****1234" }, errors: [] }));
    expect(await make(f100).verify({ authority: "A", amount: 1000 })).toMatchObject({ ok: true, refId: "777", alreadyVerified: false });
    expect(JSON.parse(f100.mock.calls[0][1].body)).toMatchObject({ authority: "A", amount: 10000 });

    const f101 = vi.fn().mockResolvedValue(json({ data: { code: 101, ref_id: 777 }, errors: [] }));
    expect(await make(f101).verify({ authority: "A", amount: 1000 })).toMatchObject({ ok: true, alreadyVerified: true });
  });

  it("reports a definitive failure as ok:false and an unreadable answer as an error", async () => {
    const failed = vi.fn().mockResolvedValue(json({ data: [], errors: { code: -51, message: "failed" } }));
    expect(await make(failed).verify({ authority: "A", amount: 1 })).toMatchObject({ ok: false });

    const weird = vi.fn().mockResolvedValue(json({}));
    await expect(make(weird).verify({ authority: "A", amount: 1 })).rejects.toMatchObject({ statusCode: 502 });
  });
});
