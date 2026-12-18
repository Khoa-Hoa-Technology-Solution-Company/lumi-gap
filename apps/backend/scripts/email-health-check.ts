/**
 * Email system health check - Quick diagnostic
 * Usage: tsx scripts/email-health-check.ts
 */

import { env } from "../src/config/env.js";
import { logoAssetExists } from "../src/infrastructure/mail/transactional-mail.js";

function healthCheck() {
  console.log("🏥 LumiGap Email System Health Check\n");

  const checks = {
    deliveryMode: {
      status: env.EMAIL_DELIVERY_MODE === "smtp" ? "✅" : "⚠️",
      value: env.EMAIL_DELIVERY_MODE,
      issue: env.EMAIL_DELIVERY_MODE !== "smtp" ? "Not in SMTP mode - emails won't be sent" : undefined,
    },
    smtpHost: {
      status: env.SMTP_HOST ? "✅" : "❌",
      value: env.SMTP_HOST || "NOT SET",
      issue: !env.SMTP_HOST ? "SMTP host not configured" : undefined,
    },
    smtpPort: {
      status: env.SMTP_PORT ? "✅" : "❌",
      value: env.SMTP_PORT || "NOT SET",
      issue: !env.SMTP_PORT ? "SMTP port not configured" : undefined,
    },
    smtpUser: {
      status: env.SMTP_USER ? "✅" : "⚠️",
      value: env.SMTP_USER ? `${env.SMTP_USER.slice(0, 10)}...` : "NOT SET",
      issue: !env.SMTP_USER ? "No SMTP authentication (may work for local dev)" : undefined,
    },
    smtpPass: {
      status: env.SMTP_PASS ? "✅" : "⚠️",
      value: env.SMTP_PASS ? "********" : "NOT SET",
      issue: !env.SMTP_PASS ? "No SMTP password (may work for local dev)" : undefined,
    },
    fromAddress: {
      status: env.SMTP_FROM ? "✅" : "❌",
      value: env.SMTP_FROM || "NOT SET",
      issue: !env.SMTP_FROM ? "From address not configured" : undefined,
    },
    fromName: {
      status: env.MAIL_FROM_NAME ? "✅" : "⚠️",
      value: env.MAIL_FROM_NAME || "NOT SET",
      issue: !env.MAIL_FROM_NAME ? "From name not set - will use address only" : undefined,
    },
    publicOrigin: {
      status: env.PUBLIC_WEB_ORIGIN ? "✅" : "⚠️",
      value: env.PUBLIC_WEB_ORIGIN || "NOT SET",
      issue: !env.PUBLIC_WEB_ORIGIN ? "Public origin not set - email links may break" : undefined,
    },
    logoAsset: {
      status: logoAssetExists() ? "✅" : "❌",
      value: logoAssetExists() ? "Present" : "MISSING",
      issue: !logoAssetExists() ? "Logo PNG not found - run 'npm run build' first" : undefined,
    },
  };

  console.log("Configuration:");
  for (const [key, check] of Object.entries(checks)) {
    console.log(`  ${check.status} ${key}: ${check.value}`);
    if (check.issue) {
      console.log(`     ⚠️  ${check.issue}`);
    }
  }

  const critical = Object.values(checks).filter(c => c.status === "❌").length;
  const warnings = Object.values(checks).filter(c => c.status === "⚠️").length;

  console.log("\n" + "=".repeat(60));

  if (critical > 0) {
    console.log(`\n❌ CRITICAL: ${critical} issue(s) must be fixed`);
    console.log("   Email delivery will NOT work\n");
    process.exit(1);
  } else if (warnings > 0) {
    console.log(`\n⚠️  WARNING: ${warnings} issue(s) detected`);
    console.log("   Email delivery may work but not optimal\n");
    process.exit(0);
  } else {
    console.log("\n✅ ALL CHECKS PASSED");
    console.log("   Email system is properly configured\n");
    console.log("💡 Run test: npx tsx scripts/test-email-delivery.ts your@email.com");
    process.exit(0);
  }
}

healthCheck();
