import AppError from "../../utils/AppError.js";

const PROD = { api: "https://payment.zarinpal.com", startPay: "https://www.zarinpal.com/pg/StartPay/" };
const SANDBOX = { api: "https://sandbox.zarinpal.com", startPay: "https://sandbox.zarinpal.com/pg/StartPay/" };

const errorMessage = (json) => {
  const e = Array.isArray(json?.errors) ? json.errors[0] : json?.errors;
  return e?.message || json?.data?.message || "unknown gateway error";
};

/**
 * Zarinpal v4 REST gateway.
 * Amounts arrive in the shop's currency and are converted to Rials (what Zarinpal expects).
 */
export class ZarinpalGateway {
  name = "zarinpal";

  constructor({ merchantId, sandbox = false, priceUnit = "toman", fetchImpl = (...args) => fetch(...args) }) {
    this.merchantId = merchantId;
    this.urls = sandbox ? SANDBOX : PROD;
    this.multiplier = priceUnit === "toman" ? 10 : 1;
    this.fetch = fetchImpl;
  }

  async #post(path, body) {
    let res;
    try {
      res = await this.fetch(`${this.urls.api}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ merchant_id: this.merchantId, ...body }),
        signal: AbortSignal.timeout(15000),
      });
    } catch (err) {
      throw new AppError("اتصال به درگاه پرداخت برقرار نشد", 502, [{ message: err.message }]);
    }
    try {
      return await res.json();
    } catch {
      throw new AppError("پاسخ نامعتبر از درگاه پرداخت", 502);
    }
  }

  async request({ amount, callbackUrl, description, email, mobile, orderId }) {
    const metadata = {};
    if (email) metadata.email = email;
    if (mobile && /^09\d{9}$/.test(mobile)) metadata.mobile = mobile;
    if (orderId) metadata.order_id = String(orderId);

    const json = await this.#post("/pg/v4/payment/request.json", {
      amount: amount * this.multiplier,
      callback_url: callbackUrl,
      description,
      metadata,
    });

    if (json?.data?.code !== 100 || !json.data.authority) {
      throw new AppError("درگاه پرداخت درخواست را نپذیرفت", 502, [{ message: errorMessage(json) }]);
    }
    const { authority } = json.data;
    return { authority, paymentUrl: `${this.urls.startPay}${authority}` };
  }

  /** Resolves { ok } for a definitive answer, throws when the answer could not be obtained. */
  async verify({ authority, amount }) {
    const json = await this.#post("/pg/v4/payment/verify.json", {
      authority,
      amount: amount * this.multiplier,
    });

    const code = json?.data?.code;
    if (code === 100 || code === 101) {
      return {
        ok: true,
        alreadyVerified: code === 101,
        refId: String(json.data.ref_id ?? ""),
        cardPan: json.data.card_pan,
      };
    }
    if (json?.errors && !Array.isArray(json.errors) && json.errors.code !== undefined) {
      return { ok: false, reason: `code ${json.errors.code}: ${errorMessage(json)}` };
    }
    if (Array.isArray(json?.errors) && json.errors.length === 0 && code !== undefined) {
      return { ok: false, reason: `code ${code}` };
    }
    throw new AppError("نتیجه تأیید پرداخت نامشخص است", 502, [{ message: errorMessage(json) }]);
  }
}
