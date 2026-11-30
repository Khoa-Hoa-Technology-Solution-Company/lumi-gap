/**
 * Manual test script to verify email delivery works with current SMTP config.
 * Usage: tsx scripts/test-email-delivery.ts [recipient-email]
 */

import { authMailService } from "../src/modules/auth/auth-mail.service.js";
import { env } from "../src/config/env.js";
import { logger } from "../src/infrastructure/logger.js";

async function testEmailDelivery() {
  const recipientEmail = process.argv[2] || env.SMTP_FROM;

  if (!recipientEmail) {
    console.error("❌ Usage: tsx scripts/test-email-delivery.ts recipient@example.com");
    process.exit(1);
  }

  console.log("📧 Testing LumiGap Email Delivery System\n");
  console.log("Configuration:");
  console.log(`  - Delivery Mode: ${env.EMAIL_DELIVERY_MODE}`);
  console.log(`  - SMTP Host: ${env.SMTP_HOST}:${env.SMTP_PORT}`);
  console.log(`  - SMTP Secure: ${env.SMTP_SECURE}`);
  console.log(`  - SMTP User: ${env.SMTP_USER}`);
  console.log(`  - From Address: ${env.SMTP_FROM}`);
  console.log(`  - Recipient: ${recipientEmail}\n`);

  if (env.EMAIL_DELIVERY_MODE === "disabled") {
    console.error("❌ Email delivery is DISABLED. Set EMAIL_DELIVERY_MODE=smtp in .env");
    process.exit(1);
  }

  if (env.EMAIL_DELIVERY_MODE === "log") {
    console.warn("⚠️  Email delivery mode is LOG. Emails will only be logged, not sent.");
  }

  try {
    console.log("📨 Sending test email verification...");
    const verificationSent = await authMailService.sendEmailVerification(
      recipientEmail,
      "test-token-123",
      {
        name: "Test User",
        locale: "vi",
      }
    );

    if (verificationSent) {
      console.log("✅ Email verification sent successfully!\n");
    } else {
      console.log("⚠️  Email was not sent (delivery mode: disabled/log)\n");
    }

    console.log("📨 Sending test password reset email...");
    const resetSent = await authMailService.sendPasswordReset(
      recipientEmail,
      "Test User",
      "test-reset-token-456",
      {
        locale: "vi",
        ttlMinutes: 60,
      }
    );

    if (resetSent) {
      console.log("✅ Password reset email sent successfully!\n");
    } else {
      console.log("⚠️  Password reset email was not sent (delivery mode: disabled/log)\n");
    }

    console.log("🎉 Email delivery test completed successfully!");
    console.log("\nCheck your inbox at:", recipientEmail);
    console.log("If you don't see the emails:");
    console.log("  1. Check your spam/junk folder");
    console.log("  2. Verify SMTP credentials in .env file");
    console.log("  3. Check SMTP server logs");

    process.exit(0);
  } catch (error) {
    console.error("\n❌ Email delivery failed!");
    console.error("Error details:", error);

    if ((error as any).code === "EAUTH") {
      console.error("\n💡 Authentication failed. Check SMTP_USER and SMTP_PASS in .env");
    } else if ((error as any).code === "ECONNREFUSED") {
      console.error("\n💡 Connection refused. Check SMTP_HOST and SMTP_PORT in .env");
    } else if ((error as any).code === "ETIMEDOUT") {
      console.error("\n💡 Connection timed out. Check network and firewall settings");
    }

    process.exit(1);
  }
}

testEmailDelivery();
