import express from "express";
import { index, show, store, update, setDefault, destroy } from "../../controllers/customer/address.controller.js";
import { protect, authorize } from "../../middlewares/auth.middleware.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { createAddressSchema, updateAddressSchema } from "../../validators/customer.validator.js";

const router = express.Router();
router.use(protect, authorize("customer"));

router.get("/", index);
router.post("/", validate(createAddressSchema), store);
router.get("/:id", show);
router.put("/:id", validate(updateAddressSchema), update);
router.patch("/:id/default", setDefault);
router.delete("/:id", destroy);

export default router;
