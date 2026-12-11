import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema(
  {
    invoice: { type: mongoose.Schema.Types.ObjectId, ref: "Invoice", required: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    amount: { type: Number, required: true },
    method: { type: String, enum: ["online", "wallet", "cash_on_delivery"], required: true },
    gateway: { type: String },
    authority: { type: String, unique: true, sparse: true },
    paymentUrl: { type: String },
    refId: { type: String }, // bank/gateway reference number
    cardPan: { type: String },
    status: { type: String, enum: ["pending", "completed", "failed", "refunded"], default: "pending" },
    failureReason: { type: String },
    paidAt: { type: Date },
  },
  { timestamps: true }
);

const Payment = mongoose.models.Payment || mongoose.model("Payment", paymentSchema);
export default Payment;
