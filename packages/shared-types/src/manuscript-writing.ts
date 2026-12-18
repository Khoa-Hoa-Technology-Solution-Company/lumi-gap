/** Word units are thousandths of a word, split by character ownership inside mixed words. */
export interface ManuscriptWritingAllocation {
  totalWords: number;
  unknownWordUnits: number;
  externalWordUnits?: number;
  externalBasisPoints?: number;
  unknownBasisPoints?: number;
  sourceCoverageBasisPoints?: number;
  members?: { userId: string; retainedWordUnits: number; overallBasisPoints: number }[];
}

export interface ManuscriptWritingSection extends ManuscriptWritingAllocation {
  title: string | null;
  level: 0 | 1 | 2;
  line: number;
}

export interface ManuscriptWritingCalculation {
  algorithmVersion: "RETAINED_WRITING_V1";
  totalWords: number;
  attributedWordUnits: number;
  unknownWordUnits: number;
  externalWordUnits?: number;
  externalBasisPoints?: number;
  unknownBasisPoints?: number;
  sourceCoverageBasisPoints?: number;
  coverageBasisPoints: number;
  recordedFrom?: string | null;
  recordedThrough?: string | null;
  members: { userId: string; name: string; retainedWordUnits: number; overallBasisPoints: number; suggestedBasisPoints: number | null }[];
  files: (ManuscriptWritingAllocation & { id: string; path: string; sections?: ManuscriptWritingSection[] })[];
}
export interface ManuscriptWritingReport {
  id: string; manuscriptId: string; snapshotId: string; snapshotLabel: string; title: string;
  sourceVersion: number; status: "QUEUED" | "COMPLETED" | "FAILED";
  createdAt: string; calculatedAt: string | null; inputHash: string | null;
  isStale: boolean; result: ManuscriptWritingCalculation | null;
}
export interface ManuscriptWritingReference {
  reportId: string; snapshotId: string; inputHash: string; algorithmVersion: "RETAINED_WRITING_V1";
  coverageBasisPoints: number;
  recordedFrom: string;
  recordedThrough: string;
  suggestedParticipation: { userId: string; basisPoints: number }[];
}

export type ManuscriptWritingOrigin =
  | { kind: "MEMBER"; userId: string; name: string }
  | { kind: "GITHUB"; repository: string; branch: string; commitSha: string; path: string }
  | { kind: "UNKNOWN" };

export interface ManuscriptWritingAttribution {
  fileId: string;
  sequence: number;
  fileVersion: number;
  sourceLength: number;
  truncated: boolean;
  ranges: { from: number; to: number; origin: ManuscriptWritingOrigin; recordedAt?: string }[];
}
