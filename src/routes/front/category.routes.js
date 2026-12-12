import express from "express";
import { getCategories, getCategoryBySlug, getCategoryProducts } from "../../controllers/front/category.controller.js";
import { validateQuery } from "../../middlewares/validate.middleware.js";
import { categoriesQuery, productListQuery } from "../../validators/catalog.validator.js";

const router = express.Router();

router.get("/", validateQuery(categoriesQuery), getCategories);
router.get("/:slug", getCategoryBySlug);
router.get("/:slug/products", validateQuery(productListQuery), getCategoryProducts);

export default router;
