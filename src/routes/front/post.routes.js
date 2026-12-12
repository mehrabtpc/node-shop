import express from "express";
import { getPosts, getPostCategories, getPostById, getPostComments } from "../../controllers/front/post.controller.js";
import { validateQuery } from "../../middlewares/validate.middleware.js";
import { postListQuery, pageQuery } from "../../validators/catalog.validator.js";

const router = express.Router();

router.get("/", validateQuery(postListQuery), getPosts);
router.get("/categories", getPostCategories); // before /:id
router.get("/:id", getPostById);
router.get("/:id/comments", validateQuery(pageQuery), getPostComments);

export default router;
