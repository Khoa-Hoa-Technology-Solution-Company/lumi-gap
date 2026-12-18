import crypto from "node:crypto";
import type { AuthResponse } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { redis } from "../../infrastructure/redis.js";

const OAUTH_EXCHANGE_TTL_SECONDS = 60;
const KEY_PREFIX = "oauth:exchange:";

function exchangeKey(code: string): string {
  const digest = crypto.createHash("sha256").update(code).digest("hex");
  return `${KEY_PREFIX}${digest}`;
}

/** What a code stands for. `codeChallenge` is set when a mobile app started the sign-in. */
interface ExchangeRecord {
  result: AuthResponse;
  codeChallenge?: string;
}

function invalid(): AppError {
  return AppError.unauthorized("OAuth exchange code is invalid or expired");
}

/** RFC 7636 S256: base64url(sha256(verifier)) compared in constant time. */
function verifierMatches(verifier: string | undefined, challenge: string): boolean {
  if (!verifier) return false;
  const expected = Buffer.from(challenge);
  const actual = Buffer.from(crypto.createHash("sha256").update(verifier).digest("base64url"));
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

export const oauthExchangeService = {
  async create(result: AuthResponse, options: { codeChallenge?: string } = {}): Promise<string> {
    const code = crypto.randomBytes(32).toString("base64url");
    const record: ExchangeRecord = { result, ...(options.codeChallenge ? { codeChallenge: options.codeChallenge } : {}) };
    const stored = await redis.set(
      exchangeKey(code),
      JSON.stringify(record),
      "EX",
      OAUTH_EXCHANGE_TTL_SECONDS,
      "NX",
    );
    if (stored !== "OK") throw AppError.serviceUnavailable("Unable to complete Google sign-in");
    return code;
  },

  /**
   * One use only: the record is deleted before the verifier is checked, so a wrong
   * verifier burns the code instead of allowing another guess.
   */
  async consume(code: string, codeVerifier?: string): Promise<AuthResponse> {
    const raw = await redis.getdel(exchangeKey(code));
    if (!raw) throw invalid();

    let record: ExchangeRecord;
    try {
      record = JSON.parse(raw) as ExchangeRecord;
    } catch {
      throw invalid();
    }
    if (!record?.result) throw invalid();
    if (record.codeChallenge && !verifierMatches(codeVerifier, record.codeChallenge)) throw invalid();
    return record.result;
  },
};
