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
  auth: {
    maxLoginAttempts: 5,
    lockMinutes: 15,
    maxSessions: 5,
    emailVerifyHours: 24,
    resetPasswordMinutes: 60,
  },
};

export default config;
