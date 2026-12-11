import asyncHandler from "../utils/asyncHandler.js";
import config from "../config/env.js";
import { handleCallback, callbackUrl } from "../services/payment.service.js";

const str = (v) => (typeof v === "string" ? v : undefined);

// The browser is sent here by the gateway. We verify server-side, then hand the
// user back to the storefront with a result they can display.
export const gatewayCallback = asyncHandler(async (req, res) => {
  const { outcome, orderId } = await handleCallback({ authority: str(req.query.Authority), status: str(req.query.Status) });
  const url = new URL("/payment/result", config.clientUrl);
  url.searchParams.set("status", outcome);
  if (orderId) url.searchParams.set("order", orderId);
  res.redirect(302, url.toString());
});

// Local development only (PAYMENT_GATEWAY=fake): pretend to be the bank page.
export const fakeGatewayPage = (req, res) => {
  const url = new URL(callbackUrl());
  url.searchParams.set("Authority", req.params.authority);
  url.searchParams.set("Status", req.query.status === "NOK" ? "NOK" : "OK");
  res.redirect(302, url.toString());
};
