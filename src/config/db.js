import mongoose from "mongoose";
import config from "./env.js";

mongoose.set("strictQuery", true);

export const connectDB = async (uri = config.mongoUri) => {
  await mongoose.connect(uri);
  console.log("Connected to MongoDB");
};

export const disconnectDB = async () => {
  await mongoose.disconnect();
};
