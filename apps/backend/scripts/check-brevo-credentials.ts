/**
 * Quick check if Brevo credentials are properly configured
 */

import { env } from "../src/config/env.js";

console.log("🔍 Checking Brevo SMTP Credentials\n");

const checks = {
  smtpHost: {
    value: env.SMTP_HOST,
    expected: "smtp-relay.brevo.com",
    status: env.SMTP_HOST === "smtp-relay.brevo.com" ? "✅" : "❌",
  },
  smtpPort: {
    value: env.SMTP_PORT,
    expected: 587,
    status: env.SMTP_PORT === 587 ? "✅" : "⚠️",
  },
  smtpSecure: {
    value: env.SMTP_SECURE,
    expected: false,
    status: env.SMTP_SECURE === false ? "✅" : "⚠️",
  },
  smtpUser: {
    value: env.SMTP_USER || "NOT SET",
    expected: "xxxxx@smtp-brevo.com",
    status: env.SMTP_USER && env.SMTP_USER.includes("@smtp-brevo.com") ? "✅" : "❌",
  },
  smtpPass: {
    value: env.SMTP_PASS ? `${env.SMTP_PASS.slice(0, 15)}...${env.SMTP_PASS.slice(-6)}` : "NOT SET",
    expected: "xkeysib-... or xsmtpsib-...9Gv6yh",
    status: env.SMTP_PASS && (env.SMTP_PASS.startsWith("xkeysib-") || env.SMTP_PASS.startsWith("xsmtpsib-")) && env.SMTP_PASS.endsWith("9Gv6yh") ? "✅" : "❌",
  },
  smtpFrom: {
    value: env.SMTP_FROM || "NOT SET",
    expected: "lienhe@lumigap.io.vn",
    status: env.SMTP_FROM === "lienhe@lumigap.io.vn" ? "✅" : "❌",
  },
};

console.log("Configuration:");
for (const [key, check] of Object.entries(checks)) {
  console.log(`  ${check.status} ${key}`);
  console.log(`     Current:  ${check.value}`);
  if (check.status !== "✅") {
    console.log(`     Expected: ${check.expected}`);
  }
}

console.log("\n" + "=".repeat(60));

const errors = Object.entries(checks).filter(([, c]) => c.status === "❌");
const warnings = Object.entries(checks).filter(([, c]) => c.status === "⚠️");

if (errors.length > 0) {
  console.log("\n❌ ERRORS FOUND:");
  for (const [key, check] of errors) {
    console.log(`   - ${key}: ${check.value}`);
    console.log(`     → Should be: ${check.expected}`);
  }

  console.log("\n📝 To fix:");
  console.log("   1. Go to: https://app.brevo.com/settings/keys/smtp");
  console.log("   2. Copy SMTP Login (xxxxx@smtp-brevo.com)");
  console.log("   3. Copy SMTP Key (xkeysib-...9Gv6yh)");
  console.log("   4. Update apps/backend/.env:");
  console.log("      BREVO_SMTP_LOGIN=xxxxx@smtp-brevo.com");
  console.log("      BREVO_SMTP_KEY=xkeysib-...9Gv6yh");
  console.log("\n   See: BREVO_CREDENTIALS_NEEDED.md for details\n");

  process.exit(1);
} else if (warnings.length > 0) {
  console.log("\n⚠️  WARNINGS:");
  for (const [key, check] of warnings) {
    console.log(`   - ${key}: ${check.value} (expected: ${check.expected})`);
  }
  console.log("\n   Configuration may work but not optimal\n");
  process.exit(0);
} else {
  console.log("\n✅ ALL BREVO CREDENTIALS CONFIGURED!");
  console.log("\n📧 Next step:");
  console.log("   npx tsx scripts/test-email-delivery.ts your@email.com\n");
  process.exit(0);
}
