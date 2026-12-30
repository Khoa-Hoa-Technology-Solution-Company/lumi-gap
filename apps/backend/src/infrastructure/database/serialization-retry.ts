import { setTimeout as sleep } from "node:timers/promises";

import { AppError } from "../../common/exceptions/app-error.js";
import { logger } from "../logger.js";

export const SERIALIZATION_MAX_ATTEMPTS = 5;
const BASE_DELAY_MS = 20;

/**
 * True when PostgreSQL aborted a transaction because of a concurrent one, which means it was
 * fully rolled back and can be run again.
 *
 * Prisma reports this as P2034 when a query fails, but a conflict raised by COMMIT itself
 * reaches us as the bare driver error, without a Prisma code.
 */
export function isSerializationConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, name, cause } = error as { code?: unknown; name?: unknown; cause?: { kind?: unknown } | null };
  return code === "P2034" || (name === "DriverAdapterError" && cause?.kind === "TransactionWriteConflict");
}

/**
 * Runs `work` again, after a short jittered backoff, while it fails with a serialization conflict.
 * Any other error is rethrown at once. When every attempt conflicts, throws a 503 the client can retry.
 *
 * `work` must contain the whole transaction, plus any earlier read the transaction relies on
 * (such as an idempotency key lookup), so that each attempt sees what the winner committed.
 */
export async function retryOnSerializationConflict<T>(
  work: () => Promise<T>,
  { operation, busyMessage }: { operation: string; busyMessage: string },
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      if (!isSerializationConflict(error)) throw error;
      if (attempt >= SERIALIZATION_MAX_ATTEMPTS) {
        logger.warn({ err: error, operation, attempts: attempt }, "serialization conflict persisted after all retries");
        throw AppError.serviceUnavailable(busyMessage);
      }
      const ceiling = BASE_DELAY_MS * 2 ** (attempt - 1);
      await sleep(ceiling / 2 + Math.random() * (ceiling / 2));
    }
  }
}
