import express from "express";
import { gatewayCallback, fakeGatewayPage } from "../controllers/payment.controller.js";
import config from "../config/env.js";

const router = express.Router();

router.get("/callback", gatewayCallback);
if (config.payment.gateway === "fake" && !config.isProd) {
  router.get("/fake-gateway/:authority", fakeGatewayPage);
}

export default router;
