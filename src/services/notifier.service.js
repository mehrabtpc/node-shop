import config from "../config/env.js";

// In tests every message is captured here so tests can read tokens/links.
export const outbox = [];

/**
 * Placeholder transport. Replace the body with a real provider
 * (SMTP via nodemailer, Kavenegar/Ghasedak SMS, ...) when you decide on one.
 * `meta` carries machine-readable data (e.g. the raw token) for tests/dev.
 */
export const sendMessage = async ({ to, subject, text, meta = {} }) => {
  if (config.isTest) {
    outbox.push({ to, subject, text, meta });
    return;
  }
  if (!config.isProd) {
    console.log(`\n[notifier] to=${to}\n[notifier] ${subject}\n[notifier] ${text}\n`);
    return;
  }
  console.warn("[notifier] no transport configured; message to %s was NOT delivered", to);
};
