import mongoose from "mongoose";

const addressSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    title: { type: String, trim: true }, // e.g. "خانه", "محل کار"
    recipient: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    province: { type: String, trim: true },
    city: { type: String, required: true, trim: true },
    address: { type: String, required: true, trim: true },
    postalCode: { type: String, required: true, trim: true },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// at most one default address per user, enforced by the database
addressSchema.index({ user: 1 }, { unique: true, partialFilterExpression: { isDefault: true }, name: "one_default_per_user" });

const Address = mongoose.models.Address || mongoose.model("Address", addressSchema);
export default Address;
