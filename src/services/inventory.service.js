import Product from "../models/product.model.js";
import AppError from "../utils/AppError.js";

const syncStockFlags = async (ids) => {
  await Product.updateMany({ _id: { $in: ids }, inventory: 0 }, { $set: { is_in_stock: false } });
  await Product.updateMany({ _id: { $in: ids }, inventory: { $gt: 0 }, is_in_stock: false }, { $set: { is_in_stock: true } });
};

export const restoreStock = async (lines) => {
  for (const line of lines) {
    await Product.updateOne(
      { _id: line.product },
      { $inc: { inventory: line.quantity, sold_count: -line.quantity } }
    );
  }
  await syncStockFlags(lines.map((l) => l.product));
};

/**
 * Atomically takes stock for every line. The conditional update guarantees
 * inventory can never go negative, even under concurrent checkouts. If a line
 * fails, the lines already taken are given back. (Works on a standalone mongod;
 * no transactions/replica set required.)
 */
export const reserveStock = async (lines) => {
  const taken = [];
  for (const line of lines) {
    const result = await Product.updateOne(
      { _id: line.product, status: "available", inventory: { $gte: line.quantity } },
      { $inc: { inventory: -line.quantity, sold_count: line.quantity } }
    );
    if (result.modifiedCount !== 1) {
      await restoreStock(taken);
      throw new AppError("موجودی برخی کالاها کافی نیست", 409, [
        { productId: String(line.product), name: line.name, reason: "insufficient_stock" },
      ]);
    }
    taken.push(line);
  }
  await syncStockFlags(taken.map((l) => l.product));
};
