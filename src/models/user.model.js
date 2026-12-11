import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import config from "../config/env.js";

export const ROLES = ["customer", "admin", "super_admin"];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    username: { type: String, trim: true, unique: true, sparse: true },
    age: { type: Number },
    email: { type: String, required: true, unique: true, trim: true, lowercase: true },
    phone: { type: String, trim: true, unique: true, sparse: true },
    password: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, default: "customer", index: true },
    isActive: { type: Boolean, default: true },

    emailVerified: { type: Boolean, default: false },
    emailVerifyToken: { type: String, select: false },
    emailVerifyExpires: { type: Date, select: false },

    resetPasswordToken: { type: String, select: false },
    resetPasswordExpires: { type: Date, select: false },

    passwordChangedAt: { type: Date },
    tokenVersion: { type: Number, default: 0 },
    failedLoginAttempts: { type: Number, default: 0 },
    lockUntil: { type: Date, default: null },
    lastLoginAt: { type: Date },

    refreshTokens: {
      type: [{ _id: false, tokenHash: String, family: String, expiresAt: Date }],
      select: false,
      default: [],
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (doc, ret) => {
        for (const key of [
          "password", "refreshTokens", "emailVerifyToken", "emailVerifyExpires",
          "resetPasswordToken", "resetPasswordExpires", "tokenVersion",
          "failedLoginAttempts", "lockUntil", "__v",
        ]) {
          delete ret[key];
        }
        return ret;
      },
    },
  }
);

userSchema.pre("save", async function () {
  if (this.isModified("password")) {
    this.password = await bcrypt.hash(this.password, config.bcryptRounds);
  }
});

userSchema.methods.comparePassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};

const User = mongoose.models.User || mongoose.model("User", userSchema);
export default User;
