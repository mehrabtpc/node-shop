import crypto from "crypto";
import jwt from "jsonwebtoken";
import config from "../config/env.js";

export const signAccessToken = (user) =>
  jwt.sign(
    { id: user._id.toString(), role: user.role, tv: user.tokenVersion || 0 },
    config.jwt.accessSecret,
    { expiresIn: config.jwt.accessExpiresIn }
  );

export const signRefreshToken = (user, family = crypto.randomUUID()) =>
  jwt.sign(
    { id: user._id.toString(), jti: crypto.randomUUID(), fid: family },
    config.jwt.refreshSecret,
    { expiresIn: config.jwt.refreshExpiresIn }
  );

export const verifyAccessToken = (token) => jwt.verify(token, config.jwt.accessSecret);
export const verifyRefreshToken = (token) => jwt.verify(token, config.jwt.refreshSecret);

export const getExpiry = (token) => new Date(jwt.decode(token).exp * 1000);

export const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");
export const newFamilyId = () => crypto.randomUUID();
export const randomToken = () => crypto.randomBytes(32).toString("hex");
