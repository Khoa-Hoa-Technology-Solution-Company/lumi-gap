import type { ISODateString } from "./common.js";

/* ------------------------------------------------------------------ */
/*  Credit types — framework-agnostic                                  */
/* ------------------------------------------------------------------ */

export type CreditTransactionType = "charge" | "refund" | "reward";

export type CreditAction =
  | "semantic_search"
  | "trends_deterministic"
  | "search_rerank"
  | "fast_report"
  | "standard_report"
  | "deep_mcp_report"
  | "generate_gaps"
  | "generate_directions"
  | "gap_closure_check"
  | "project_chat_message"
  | "paper_request"
  | "paper_download"
  | "credit_topup"
  | "paper_upload_reward"
  | "paper_review_system_key"
  | "paper_review_personal_key"
  | "paper_format_check"
  | "mentor_assessment"
  | "generate_brief_questions";

export interface CreditTransaction {
  id: string;
  userId: string;
  type: CreditTransactionType;
  action: CreditAction;
  amount: number;
  balanceAfter?: number;
  targetKind?: string;
  targetId?: string;
  status: "applied" | "refunded";
  refundedTransactionId?: string;
  metadata?: {
    description?: string;
    uploaderName?: string;
    [key: string]: unknown;
  };
  createdAt: ISODateString;
  updatedAt: ISODateString;
}

export interface CreditBalance {
  credits: number;
}

export type PaymentOrderStatus = "pending" | "paid" | "cancelled" | "expired";

export interface PaymentOrder {
  id: string;
  orderCode: number;
  amount: number;
  credits: number;
  status: PaymentOrderStatus;
  checkoutUrl?: string | null;
  /** VietQR text to pay by bank transfer. */
  qrCode?: string | null;
  /** Seconds left to pay; 0 once closed. */
  expiresInSeconds?: number;
  paidAt?: ISODateString | null;
  createdAt: ISODateString;
  updatedAt: ISODateString;
}

export interface CreditSummary {
  balance: number;
  totalSpent: number;
  totalRefunded: number;
  totalRewards: number;
  totalPurchased: number;
  totalTopupVnd: number;
  transactionCount: number;
}

/** Credit cost table exposed to frontend for UI display. */
export const AI_CREDIT_COSTS_CLIENT = {
  search_rerank: 5,
  fast_report: 20,
  standard_report: 50,
  deep_mcp_report: 100,
  generate_gaps: 30,
  generate_directions: 15,
  gap_closure_check: 10,
  project_chat_message: 1,
} as const;
