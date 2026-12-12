import express from "express";
import { getProducts, suggestProducts, getProductBySlug, getRelatedProducts, getProductReviews } from "../../controllers/front/product.controller.js";
import { validateQuery } from "../../middlewares/validate.middleware.js";
import { productListQuery, suggestQuery, pageQuery } from "../../validators/catalog.validator.js";

const router = express.Router();

router.get("/", validateQuery(productListQuery), getProducts);
router.get("/suggest", validateQuery(suggestQuery), suggestProducts); // before /:slug
router.get("/:slug", getProductBySlug);
router.get("/:slug/related", getRelatedProducts);
router.get("/:slug/reviews", validateQuery(pageQuery), getProductReviews);

export default router;
