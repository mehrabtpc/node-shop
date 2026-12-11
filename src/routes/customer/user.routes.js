import express from "express";
import {
  registerCustomer, loginCustomer, refreshCustomer, logoutCustomer, logoutAllCustomer,
  getCustomerProfile, updateCustomerProfile, changeCustomerPassword,
  verifyCustomerEmail, resendCustomerVerification, forgotCustomerPassword, resetCustomerPassword,
} from "../../controllers/customer/auth.controller.js";
import { protect } from "../../middlewares/auth.middleware.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { loginLimiter, sensitiveLimiter } from "../../middlewares/rateLimit.middleware.js";
import {
  registerSchema, loginSchema, refreshSchema, logoutSchema, verifyEmailSchema,
  forgotPasswordSchema, resetPasswordSchema, changePasswordSchema, updateProfileSchema,
} from "../../validators/auth.validator.js";

const router = express.Router();

router.post("/register", sensitiveLimiter, validate(registerSchema), registerCustomer);
router.post("/login", loginLimiter, validate(loginSchema), loginCustomer);
router.post("/refresh", loginLimiter, validate(refreshSchema), refreshCustomer);
router.post("/logout", validate(logoutSchema), logoutCustomer);
router.post("/logout-all", protect, logoutAllCustomer);

router.post("/verify-email", validate(verifyEmailSchema), verifyCustomerEmail);
router.post("/resend-verification", protect, sensitiveLimiter, resendCustomerVerification);
router.post("/forgot-password", sensitiveLimiter, validate(forgotPasswordSchema), forgotCustomerPassword);
router.post("/reset-password", sensitiveLimiter, validate(resetPasswordSchema), resetCustomerPassword);

router.get("/profile", protect, getCustomerProfile);
router.patch("/profile", protect, validate(updateProfileSchema), updateCustomerProfile);
router.put("/change-password", protect, validate(changePasswordSchema), changeCustomerPassword);

export default router;
