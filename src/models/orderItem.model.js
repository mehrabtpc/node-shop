import mongoose from "mongoose";

// Snapshot of what was bought, at the price paid. Never re-derived from the product.
const orderItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
  name: { type: String, required: true },
  image: { type: String },
  quantity: { type: Number, required: true, min: [1, "تعداد نمی‌تواند کمتر از ۱ باشد"] },
  price: { type: Number, required: true, min: 0 },
  totalPrice: { type: Number, required: true, min: 0 },
});

export default orderItemSchema;
