import mongoose from "mongoose";
import Order from "../models/order.model.js";
import Product from "../models/product.model.js";
import Review from "../models/review.model.js";

/** Only people who actually bought (paid or delivered, not cancelled) the product may review it. */
export const hasPurchased = (userId, productId) =>
  Order.exists({
    user: userId,
    "items.product": productId,
    status: { $ne: "cancelled" },
    $or: [{ isPaid: true }, { status: "delivered" }],
  });

/** Keeps Product.rating / num_reviews equal to the average of *approved* reviews. */
export const recalcProductRating = async (productId) => {
  const [agg] = await Review.aggregate([
    { $match: { product: new mongoose.Types.ObjectId(String(productId)), status: "approved" } },
    { $group: { _id: null, avg: { $avg: "$rating" }, n: { $sum: 1 } } },
  ]);
  await Product.updateOne(
    { _id: productId },
    { $set: { rating: agg ? Math.round(agg.avg * 10) / 10 : 0, num_reviews: agg ? agg.n : 0 } }
  );
};
