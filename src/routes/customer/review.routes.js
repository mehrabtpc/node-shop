import express from "express";
import { createReview, myReviews, updateReview, deleteReview } from "../../controllers/customer/review.controller.js";
import { protect, authorize } from "../../middlewares/auth.middleware.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { createReviewSchema, updateReviewSchema } from "../../validators/customer.validator.js";

const router = express.Router();
router.use(protect, authorize("customer"));

router.get("/", myReviews);
router.post("/", validate(createReviewSchema), createReview);
router.put("/:id", validate(updateReviewSchema), updateReview);
router.delete("/:id", deleteReview);

export default router;
