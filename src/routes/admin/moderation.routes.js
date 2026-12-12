import express from "express";
import { listReviews, setReviewStatus, deleteReview, listComments, setCommentStatus, deleteComment } from "../../controllers/admin/moderation.controller.js";
import { protect, adminOnly } from "../../middlewares/auth.middleware.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { moderationSchema } from "../../validators/customer.validator.js";

export const reviewRoutes = express.Router();
reviewRoutes.use(protect, adminOnly);
reviewRoutes.get("/", listReviews);
reviewRoutes.patch("/:id/status", validate(moderationSchema), setReviewStatus);
reviewRoutes.delete("/:id", deleteReview);

export const commentRoutes = express.Router();
commentRoutes.use(protect, adminOnly);
commentRoutes.get("/", listComments);
commentRoutes.patch("/:id/status", validate(moderationSchema), setCommentStatus);
commentRoutes.delete("/:id", deleteComment);
