import express from "express";
import { index, store, show, update, destroy } from "../../controllers/admin/admin.controller.js";
import { protect, authorize } from "../../middlewares/auth.middleware.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { createAdminSchema, updateAdminSchema } from "../../validators/auth.validator.js";

const router = express.Router();

router.use(protect, authorize("super_admin"));

router.get("/", index);
router.post("/", validate(createAdminSchema), store);
router.get("/:id", show);
router.put("/:id", validate(updateAdminSchema), update);
router.delete("/:id", destroy);

export default router;
