import express from "express";
import { loginAdmin, refreshAdmin, logoutAdmin, profileAdmin, changeAdminPassword } from "../../controllers/admin/auth.controller.js";
import { protect, adminOnly } from "../../middlewares/auth.middleware.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { loginLimiter } from "../../middlewares/rateLimit.middleware.js";
import { loginSchema, refreshSchema, logoutSchema, changePasswordSchema } from "../../validators/auth.validator.js";

const router = express.Router();

// There is intentionally no public "register" route for admins.
// Create the first super admin with `npm run seed:admin`, then use /api/admin/admins.
router.post("/login", loginLimiter, validate(loginSchema), loginAdmin);
router.post("/refresh", loginLimiter, validate(refreshSchema), refreshAdmin);
router.post("/logout", validate(logoutSchema), logoutAdmin);
router.get("/profile", protect, adminOnly, profileAdmin);
router.put("/change-password", protect, adminOnly, validate(changePasswordSchema), changeAdminPassword);

export default router;
