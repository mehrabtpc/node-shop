import express from "express";
import { protect, authorize } from "../../middlewares/auth.middleware.js";

const router = express.Router();

router.get("/", protect, authorize("customer"), (req, res) => {
  res.json({ success: true, message: "i'm customer" });
});

export default router;
