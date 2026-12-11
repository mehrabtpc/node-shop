import app from "./app.js";
import config from "./config/env.js";
import { connectDB, disconnectDB } from "./config/db.js";

await connectDB();

const server = app.listen(config.port, () => {
  console.log(`Server listening on port ${config.port} (${config.env})`);
});

const shutdown = (signal) => {
  console.log(`${signal} received, shutting down...`);
  server.close(async () => {
    await disconnectDB();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
};
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
