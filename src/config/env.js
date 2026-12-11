import dotenv from "dotenv";

dotenv.config({ quiet: true });

const env = process.env;
const nodeEnv = env.NODE_ENV || "development";
const isProd = nodeEnv === "production";

const required = ["MONGO_URI", "JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"];
const missing = required.filter((key) => !env[key]);
if (missing.length) {
  throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
}
if (isProd) {
  for (const key of ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"]) {
    if (env[key].length < 32) {
      throw new Error(`${key} must be at least 32 characters in production`);
    }
  }
  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    throw new Error("JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ");
  }
}

const num = (value, fallback) => (value === undefined || value === "" || Number.isNaN(Number(value)) ? fallback : Number(value));

const gateway = env.PAYMENT_GATEWAY || (nodeEnv === "test" ? "fake" : "zarinpal");
if (!["fake", "zarinpal"].includes(gateway)) throw new Error(`Unknown PAYMENT_GATEWAY "${gateway}"`);
if (isProd && gateway === "fake") throw new Error("PAYMENT_GATEWAY=fake is not allowed in production");
if (isProd && gateway === "zarinpal" && !env.ZARINPAL_MERCHANT_ID) {
  throw new Error("ZARINPAL_MERCHANT_ID is required in production");
}

const config = {
  env: nodeEnv,
  isProd,
  isTest: nodeEnv === "test",
  port: Number(env.PORT) || 3000,
  mongoUri: env.MONGO_URI,
  clientUrl: env.CLIENT_URL || "http://localhost:5173",
  corsOrigins: (env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean),
  trustProxy: env.TRUST_PROXY === undefined ? 0 : Number.isNaN(Number(env.TRUST_PROXY)) ? env.TRUST_PROXY : Number(env.TRUST_PROXY),
  bcryptRounds: Number(env.BCRYPT_ROUNDS) || 12,
  jwt: {
    accessSecret: env.JWT_ACCESS_SECRET,
    refreshSecret: env.JWT_REFRESH_SECRET,
    accessExpiresIn: env.JWT_ACCESS_EXPIRES_IN || "15m",
    refreshExpiresIn: env.JWT_REFRESH_EXPIRES_IN || "30d",
  },
  apiUrl: (env.API_URL || `http://localhost:${Number(env.PORT) || 3000}`).replace(/\/$/, ""),
  pricing: {
    shippingPrice: num(env.SHIPPING_PRICE, 0),
    freeShippingThreshold: num(env.FREE_SHIPPING_THRESHOLD, 0), // 0 = never free
    taxPercent: num(env.TAX_PERCENT, 0),
  },
  orders: {
    paymentTtlMinutes: num(env.ORDER_PAYMENT_TTL_MINUTES, 30),
    expireJobMinutes: 5,
    requireVerifiedEmailForCheckout: env.REQUIRE_VERIFIED_EMAIL_FOR_CHECKOUT === "true",
  },
  payment: {
    gateway,
    // Prices in the database are in this unit. Zarinpal wants Rials.
    priceUnit: env.PRICE_UNIT === "rial" ? "rial" : "toman",
    zarinpal: {
      merchantId: env.ZARINPAL_MERCHANT_ID || "",
      sandbox: env.ZARINPAL_SANDBOX === "true",
    },
  },
  auth: {
    maxLoginAttempts: 5,
    lockMinutes: 15,
    maxSessions: 5,
    emailVerifyHours: 24,
    resetPasswordMinutes: 60,
  },
};

export default config;
