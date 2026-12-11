import express from "express";
import { index, show, updateStatus } from "../../controllers/admin/order.controller.js";
import { protect, adminOnly } from "../../middlewares/auth.middleware.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { adminStatusSchema } from "../../validators/shop.validator.js";

const router = express.Router();

router.use(protect, adminOnly);

router.get("/", index);
router.get("/:id", show);
router.patch("/:id/status", validate(adminStatusSchema), updateStatus);

export default router;
