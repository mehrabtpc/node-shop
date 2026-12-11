import express from "express";
import { index, store, show, update, destroy } from "../../controllers/admin/coupon.controller.js";
import { protect, adminOnly } from "../../middlewares/auth.middleware.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { createCouponSchema, updateCouponSchema } from "../../validators/shop.validator.js";

const router = express.Router();

router.use(protect, adminOnly);

router.get("/", index);
router.post("/", validate(createCouponSchema), store);
router.get("/:id", show);
router.put("/:id", validate(updateCouponSchema), update);
router.delete("/:id", destroy);

export default router;
