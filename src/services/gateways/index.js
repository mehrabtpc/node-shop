import config from "../../config/env.js";
import { ZarinpalGateway } from "./zarinpal.gateway.js";
import { fakeGateway } from "./fake.gateway.js";

let instance;

export const getGateway = () => {
  if (!instance) {
    instance =
      config.payment.gateway === "fake"
        ? fakeGateway
        : new ZarinpalGateway({ ...config.payment.zarinpal, priceUnit: config.payment.priceUnit });
  }
  return instance;
};
