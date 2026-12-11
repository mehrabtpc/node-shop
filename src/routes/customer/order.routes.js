import express from "express";
import { quoteOrder, createOrder, getMyOrders, getMyOrderById, cancelMyOrder, payMyOrder } from "../../controllers/customer/order.controller.js";
import { protect, authorize, requireVerifiedEmail } from "../../middlewares/auth.middleware.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { quoteSchema, checkoutSchema, cancelSchema } from "../../validators/shop.validator.js";
import config from "../../config/env.js";

const router = express.Router();

// Read at request time so the policy can be switched without re-importing.
const verifiedIfRequired = (req, res, next) =>
  config.orders.requireVerifiedEmailForCheckout ? requireVerifiedEmail(req, res, next) : next();

router.use(protect, authorize("customer"));

router.post("/quote", validate(quoteSchema), quoteOrder);
router.post("/", verifiedIfRequired, validate(checkoutSchema), createOrder);
router.get("/my", getMyOrders);
router.get("/my/:id", getMyOrderById);
router.post("/my/:id/cancel", validate(cancelSchema), cancelMyOrder);
router.post("/my/:id/pay", payMyOrder);

export default router;
