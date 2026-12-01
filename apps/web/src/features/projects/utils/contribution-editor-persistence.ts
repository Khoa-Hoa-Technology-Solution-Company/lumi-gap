import { inferContributionCategoryFromRoles, type ContributionInput, type WorkContribution } from "@trend/shared-types";

type SaveInput = ContributionInput & { clientKey?: string; expectedVersion?: number; correctionReason?: string };
type Api = { save: (input: SaveInput, id?: string) => Promise<WorkContribution>; detail: (id: string) => Promise<WorkContribution>; submit: (id: string, version: number) => Promise<WorkContribution> };
function content(input: ContributionInput) {
  return JSON.stringify({ title: input.title.trim(), description: input.description.trim(), category: input.category ?? inferContributionCategoryFromRoles(input.participants.flatMap(person => person.roles)), source: input.source, sourceRecord: input.sourceRecord,
    workDate: new Date(input.workDate).toISOString(), participants: input.participants.map(person => ({ userId: person.userId, roles: [...person.roles].sort(), participation: person.participation ?? {} })).sort((a, b) => a.userId.localeCompare(b.userId)),
    evidence: input.evidence.trim(), evidenceRefs: input.evidenceRefs.map(ref => ({ kind: ref.kind, id: ref.id })), outcome: input.outcome?.trim() ?? "", milestoneId: input.milestoneId || null, externalEvidence: input.externalEvidence ?? [] });
}
function uncertain(error: unknown) { const status = (error as { response?: { status?: number } } | null)?.response?.status; return !status || status >= 500 || status === 408; }

/** Reuse existing save/submit receipts. A lost save response must be resolved before
 * edited content can create another request, and a lost submit never creates a new record. */
export class ContributionEditorPersistence {
  record?: WorkContribution;
  private signature?: string;
  private pendingCreate?: { input: SaveInput; signature: string };
  private pendingEdit?: { input: SaveInput; signature: string; id: string };
  constructor(private api: Api, existing?: WorkContribution) { this.record = existing; }
  async run(input: ContributionInput, send: boolean, reason: string) {
    const signature = content(input);
    if (this.pendingCreate) {
      const pending = this.pendingCreate;
      this.record = await this.api.save(pending.input);
      this.signature = pending.signature; this.pendingCreate = undefined;
    }
    if (this.pendingEdit) {
      const pending = this.pendingEdit, latest = await this.api.detail(pending.id);
      if (content(latest) === pending.signature) { this.record = latest; this.signature = pending.signature; this.pendingEdit = undefined; }
      else {
        // A non-matching revision retains the expected version check on the retry.
        this.record = await this.api.save(pending.input, pending.id);
        this.signature = pending.signature; this.pendingEdit = undefined;
      }
    }
    if (!this.record || this.signature !== signature) {
      const id = this.record?.id;
      const command: SaveInput = { ...input, ...(id ? { expectedVersion: this.record!.version, correctionReason: reason || "Updated the private draft before submission" } : { clientKey: crypto.randomUUID() }) };
      try { this.record = await this.api.save(command, id); this.signature = signature; }
      catch (error) {
        if (uncertain(error)) {
          if (id) this.pendingEdit = { input: command, signature, id };
          else this.pendingCreate = { input: command, signature };
        }
        throw error;
      }
    }
    if (send) this.record = await this.api.submit(this.record.id, this.record.version);
    return this.record;
  }
}
