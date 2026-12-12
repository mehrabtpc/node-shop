import express from "express";
import { getWishlist, addToWishlist, removeFromWishlist } from "../../controllers/customer/wishlist.controller.js";
import { protect, authorize } from "../../middlewares/auth.middleware.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { wishlistAddSchema } from "../../validators/customer.validator.js";

const router = express.Router();
router.use(protect, authorize("customer"));

router.get("/", getWishlist);
router.post("/", validate(wishlistAddSchema), addToWishlist);
router.delete("/:productId", removeFromWishlist);

export default router;
