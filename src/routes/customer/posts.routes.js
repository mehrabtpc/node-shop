import express from "express";
import { createComment, myComments, deleteComment } from "../../controllers/customer/posts-comment.controller.js";
import { protect, authorize } from "../../middlewares/auth.middleware.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { commentLimiter } from "../../middlewares/rateLimit.middleware.js";
import { commentSchema } from "../../validators/customer.validator.js";

const router = express.Router();
router.use(protect, authorize("customer"));

router.get("/comments", myComments);
router.delete("/comments/:commentId", deleteComment);
router.post("/:id/comments", commentLimiter, validate(commentSchema), createComment);

export default router;
