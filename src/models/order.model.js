import mongoose from "mongoose";
import orderItemSchema from "./orderItem.model.js";

export const ORDER_STATUSES = ["pending", "processing", "shipped", "delivered", "cancelled"];

const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    items: { type: [orderItemSchema], validate: (v) => v.length > 0 },

    shippingAddress: {
      recipient: { type: String },
      address: { type: String, required: true },
      city: { type: String, required: true },
      postalCode: { type: String, required: true },
      phone: { type: String, required: true },
    },

    paymentMethod: { type: String, required: true, enum: ["online", "cash"] },

    itemsPrice: { type: Number, required: true, min: 0 },
    discountPrice: { type: Number, default: 0, min: 0 },
    couponCode: { type: String },
    coupon: { type: mongoose.Schema.Types.ObjectId, ref: "Coupon" },
    shippingPrice: { type: Number, default: 0, min: 0 },
    taxPrice: { type: Number, default: 0, min: 0 },
    totalPrice: { type: Number, required: true, min: 0 },

    isPaid: { type: Boolean, default: false },
    paidAt: { type: Date },

    // pending    = online order waiting for payment (stock is reserved until expiresAt)
    // processing = paid online order, or confirmed cash-on-delivery order
    status: { type: String, enum: ORDER_STATUSES, default: "pending", index: true },
    expiresAt: { type: Date },

    stockRestored: { type: Boolean, default: false },
    refundRequired: { type: Boolean, default: false },
    cancelledAt: { type: Date },
    cancelReason: { type: String },
    shippedAt: { type: Date },
    deliveredAt: { type: Date },
  },
  { timestamps: true }
);

orderSchema.index({ status: 1, expiresAt: 1 });
orderSchema.index({ user: 1, createdAt: -1 });

const Order = mongoose.models.Order || mongoose.model("Order", orderSchema);
export default Order;
