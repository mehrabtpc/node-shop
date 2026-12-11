import config from "../config/env.js";

export const getUnitPrice = (product, now = new Date()) => {
  const base = product.base_price;
  const discount = product.discount || 0;
  const active = discount > 0 && (!product.discount_until || new Date(product.discount_until) > now);
  if (!active) return base;

  const price = product.discount_type === "flat" ? base - discount : base * (1 - Math.min(discount, 100) / 100);
  return Math.max(Math.round(price), 0);
};

export const isPurchasable = (product) =>
  product.status === "available" && product.is_in_stock !== false && product.inventory > 0;

export const computeTotals = ({ itemsPrice, discount = 0, pricing = config.pricing }) => {
  const appliedDiscount = Math.min(Math.max(discount, 0), itemsPrice);
  const taxable = itemsPrice - appliedDiscount;
  const free = pricing.freeShippingThreshold > 0 && taxable >= pricing.freeShippingThreshold;
  const shipping = itemsPrice === 0 || free ? 0 : pricing.shippingPrice;
  const tax = Math.round((taxable * pricing.taxPercent) / 100);
  return { itemsPrice, discount: appliedDiscount, shipping, tax, total: taxable + shipping + tax };
};
