import AppError from "../../utils/AppError.js";
import config from "../../config/env.js";

/**
 * In-memory gateway for tests and local frontend development
 * (PAYMENT_GATEWAY=fake). Never allowed in production.
 */
export class FakeGateway {
  name = "fake";
  requests = new Map();
  seq = 0;
  failRequest = false;
  verifyOverride = null; // e.g. { ok: false, reason: "x" } or an Error instance

  reset() {
    this.requests.clear();
    this.seq = 0;
    this.failRequest = false;
    this.verifyOverride = null;
  }

  async request({ amount, callbackUrl }) {
    if (this.failRequest) throw new AppError("درگاه پرداخت درخواست را نپذیرفت", 502);
    const authority = `FAKE${String(++this.seq).padStart(8, "0")}`;
    this.requests.set(authority, { amount, callbackUrl });
    return { authority, paymentUrl: `${config.apiUrl}/api/payments/fake-gateway/${authority}` };
  }

  async verify({ authority, amount }) {
    if (this.verifyOverride instanceof Error) throw this.verifyOverride;
    if (this.verifyOverride) return this.verifyOverride;
    const original = this.requests.get(authority);
    if (!original || original.amount !== amount) return { ok: false, reason: "unknown authority or amount mismatch" };
    return { ok: true, refId: String(100000 + this.seq), cardPan: "6037-****-****-1234" };
  }
}

export const fakeGateway = new FakeGateway();
