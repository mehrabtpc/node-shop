import Cart from "../../models/cart.model.js";
import Product from "../../models/product.model.js";
import AppError from "../../utils/AppError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import { getUnitPrice, isPurchasable } from "../../services/pricing.service.js";

const findOrCreateCart = (userId) =>
  Cart.findOneAndUpdate({ user: userId }, { $setOnInsert: { user: userId } }, { upsert: true, new: true });

/** Cart as the storefront needs it: live prices, availability and totals. */
const presentCart = async (cart) => {
  const products = await Product.find({ _id: { $in: cart.items.map((i) => i.product) } });
  const byId = new Map(products.map((p) => [String(p._id), p]));
  let itemsPrice = 0;
  let totalQuantity = 0;

  const items = cart.items.map((item) => {
    const product = byId.get(String(item.product));
    if (!product) return { productId: item.product, quantity: item.quantity, available: false, problem: "not_found" };

    const unitPrice = getUnitPrice(product);
    const purchasable = isPurchasable(product);
    const enough = item.quantity <= product.inventory;
    const lineTotal = unitPrice * item.quantity;
    if (purchasable && enough) {
      itemsPrice += lineTotal;
      totalQuantity += item.quantity;
    }
    return {
      productId: product._id,
      name: product.name,
      slug: product.slug,
      image: product.main_image,
      quantity: item.quantity,
      unitPrice,
      lineTotal,
      available: purchasable && enough,
      ...(!purchasable ? { problem: "unavailable" } : !enough ? { problem: "insufficient_stock", stock: product.inventory } : {}),
    };
  });

  return { items, itemsPrice, totalQuantity };
};

const loadPurchasable = async (productId, quantity) => {
  const product = await Product.findById(productId);
  if (!product || product.status !== "available") throw new AppError("محصول پیدا نشد", 404);
  if (!isPurchasable(product)) throw new AppError("این محصول موجود نیست", 409);
  if (quantity > product.inventory) {
    throw new AppError(`تنها ${product.inventory} عدد از این محصول موجود است`, 409, [{ field: "quantity", available: product.inventory }]);
  }
};

export const getCart = asyncHandler(async (req, res) => {
  const cart = await findOrCreateCart(req.user._id);
  sendSuccess(res, { data: await presentCart(cart) });
});

export const addToCart = asyncHandler(async (req, res) => {
  const { productId, quantity } = req.body;
  const cart = await findOrCreateCart(req.user._id);
  const existing = cart.items.find((i) => String(i.product) === productId);
  const nextQuantity = (existing?.quantity ?? 0) + quantity;

  await loadPurchasable(productId, nextQuantity);
  if (existing) existing.quantity = nextQuantity;
  else cart.items.push({ product: productId, quantity });
  await cart.save();

  sendSuccess(res, { message: "به سبد خرید اضافه شد", data: await presentCart(cart) });
});

export const updateCartItem = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  const cart = await findOrCreateCart(req.user._id);
  const item = cart.items.find((i) => String(i.product) === productId);
  if (!item) throw new AppError("این محصول در سبد خرید نیست", 404);

  await loadPurchasable(productId, req.body.quantity);
  item.quantity = req.body.quantity;
  await cart.save();

  sendSuccess(res, { data: await presentCart(cart) });
});

export const removeFromCart = asyncHandler(async (req, res) => {
  const cart = await findOrCreateCart(req.user._id);
  cart.items = cart.items.filter((i) => String(i.product) !== req.params.productId);
  await cart.save();
  sendSuccess(res, { data: await presentCart(cart) });
});

export const clearCart = asyncHandler(async (req, res) => {
  const cart = await findOrCreateCart(req.user._id);
  cart.items = [];
  await cart.save();
  sendSuccess(res, { message: "سبد خرید خالی شد", data: await presentCart(cart) });
});
