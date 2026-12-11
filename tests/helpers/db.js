import mongoose from "mongoose";

let memoryServer;

/**
 * Uses MONGO_URI_TEST (a real mongod, fresh random database per test file) when set,
 * otherwise spins up an in-memory server (mongodb-memory-server downloads a mongod
 * binary on first use; set MONGOMS_SYSTEM_BINARY to reuse a locally installed one).
 */
export const startTestDb = async () => {
  let uri;
  if (process.env.MONGO_URI_TEST) {
    const url = new URL(process.env.MONGO_URI_TEST);
    url.pathname = `/shopik_test_${process.pid}_${Date.now()}`;
    uri = url.toString();
  } else {
    const { MongoMemoryServer } = await import("mongodb-memory-server");
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri();
  }
  await mongoose.connect(uri);
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
};

export const clearDb = async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
};

export const stopTestDb = async () => {
  if (!memoryServer) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
};
