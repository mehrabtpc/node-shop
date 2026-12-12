import Order from "../../models/order.model.js";
import Address from "../../models/address.model.js";
import Wishlist from "../../models/wishlist.model.js";
import Review from "../../models/review.model.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";

export const dashboard = asyncHandler(async (req, res) => {
  const userId = req.user._id;

  const [byStatus, spent, recent, addresses, wishlist, reviews] = await Promise.all([
    Order.aggregate([{ $match: { user: userId } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    Order.aggregate([
      { $match: { user: userId, isPaid: true, status: { $ne: "cancelled" } } },
      { $group: { _id: null, total: { $sum: "$totalPrice" } } },
    ]),
    Order.find({ user: userId }).sort({ createdAt: -1 }).limit(5).select("orderNumber status totalPrice isPaid paymentMethod createdAt"),
    Address.countDocuments({ user: userId }),
    Wishlist.findOne({ user: userId }).select("products"),
    Review.countDocuments({ user: userId }),
  ]);

  const statusCounts = { pending: 0, processing: 0, shipped: 0, delivered: 0, cancelled: 0 };
  for (const s of byStatus) statusCounts[s._id] = s.n;

  sendSuccess(res, {
    message: "i'm customer",
    data: {
      user: req.user,
      orders: {
        total: Object.values(statusCounts).reduce((a, b) => a + b, 0),
        byStatus: statusCounts,
        totalSpent: spent[0]?.total ?? 0,
        recent,
      },
      addresses,
      wishlist: wishlist?.products.length ?? 0,
      reviews,
    },
  });
});
