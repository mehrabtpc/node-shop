import express from "express";
import { dashboard } from "../../controllers/customer/dashboard.controller.js";
import { protect, authorize } from "../../middlewares/auth.middleware.js";

const router = express.Router();
router.get("/", protect, authorize("customer"), dashboard);
export default router;
