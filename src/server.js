import app from "./app.js";
import config from "./config/env.js";
import { connectDB, disconnectDB } from "./config/db.js";
import { expirePendingOrders } from "./services/order.service.js";

await connectDB();

const server = app.listen(config.port, () => {
  console.log(`Server listening on port ${config.port} (${config.env})`);
});

// Unpaid online orders hold stock; release it once their payment window is over.
const expiryTimer = setInterval(async () => {
  try {
    const n = await expirePendingOrders();
    if (n) console.log(`Expired ${n} unpaid order(s)`);
  } catch (err) {
    console.error("expirePendingOrders failed", err);
  }
}, config.orders.expireJobMinutes * 60 * 1000);
expiryTimer.unref();

const shutdown = (signal) => {
  console.log(`${signal} received, shutting down...`);
  clearInterval(expiryTimer);
  server.close(async () => {
    await disconnectDB();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
};
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
