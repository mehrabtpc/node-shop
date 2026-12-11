import express from "express";
import { getCart, addToCart, updateCartItem, removeFromCart, clearCart } from "../../controllers/front/cart.controller.js";
import { protect, authorize } from "../../middlewares/auth.middleware.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { addToCartSchema, updateCartItemSchema } from "../../validators/shop.validator.js";

const router = express.Router();

router.use(protect, authorize("customer"));

router.get("/", getCart);
router.post("/", validate(addToCartSchema), addToCart);
router.put("/:productId", validate(updateCartItemSchema), updateCartItem);
router.delete("/:productId", removeFromCart);
router.delete("/", clearCart);

export default router;
