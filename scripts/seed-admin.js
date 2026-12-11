import config from "../src/config/env.js";
import { connectDB, disconnectDB } from "../src/config/db.js";
import User from "../src/models/user.model.js";
import { passwordRule } from "../src/validators/auth.validator.js";

const { ADMIN_NAME = "Super Admin", ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;

if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error("Set ADMIN_EMAIL and ADMIN_PASSWORD (and optionally ADMIN_NAME) first.");
  process.exit(1);
}
const parsed = passwordRule.safeParse(ADMIN_PASSWORD);
if (!parsed.success) {
  console.error("ADMIN_PASSWORD is too weak:", parsed.error.issues.map((i) => i.message).join("; "));
  process.exit(1);
}

await connectDB(config.mongoUri);
const email = ADMIN_EMAIL.trim().toLowerCase();

if (await User.exists({ email })) {
  console.log(`A user with email ${email} already exists; nothing changed.`);
} else {
  await User.create({ name: ADMIN_NAME, email, password: ADMIN_PASSWORD, role: "super_admin", emailVerified: true });
  console.log(`Super admin created: ${email}`);
}
await disconnectDB();
