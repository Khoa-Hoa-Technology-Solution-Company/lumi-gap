import type { Prisma } from "../../generated/prisma/client.js";

export const EMAIL_VERIFICATION_TOKEN_TTL_HOURS = 24;
export const EMAIL_VERIFICATION_TOKEN_TTL_MS = EMAIL_VERIFICATION_TOKEN_TTL_HOURS * 60 * 60 * 1_000;

export type EmailVerificationPurpose =
  | "PRIMARY_EMAIL_VERIFICATION"
  | "SECONDARY_EMAIL_VERIFICATION"
  | "ADMIN_EMAIL_CHANGE";

export type EmailVerificationDeliveryState = "PENDING" | "SENT" | "DISABLED" | "FAILED";

export interface ReplaceEmailVerificationTokenInput {
  userId: string;
  userEmailId: string;
  email: string;
  purpose: EmailVerificationPurpose;
  tokenHash: string;
  deliveryState: EmailVerificationDeliveryState;
  issuedAt: Date;
  expiresAt: Date;
}

/**
 * Serializes verification-token issuance per user (consistent lock ordering: users -> tokens),
 * purges expired unconsumed rows, invalidates any prior active token for the same email + purpose,
 * and inserts the replacement token. The SQL migration's partial unique index is the database-level
 * second guard preventing two simultaneously active links for the same email and purpose.
 */
export async function replaceActiveEmailVerificationToken(
  tx: Prisma.TransactionClient,
  input: ReplaceEmailVerificationTokenInput,
): Promise<{ id: string }> {
  await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${input.userId}::uuid FOR UPDATE`;

  // Clean up expired unconsumed tokens for this email address to keep the table compact.
  await tx.emailVerificationToken.deleteMany({
    where: {
      userEmailId: input.userEmailId,
      consumedAt: null,
      expiresAt: { lte: input.issuedAt },
    },
  });

  // Invalidate any still-active token for the exact email + purpose before creating the new one.
  await tx.emailVerificationToken.updateMany({
    where: {
      userEmailId: input.userEmailId,
      purpose: input.purpose,
      consumedAt: null,
      invalidatedAt: null,
    },
    data: { invalidatedAt: input.issuedAt },
  });

  const created = await tx.emailVerificationToken.create({
    data: {
      userId: input.userId,
      userEmailId: input.userEmailId,
      email: input.email,
      purpose: input.purpose,
      deliveryState: input.deliveryState,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
    },
    select: { id: true },
  });

  return created;
}

export async function invalidatePendingEmailVerificationTokens(
  tx: Prisma.TransactionClient,
  userId: string,
  now: Date,
  userEmailId?: string,
): Promise<number> {
  const result = await tx.emailVerificationToken.updateMany({
    where: {
      userId,
      ...(userEmailId ? { userEmailId } : {}),
      consumedAt: null,
      invalidatedAt: null,
    },
    data: { invalidatedAt: now },
  });
  return result.count;
}

export async function replaceActiveAdminEmailChangeToken(
  tx: Prisma.TransactionClient,
  input: {
    userId: string;
    email: string;
    tokenHash: string;
    deliveryState: EmailVerificationDeliveryState;
    issuedAt: Date;
    expiresAt: Date;
  },
): Promise<{ id: string }> {
  await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${input.userId}::uuid FOR UPDATE`;

  await tx.emailVerificationToken.updateMany({
    where: {
      userId: input.userId,
      purpose: "ADMIN_EMAIL_CHANGE",
      consumedAt: null,
      invalidatedAt: null,
    },
    data: { invalidatedAt: input.issuedAt },
  });

  return tx.emailVerificationToken.create({
    data: {
      userId: input.userId,
      userEmailId: null,
      email: input.email,
      purpose: "ADMIN_EMAIL_CHANGE",
      deliveryState: input.deliveryState,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
    },
    select: { id: true },
  });
}
