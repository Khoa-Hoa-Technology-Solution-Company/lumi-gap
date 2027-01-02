// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CreditRolePicker } from "@/features/projects/components/credit-role-picker";
import { AttributionAuthorFields } from "../components/attribution-author-fields";
import { AuthorLayoutDialog } from "../components/author-layout-dialog";
import { CreditStatement } from "../components/credit-statement";
import { ManuscriptAttributionDialog } from "../components/manuscript-attribution-dialog";
import { creditRoleMetadata, creditRoles } from "@trend/shared-types";
import { creditAttributionEn, creditAttributionVi } from "@/i18n/locales/credit-attribution";
import { getNotificationDestination } from "@/features/notifications/utils/notification-destination";
const mocks=vi.hoisted(()=>({changed:vi.fn(),pdf:vi.fn(),get:vi.fn(),save:vi.fn(),reopen:vi.fn(),decide:vi.fn(),publish:vi.fn(),statement:vi.fn(),download:vi.fn(),linkWork:vi.fn()}));
vi.mock('@/i18n',()=>({useI18n:()=>({language:'vi',t:(key:string)=>creditAttributionVi[key]||key})}));
vi.mock('../manuscripts.api',()=>({saveDownload:mocks.download,manuscriptsApi:{attributionDocument:mocks.pdf,attributionCheck:mocks.get,saveAttributionCheck:mocks.save,reopenAttribution:mocks.reopen,decideAttributionCheck:mocks.decide,publish:mocks.publish,creditStatement:mocks.statement,linkAttributionWork:mocks.linkWork}}));
let root:Root,host:HTMLDivElement,client:QueryClient;
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.resetAllMocks();mocks.pdf.mockRejectedValue(new Error("PDF unavailable"));host=document.createElement('div');document.body.append(host);root=createRoot(host);client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0},mutations:{retry:false}}});});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();client.clear();vi.unstubAllGlobals();});
async function settle(){await act(async()=>{await new Promise(resolve=>setTimeout(resolve,30));});}
async function render(node:ReactNode){await act(async()=>root.render(<QueryClientProvider client={client}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>));await settle();}
async function confirmLock(){
  const send = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(button => button.textContent === 'Khóa và gửi');
  expect(send).toBeDefined();
  await act(async () => send!.click()); await settle();
}
async function click(text:string){
  const button = [...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent?.includes(text));
  expect(button).toBeDefined();
  // The send button stays disabled until the asynchronous PDF check settles.
  await vi.waitFor(async () => { await settle(); expect(button!.disabled).toBe(false); });
  await act(async()=>button!.click());
  await settle();
}
const authors=[{userId:'A',order:1,creditRoles:['SOFTWARE' as const],displayName:'Student A',email:'a@example.invalid',affiliation:'QA University',corresponding:true},{userId:'B',order:2,creditRoles:['DATA_CURATION' as const],displayName:'Student B'}];
const policy={name:'Venue policy',version:'1',requireAcknowledgementPermission:true};
it("carries the owner's team draft from the live editor without carrying approvals or exposing private notes in LaTeX", async () => {
  const onApply = vi.fn(() => true);
  const source = "\\documentclass{article}\n\\title{Research}\n\\author{Student A}\n\\begin{document}\n\\maketitle\n\\end{document}";
  mocks.get.mockResolvedValue({
    snapshotId: "s", sourceVersion: 6, viewerIsProjectOwner: true, viewerCanManage: false,
    checkId: "previous", proposedAuthors: [{ ...authors[0], confirmed: true, decision: "CONFIRM" }],
    acknowledgements: [{ name: "External helper", contributionSummary: "feedback", creditRoles: [], permissionNote: "Private consent note" }],
    omittedContributors: [], publicationPolicy: policy,
    detectedContributors: [
      { userId: "A", name: "Student A", membershipStatus: "OWNER", sources: [], creditRoles: [] },
      { userId: "B", name: "Student B", membershipStatus: "FORMER", sources: ["LaTeX source revision"], creditRoles: [] },
    ],
    eligibleProjectParticipants: [
      { userId: "C", name: "Advisor C", membershipStatus: "ADVISOR", sources: [], creditRoles: ["SUPERVISION"] },
    ],
  });
  await render(<AuthorLayoutDialog project="p" manuscript="m" viewer="A" path="main.tex"
    source={source} title="Research" sequence={7} snapshot="s" canApply unavailable="" onClose={vi.fn()} onApply={onApply} />);
  const groups = document.querySelectorAll('[role="group"][aria-label]');
  await act(async () => groups[1]!.querySelectorAll("button")[0]!.click());
  await act(async () => groups[2]!.querySelectorAll("button")[1]!.click());
  await click("Xem trước thay đổi");
  await click("Áp dụng vào LaTeX");
  expect(onApply).toHaveBeenCalledWith(source, expect.stringContaining("Student B"), 7, expect.objectContaining({
    preparedBy: "A",
    draft: expect.objectContaining({
      proposedAuthors: [
        expect.not.objectContaining({ confirmed: true }),
        expect.objectContaining({ userId: "B", order: 2, creditRoles: ["WRITING_ORIGINAL_DRAFT"] }),
      ],
      acknowledgements: [
        expect.objectContaining({ permissionNote: "Private consent note" }),
        expect.objectContaining({ userId: "C", creditRoles: ["SUPERVISION"] }),
      ],
    }),
  }));
  expect(onApply).toHaveBeenCalledWith(source, expect.not.stringContaining("Private consent note"), 7, expect.anything());
  expect(mocks.save).not.toHaveBeenCalled();
});
it("does not mislabel an owner viewing an older snapshot as a team member", async () => {
  mocks.get.mockResolvedValue({
    checkId: null, version: 0, status: "UNINITIALIZED", proposedAuthors: [],
    acknowledgements: [], omittedContributors: [], detectedContributors: [], decisions: [], blockingReasons: [],
    viewerIsProjectOwner: true, viewerCanManage: false, viewerCanDecide: false, hasSucceededCompilation: true,
  });
  await render(<ManuscriptAttributionDialog inline projectId="p" manuscriptId="m" snapshotId="s"
    snapshotLabel="Review" sourceVersion={5} canWrite={false} />);
  expect(host.textContent).toContain("Phiên bản này chưa được gửi xác nhận");
  expect(host.textContent).not.toContain("Thành viên nhóm");
  expect(host.textContent).not.toContain("Chỉ trưởng nhóm");
});
it.each([true, false])("restricts reopening to the owner and waits for confirmation (owner=%s)", async owner => {
  mocks.get.mockResolvedValue({
    checkId: "check-3", version: 3, status: "PENDING_CONFIRMATION", proposedAuthors: authors,
    acknowledgements: [], omittedContributors: [], detectedContributors: [], decisions: [], blockingReasons: [],
    readyForInternalSubmission: false, viewerCanManage: owner, viewerCanReopen: owner,
    attributionLockSnapshotId: "s", sourceVersion: 5, hasSucceededCompilation: true,
    pendingAuthorIds: ["B"], viewerCanDecide: !owner, publicationPolicy: policy,
  });
  mocks.reopen.mockResolvedValue({ manuscriptId: "m", snapshotId: "s" });
  await render(<ManuscriptAttributionDialog inline projectId="p" manuscriptId="m" snapshotId="s"
    snapshotLabel="Review" sourceVersion={5} canWrite />);
  expect(document.body.textContent).toContain("Đã khóa bản thảo v5");
  const trigger = [...host.querySelectorAll("button")].find(b => b.textContent === "Mở lại chỉnh sửa");
  expect(Boolean(trigger)).toBe(owner);
  if (!owner) return;
  await click("Mở lại chỉnh sửa");
  expect(mocks.reopen).not.toHaveBeenCalled();
  const dismiss = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(b => b.textContent === "Hủy");
  await act(async () => dismiss!.click()); await settle();
  expect(mocks.reopen).not.toHaveBeenCalled();
  await click("Mở lại chỉnh sửa");
  const approve = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(b => b.textContent === "Mở lại");
  await act(async () => approve!.click()); await settle();
  expect(mocks.reopen).toHaveBeenCalledWith("p", "m", "check-3");
  expect(mocks.reopen).toHaveBeenCalledTimes(1);
});
it("locks a saved pending declaration by default and does not expose independent review sending", async () => {
  mocks.get.mockResolvedValue({
    checkId: "check-3", version: 3, status: "PENDING_CONFIRMATION", proposedAuthors: authors,
    acknowledgements: [], omittedContributors: [], detectedContributors: [], decisions: [], blockingReasons: [],
    readyForInternalSubmission: false, viewerCanManage: true, canRequestIndependentReview: true,
    pendingAuthorIds: ["B"], viewerCanDecide: false, publicationPolicy: policy,
  });
  await render(<ManuscriptAttributionDialog projectId="p" manuscriptId="m" snapshotId="s"
    snapshotLabel="Snapshot 1" sourceVersion={1} canWrite onDismissReview={vi.fn()} />);
  const send = [...document.querySelectorAll("button")].find(b => b.textContent?.includes("Gửi phản biện độc lập"));
  expect(send).toBeUndefined();
  expect(document.body.textContent).not.toContain("Tạo bản sửa đổi (#4)");
  expect(document.body.textContent).not.toContain("Seal Version for Academic Review");
  expect(mocks.decide).not.toHaveBeenCalled();
  expect(mocks.publish).not.toHaveBeenCalled();
});
it('shows exactly fourteen canonical roles with Vietnamese descriptions and official source links',async()=>{await render(<CreditRolePicker value={['SOFTWARE']} onChange={mocks.changed}/>);expect(document.querySelectorAll('input[type=checkbox]')).toHaveLength(14);expect(Object.keys(creditRoleMetadata)).toHaveLength(14);expect(document.body.textContent).toContain('Phát triển phần mềm');expect([...document.querySelectorAll('a')].every(a=>a.href.startsWith('https://credit.niso.org/contributor-roles/'))).toBe(true);});
it('changes only a selected role and never assigns other roles from an example',async()=>{await render(<CreditRolePicker value={['SOFTWARE']} onChange={mocks.changed}/>);const labels=[...document.querySelectorAll('label')];const label=labels.find(l=>l.textContent?.includes('Thực hiện nghiên cứu'));await act(async()=>label!.querySelector('input')!.click());expect(mocks.changed).toHaveBeenCalledWith(['SOFTWARE','INVESTIGATION']);expect(creditRoles).toContain('WRITING_REVIEW_EDITING');});
it('shows only declared roles as source links during read-only attribution review',async()=>{await render(<CreditRolePicker value={['SOFTWARE','INVESTIGATION']} disabled onChange={mocks.changed}/>);expect(document.querySelectorAll('input')).toHaveLength(0);expect(document.querySelectorAll('a')).toHaveLength(2);expect(document.body.textContent).toContain('Phát triển phần mềm');expect(document.body.textContent).not.toContain('Huy động kinh phí');expect(mocks.changed).not.toHaveBeenCalled();});
it('keeps author order explicit and moves authors without calculating from allocation',async()=>{await render(<AttributionAuthorFields authors={authors} onAuthors={mocks.changed} acknowledgements={[]} onAcknowledgements={()=>{}} policy={policy} onPolicy={()=>{}} disabled={false}/>);await act(async()=>document.querySelector<HTMLButtonElement>('button[aria-label="Đưa tác giả ra sau"]')!.click());expect(mocks.changed.mock.calls[0]![0].map((a:{userId:string;order:number})=>[a.userId,a.order])).toEqual([['B',1],['A',2]]);});
it('selects one corresponding author and preserves all role declarations',async()=>{await render(<AttributionAuthorFields authors={authors} onAuthors={mocks.changed} acknowledgements={[]} onAcknowledgements={()=>{}} policy={policy} onPolicy={()=>{}} disabled={false}/>);await act(async()=>document.querySelectorAll<HTMLInputElement>('input[type=radio]')[1]!.click());const changed=mocks.changed.mock.calls[0]![0];expect(changed.filter((a:{corresponding:boolean})=>a.corresponding).map((a:{userId:string})=>a.userId)).toEqual(['B']);expect(changed[0].creditRoles).toEqual(['SOFTWARE']);});
it('does not retrieve or expose a final statement before readiness',async()=>{await render(<CreditStatement projectId="p" manuscriptId="m" snapshotId="s" enabled={false}/>);expect(mocks.statement).not.toHaveBeenCalled();expect(document.querySelector<HTMLButtonElement>('button')!.disabled).toBe(true);});
it('generates the exact selected snapshot statement only on explicit request',async()=>{mocks.statement.mockResolvedValue({text:'Student A: Software.',latex:'\\section*{CRediT}',snapshotId:'s'});await render(<CreditStatement projectId="p" manuscriptId="m" snapshotId="s" enabled/>);expect(mocks.statement).not.toHaveBeenCalled();await click('Tạo tuyên bố');expect(mocks.statement).toHaveBeenCalledWith('p','m','s');expect(document.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('Student A: Software.');});
it('has complete English and Vietnamese translations',()=>{expect(Object.keys(creditAttributionEn).sort()).toEqual(Object.keys(creditAttributionVi).sort());expect(Object.values(creditAttributionVi).every(v=>v.length>0)).toBe(true);});
it('routes authors and former contributors to the scoped review page without granting workspace membership',()=>{expect(getNotificationDestination({type:'MANUSCRIPT_ATTRIBUTION_REVIEW',targetKind:'project',targetId:'project',manuscriptId:'manuscript',manuscriptSnapshotId:'snapshot'},false)).toBe('/projects/project/manuscripts/manuscript/attribution/snapshot');});
it('retains server-authenticated identity and expected version for an attribution decision',async()=>{
  const check={checkId:'check-3',version:3,snapshotChecksum:'abc',status:'PENDING_CONFIRMATION',proposedAuthors:authors,acknowledgements:[],omittedContributors:[],detectedContributors:[],decisions:[],blockingReasons:[],readyForInternalSubmission:false,viewerCanManage:false,viewerCanDecide:true,publicationPolicy:policy};
  mocks.get.mockResolvedValue(check);mocks.decide.mockResolvedValue(check);
  await render(<ManuscriptAttributionDialog projectId="p" manuscriptId="m" snapshotId="s" snapshotLabel="Snapshot 1" sourceVersion={1} canWrite={false}/>);await click('Pre-Submission Attribution Check');await settle();await click('Confirm My Attribution');expect(mocks.decide).toHaveBeenCalledWith('p','m','check-3',{decision:'CONFIRM',note:'',expectedVersion:3,expectedDecisionId:null});
});
const reviewProps = (proposedAuthors: import("@trend/shared-types").ManuscriptAttributionDraft["proposedAuthors"] = authors.slice(0, 1), doubleBlind = false) => ({
  draft: { proposedAuthors, acknowledgements: [], omittedContributors: [], publicationPolicy: { ...policy, doubleBlind } },
  revision: 3, onEdit: vi.fn(), onSent: vi.fn(),
});
it("allows a publication address different from the account but blocks a mismatch in the source", async () => {
  const onSync = vi.fn();
  const check = { checkId: null, version: 0, proposedAuthors: [], detectedContributors: [
    { userId: "A", name: "Student A", email: "account@example.edu", membershipStatus: "OWNER", sources: [] },
  ], acknowledgements: [], omittedContributors: [], decisions: [], blockingReasons: [], viewerCanManage: true,
    hasSucceededCompilation: true, latexAttribution: { available: true, authorMacroFound: true, authors: ["Student A"],
      doubleBlind: false, acknowledgementsText: "", authorEntries: [{ name: "Student A", email: "wrong@example.edu" }] } };
  mocks.get.mockResolvedValue(check);
  const view = (id: string) => <ManuscriptAttributionDialog key={id} projectId="p" manuscriptId="m" snapshotId={id} snapshotLabel="v1"
    sourceVersion={1} canWrite inline editorReview={{ ...reviewProps(), onSync }} />;
  const send = () => [...host.querySelectorAll("button")].find(b => b.textContent?.includes("Khóa và gửi xác nhận"))!;
  await render(view("s"));
  await settle();
  expect(host.textContent).toContain("Email công bố khác email tài khoản");
  expect(host.textContent).toContain("wrong@example.edu");
  expect(send().disabled).toBe(true);
  await click("Đồng bộ thông tin từ bản khai");
  expect(onSync).toHaveBeenCalledOnce();
  expect(mocks.save).not.toHaveBeenCalled();
  mocks.get.mockResolvedValue({ ...check, latexAttribution: { ...check.latexAttribution, authorEntries: [{ name: "Student A" }] } });
  await render(view("fixed"));
  await vi.waitFor(async () => { await settle(); expect(send().disabled).toBe(false); });
});
it("only offers a link to the editor for an unsent round and does not expose inherited data", async () => {
  mocks.get.mockResolvedValue({ checkId: null, version: 0, proposedAuthors: [], detectedContributors: [],
    acknowledgements: [], omittedContributors: [], decisions: [], blockingReasons: [], viewerCanManage: true,
    inheritedDraft: { proposedAuthors: authors }, hasSucceededCompilation: true });
  await render(<ManuscriptAttributionDialog projectId="p" manuscriptId="m" snapshotId="s" snapshotLabel="v1" sourceVersion={1} canWrite inline />);
  expect(host.querySelector("a")?.getAttribute("href")).toBe("/projects/p/manuscripts/m?authors=1");
  expect(host.textContent).not.toContain("Student A");
  expect(host.querySelector("input, textarea")).toBeNull();
  expect(mocks.save).not.toHaveBeenCalled();
});
it('reviews a material change from the editor, requires a reason and preserves clean author DTO',async()=>{
  const check={checkId:'check-3',version:3,snapshotChecksum:'abc',status:'PENDING_CONFIRMATION',proposedAuthors:authors.map(author=>({...author,rationale:'',name:'Read-only name',confirmed:false,decision:null})),acknowledgements:[],omittedContributors:[],detectedContributors:[{userId:'B',name:'Student B',sources:[],membershipStatus:'ACTIVE',allocationPercentage:null}],decisions:[],blockingReasons:[],readyForInternalSubmission:false,viewerCanManage:true,viewerCanDecide:true,hasSucceededCompilation:true,publicationPolicy:policy};
  mocks.get.mockResolvedValue(check);mocks.save.mockImplementation(async(_project,_manuscript,_snapshot,input)=>({...check,...input,checkId:'check-4',version:4}));
  const review = reviewProps();
  const draft = { ...review.draft, acknowledgements: [{ userId: "B", name: "Student B", contributionSummary: "Prepared and documented the study dataset", creditRoles: [] }] };
  await render(<ManuscriptAttributionDialog projectId="p" manuscriptId="m" snapshotId="s" snapshotLabel="Snapshot 1" sourceVersion={1} canWrite defaultOpen editorReview={{ ...review, draft }} />);
  expect(document.querySelector('#attribution-amendment-reason')).toBeNull();
  // Clicking Save opens the confirmation modal requiring the amendment reason
  await click('Lưu & gửi bản sửa đổi #4');
  const reasonBox=document.querySelector<HTMLTextAreaElement>('#attribution-amendment-reason')!;
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(reasonBox,'Move Student B to acknowledgements per agreement');reasonBox.dispatchEvent(new Event('input',{bubbles:true}));});
  await click('Xác nhận & gửi bản sửa đổi #4');
  const input=mocks.save.mock.calls[0]![3];expect(input.expectedVersion).toBe(3);expect(input.amendmentReason).toBe('Move Student B to acknowledgements per agreement');expect(input.acknowledgements[0].userId).toBe('B');expect(input.proposedAuthors.map((a:{userId:string})=>a.userId)).toEqual(['A']);expect(input.proposedAuthors[0]).not.toHaveProperty('confirmed');expect(input.proposedAuthors[0]).not.toHaveProperty('name');
  expect(review.onSent).toHaveBeenCalledOnce();
});
it('shows each blocking concern with its actual reason, next screen and translated evidence source',async()=>{
  mocks.get.mockResolvedValue({checkId:'check-3',version:3,snapshotChecksum:'abc',status:'DISPUTED',proposedAuthors:authors,acknowledgements:[],omittedContributors:[],detectedContributors:[{userId:'A',name:'Student A',sources:['Manuscript workspace creator'],membershipStatus:'ACTIVE',allocationPercentage:null}],decisions:[],blockingReasons:['2 unresolved contribution or attribution dispute/clarification item(s) must be resolved before submission.'],unresolvedDisputes:[{source:'WORK_CORRECTION',userId:'A',summary:'Dataset attribution is incomplete'},{source:'WORK_CORRECTION',userId:'A',summary:'Experiment evidence needs correction'}],readyForInternalSubmission:false,viewerCanManage:false,viewerCanDecide:true,publicationPolicy:policy});
  await render(<ManuscriptAttributionDialog projectId="p" manuscriptId="m" snapshotId="s" snapshotLabel="Saved version" sourceVersion={1} canWrite={false} defaultOpen/>);
  expect(document.body.textContent).toContain('Dataset attribution is incomplete');
  expect(document.body.textContent).toContain('Experiment evidence needs correction');
  expect(document.body.textContent).toContain('Mở Kết quả đóng góp');
  expect(document.body.textContent).toContain('Người tạo bản thảo');
  expect(document.body.textContent).not.toContain('Manuscript workspace creator');
});
it('allows the project owner to add a non-LaTeX project member from eligibleProjectParticipants as a co-author',async()=>{
  const check={
    checkId:null,version:0,snapshotChecksum:'abc',status:'UNINITIALIZED',
    proposedAuthors:[{userId:'A',order:1,creditRoles:['WRITING_ORIGINAL_DRAFT' as const],displayName:'Student A',email:'a@example.invalid',affiliation:'QA University',corresponding:true,rationale:''}],
    acknowledgements:[],omittedContributors:[],
    detectedContributors:[{userId:'A',name:'Student A',sources:['LaTeX source revision'],membershipStatus:'OWNER',allocationPercentage:null,creditRoles:['WRITING_ORIGINAL_DRAFT' as const],retainedWords:120,attributionState:'AUTHOR'}],
    eligibleProjectParticipants:[{userId:'C',name:'Student C',email:'c@example.invalid',affiliation:'QA University',sources:['Project-wide research contribution'],membershipStatus:'ACTIVE',allocationPercentage:null,creditRoles:['SOFTWARE' as const,'FORMAL_ANALYSIS' as const],retainedWords:0,attributionState:'UNREVIEWED'}],
    decisions:[],blockingReasons:[],readyForInternalSubmission:false,viewerCanManage:true,viewerCanDecide:false,hasSucceededCompilation:true,publicationPolicy:policy,
  };
  mocks.get.mockResolvedValue(check);
  mocks.save.mockImplementation(async(_p,_m,_s,input)=>({...check,...input,checkId:'check-1',version:1,status:'PENDING_CONFIRMATION'}));
  const apply = vi.fn(() => true);
  await render(<AuthorLayoutDialog project="p" manuscript="m" viewer="A" path="main.tex" title="Paper"
    source={"\\documentclass{article}\\begin{document}\\end{document}"} sequence={1} snapshot="s" canApply unavailable="" onClose={vi.fn()} onApply={apply} />);
  expect(document.body.textContent).toContain('Thành viên & cố vấn khác trong dự án (1)');
  expect(document.body.textContent).toContain('Student C');
  const groups = document.querySelectorAll('[role="group"][aria-label]');
  await act(async()=>groups[1]!.querySelector("button")!.click());
  await click("Lưu bản khai nháp");
  expect(mocks.save).not.toHaveBeenCalled();
  const savedInput = (apply.mock.calls as unknown[][])[0]![3] as { draft: typeof check };
  const savedDraft = savedInput.draft;
  expect(savedDraft.proposedAuthors.map((a:{userId:string})=>a.userId)).toEqual(['A','C']);
  expect(savedDraft.proposedAuthors[1]!.creditRoles).toEqual(['SOFTWARE','FORMAL_ANALYSIS']);
});
it("reviews linked research work in the author layout before choosing authors", async () => {
  const participant = { userId: "C", name: "Data analyst", creditRoles: ["FORMAL_ANALYSIS"], membershipStatus: "ACTIVE",
    sources: ["Project contribution (accepted)"], retainedWords: 0, allocationPercentage: null, attributionState: "UNREVIEWED" };
  const work = { id: "work-analysis", version: 2, title: "Phân tích dữ liệu thí nghiệm", workDate: "2026-12-01",
    reviewStatus: "CONFIRMED", linked: false, participants: [participant] };
  const check = {
    projectId: "resolved-project-id", manuscriptId: "m", snapshotId: "s", viewerId: "A", viewerCanManage: true, sourceVersion: 1,
    checkId: null, proposedAuthors: [], acknowledgements: [], omittedContributors: [], publicationPolicy: policy,
    detectedContributors: [], eligibleProjectParticipants: [participant], workContributionRecords: [work],
  };
  mocks.get.mockResolvedValue(check);
  mocks.linkWork.mockImplementation(async () => {
    const updated = {
      ...check, detectedContributors: [participant], eligibleProjectParticipants: [],
      workContributionRecords: [{ ...work, linked: true }],
    };
    mocks.get.mockResolvedValue(updated);
    return updated;
  });
  await render(<AuthorLayoutDialog project="p" manuscript="m" viewer="A" path="main.tex" title="Paper"
    source={"\\documentclass{article}\\begin{document}\\end{document}"} sequence={1} snapshot="s" canApply unavailable="" onClose={vi.fn()} onApply={vi.fn()} />);
  const records = [...document.querySelectorAll("details")].find(node => node.textContent?.includes("Hồ sơ đóng góp nghiên cứu"));
  expect(records).toBeDefined();
  await act(async () => { records!.open = true; });
  expect(records!.textContent).toContain("Phân tích dữ liệu thí nghiệm");
  await click("Liên kết với bản thảo");
  expect(mocks.linkWork).toHaveBeenCalledWith("p", "m", "s", "work-analysis", 2);
  expect(records!.textContent).toContain("Đã liên kết");
  expect(document.querySelector('[role="group"][aria-label="Data analyst"] button')?.getAttribute("aria-pressed")).toBe("false");
  expect(mocks.save).not.toHaveBeenCalled();
});
it("previews and downloads the declared authors separately without changing the review mode", async () => {
  mocks.get.mockResolvedValue({
    checkId: null, version: 0, status: "UNINITIALIZED", manuscriptTitle: "Study & Methods",
    proposedAuthors: [...authors, { ...authors[1], userId: "C", displayName: "Student C", email: "c@example.invalid", order: 3 }],
    acknowledgements: [], omittedContributors: [], detectedContributors: [], decisions: [], blockingReasons: [],
    viewerCanManage: true, viewerCanDecide: false, hasSucceededCompilation: true, publicationPolicy: policy,
  });
  const review = reviewProps([...authors, { ...authors[1]!, userId: "C", displayName: "Student C", email: "c@example.invalid", order: 3 }], true);
  await render(<ManuscriptAttributionDialog inline projectId="p" manuscriptId="m" snapshotId="s" snapshotLabel="v8" sourceVersion={8} canWrite editorReview={review} />);
  expect(host.textContent).toContain("Phản biện ẩn danh");
  const details = [...host.querySelectorAll("details")].find(node => node.querySelector("summary")?.textContent?.includes("Trang tiêu đề riêng"))!;
  await act(async () => details.querySelector("summary")!.click());
  expect(details.textContent).toContain("Không gửi kèm");
  const preview = () => details.querySelector("pre")!.textContent!;
  expect(preview()).toContain("Study \\& Methods");
  expect(preview().indexOf("Student A")).toBeLessThan(preview().indexOf("Student C"));
  expect(preview()).toContain("a@example.invalid");
  expect(preview()).not.toContain("c@example.invalid");
  const select = details.querySelector("select")!;
  for (const value of ["all", "none"]) {
    await act(async () => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(preview().includes("c@example.invalid")).toBe(value === "all");
  }
  expect(preview()).not.toContain("@example.invalid");
  await click("Tải trang tiêu đề (.tex)");
  expect(mocks.download).toHaveBeenCalledWith(expect.any(Blob), "title-page.tex");
  expect(review.draft.publicationPolicy.doubleBlind).toBe(true);
  expect(mocks.save).not.toHaveBeenCalled();
});
it('requires the author block in identified mode and keeps internal credits in anonymous mode',async()=>{
  mocks.get.mockResolvedValue({
    checkId:null,version:0,snapshotChecksum:'abc',status:'UNINITIALIZED',
    proposedAuthors:[],acknowledgements:[],omittedContributors:[],
    detectedContributors:[{userId:'A',name:'Student A',email:'a@example.invalid',affiliation:'QA University',sources:['LaTeX source revision'],membershipStatus:'OWNER',allocationPercentage:null,creditRoles:['WRITING_ORIGINAL_DRAFT' as const],retainedWords:100,attributionState:'UNREVIEWED'}],
    latexAttribution:{available:true,authorMacroFound:true,authors:[],doubleBlind:false,acknowledgementsText:''},
    decisions:[],blockingReasons:[],readyForInternalSubmission:false,viewerCanManage:true,viewerCanDecide:false,hasSucceededCompilation:true,publicationPolicy:policy,
  });
  const view = (anonymous: boolean) => <ManuscriptAttributionDialog key={String(anonymous)} projectId="p" manuscriptId="m" snapshotId="s" snapshotLabel="v8" sourceVersion={8} canWrite defaultOpen editorReview={reviewProps(authors.slice(0,1), anonymous)}/>;
  await render(view(false));
  const saveButton=[...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent?.includes('Khóa và gửi xác nhận'))!;
  expect(saveButton.disabled).toBe(true);
  expect(document.body.textContent).toContain('Trước khi gửi');
  expect(document.body.textContent).toContain('Chưa có trong \\author{...}: Student A');
  expect(document.body.textContent).toContain('Danh sách hoặc thứ tự tác giả trong LaTeX chưa khớp với bản khai');
  expect(document.body.textContent).not.toContain('đã ghi đúng tác giả');
  expect(document.body.textContent).toContain('Hoàn thiện bản khai');
  await render(view(true));
  await click('Khóa và gửi xác nhận');
  await confirmLock();
  expect(mocks.save.mock.calls[0]?.[3]).toMatchObject({publicationPolicy:{doubleBlind:true},proposedAuthors:[{userId:"A"}]});
});
it('shows avatars and disambiguates two contributors with the exact same display name in rows and checklist',async()=>{
  mocks.get.mockResolvedValue({
    viewerId:'u1',checkId:null,version:0,snapshotChecksum:'abc',status:'UNINITIALIZED',
    proposedAuthors:[],acknowledgements:[],omittedContributors:[],
    detectedContributors:[
      {userId:'u1',name:'Nguyễn Văn A',email:'a1@fpt.edu.vn',affiliation:'FPT HCM',avatarUrl:'https://cdn.example.invalid/u1.png',sources:['LaTeX source revision'],membershipStatus:'OWNER',allocationPercentage:null,creditRoles:[],retainedWords:120,attributionState:'UNREVIEWED'},
      {userId:'u2',name:'Nguyễn Văn A',email:'a2@fpt.edu.vn',affiliation:'FPT HN',sources:['Project contribution (accepted)'],membershipStatus:'ACTIVE',allocationPercentage:null,creditRoles:[],retainedWords:0,attributionState:'UNREVIEWED'},
    ],
    decisions:[],blockingReasons:[],readyForInternalSubmission:false,viewerCanManage:true,viewerCanDecide:false,hasSucceededCompilation:true,publicationPolicy:policy,
  });
  await render(<ManuscriptAttributionDialog projectId="p" manuscriptId="m" snapshotId="s" snapshotLabel="v1" sourceVersion={1} canWrite defaultOpen editorReview={reviewProps([])}/>);
  expect(document.querySelector('img[src="https://cdn.example.invalid/u1.png"]')).not.toBeNull();
  expect(document.body.textContent).toContain('a1@fpt.edu.vn');
  expect(document.body.textContent).toContain('a2@fpt.edu.vn');
  expect(document.body.textContent).toContain('Nguyễn Văn A (a1@fpt.edu.vn)');
  expect(document.body.textContent).toContain('Nguyễn Văn A (a2@fpt.edu.vn)');
});
it("highlights an omitted viewer by account and explains what confirming means", async () => {
  const check = {
    viewerId: "B", checkId: "c", version: 1, sourceVersion: 273, snapshotChecksum: "abc", status: "PENDING_CONFIRMATION",
    proposedAuthors: authors.slice(0, 1), acknowledgements: [], omittedContributors: [{ userId: "B", justification: "Chỉ hỗ trợ kỹ thuật" }],
    detectedContributors: [{ userId: "B", name: "Student A", membershipStatus: "ACTIVE", sources: [], creditRoles: [] }],
    decisions: [], blockingReasons: [], pendingOmissionIds: ["B"], viewerCanManage: false, viewerCanDecide: true,
    hasSucceededCompilation: true, publicationPolicy: policy, attributionLockSnapshotId: "s",
  };
  mocks.get.mockResolvedValue(check);
  const review = <ManuscriptAttributionDialog inline projectId="p" manuscriptId="m" snapshotId="s" snapshotLabel="v273" sourceVersion={273} canWrite={false}/>;
  await render(review);
  const notice = () => host.querySelector('aside[aria-label="Tư cách tác giả của bạn"]');
  expect(notice()?.textContent).toContain("Bạn không có tên trong danh sách tác giả của phiên bản này.");
  expect(notice()?.textContent).toContain("Chỉ hỗ trợ kỹ thuật");
  const group = [...host.querySelectorAll("h4")].find(h => h.textContent === "Không ghi tên tác giả (1)")!.closest("section")!;
  expect(group.textContent).toContain("Bạn");
  const section = host.querySelector<HTMLElement>("#attribution-decision-section")!;
  section.scrollIntoView = vi.fn();
  await click("Xem và phản hồi");
  expect(document.activeElement).toBe(section);
  expect(mocks.decide).not.toHaveBeenCalled();
  expect(section.textContent).toContain("Tôi đồng ý không đứng tên tác giả");
  expect(section.textContent).toContain("Không đồng ý / Yêu cầu chỉnh sửa");
  mocks.decide.mockResolvedValue({ ...check, decisions: [{ id: "d", userId: "B", userName: "Student A",
    decision: "CONFIRM", note: "", createdAt: "2026-12-27T10:00:00Z" }] });
  await click("Tôi đồng ý không đứng tên tác giả");
  expect(notice()?.textContent).toContain("Bạn đã đồng ý không ghi tên mình là tác giả.");
  expect(notice()?.querySelector("button")).toBeNull();
  mocks.get.mockResolvedValue({ ...check, viewerId: "A" });
  await act(async () => { await client.invalidateQueries({ queryKey: ["manuscript-attribution-check"] }); });
  await settle();
  expect(notice()).toBeNull();
  expect(group.textContent).not.toContain("Bạn");
});
it('shows recorded clarification status instead of an active duplicate clarification form after CLARIFY is sent',async()=>{
  mocks.get.mockResolvedValue({
    viewerId:'B',checkId:'check-2',version:2,snapshotChecksum:'abc',status:'PENDING_CONFIRMATION',
    proposedAuthors:authors,acknowledgements:[],omittedContributors:[],detectedContributors:[],
    decisions:[{id:'dec-1',userId:'B',userName:'Student B',participantKind:'AUTHOR',decision:'CLARIFY',note:'Thiếu vai trò phần mềm của tôi',createdAt:'2026-12-25T10:00:00Z'}],
    blockingReasons:[],readyForInternalSubmission:false,viewerCanManage:false,viewerCanDecide:true,hasSucceededCompilation:true,publicationPolicy:policy,
  });
  await render(<ManuscriptAttributionDialog inline projectId="p" manuscriptId="m" snapshotId="s" snapshotLabel="v2" sourceVersion={2} canWrite={false}/>);
  expect(document.body.textContent).toContain('Đã gửi yêu cầu làm rõ');
  expect(document.body.textContent).toContain('Thiếu vai trò phần mềm của tôi');
  expect([...document.querySelectorAll('button')].some(b=>b.textContent?.includes('Request Clarification'))).toBe(false);
  expect(document.body.textContent).not.toContain('Đi tới phần xác nhận');
});
it('shows a dedicated Research Advisor role banner when a mentor reviews scoped manuscript attribution',async()=>{
  mocks.get.mockResolvedValue({
    viewerId:'mentor-1',checkId:'check-2',version:2,snapshotChecksum:'abc',status:'PENDING_CONFIRMATION',
    proposedAuthors:authors,acknowledgements:[{userId:'mentor-1',name:'Dr. Advisor',contributionSummary:'Guided experimental design',creditRoles:['SUPERVISION']}],
    omittedContributors:[],
    detectedContributors:[{userId:'mentor-1',name:'Dr. Advisor',email:'advisor@fpt.edu.vn',sources:['Accepted advisor review'],membershipStatus:'ADVISOR',allocationPercentage:null,creditRoles:['SUPERVISION'],retainedWords:0,attributionState:'ACKNOWLEDGED'}],
    decisions:[],blockingReasons:[],readyForInternalSubmission:false,viewerCanManage:false,viewerCanDecide:true,hasSucceededCompilation:true,publicationPolicy:policy,
  });
  await render(<ManuscriptAttributionDialog inline projectId="p" manuscriptId="m" snapshotId="s" snapshotLabel="v2" sourceVersion={2} canWrite={false}/>);
  expect(document.body.textContent).toContain('Cố vấn nghiên cứu');
  expect(document.body.textContent).toContain('Vai trò cố vấn không tự động suy ra quyền tác giả');
});

it("shows overdue follow-up without offering to confirm on someone's behalf", async () => {
  mocks.get.mockResolvedValue({
    checkId: "check", version: 1, viewerId: "A", viewerCanManage: true, viewerCanDecide: true,
    snapshotChecksum: "abc", status: "PENDING_CONFIRMATION", readyForInternalSubmission: false,
    proposedAuthors: authors.map(a => ({ ...a, name: a.displayName, confirmed: a.userId === "A", reminderCount: 2 })),
    pendingAuthorIds: ["B"], responseDueAt: "2020-01-01T00:00:00Z", decisions: [],
    acknowledgements: [], omittedContributors: [], detectedContributors: [], blockingReasons: [], publicationPolicy: policy,
  });
  await render(<ManuscriptAttributionDialog projectId="p" manuscriptId="m" snapshotId="s" snapshotLabel="v1" sourceVersion={1} canWrite />);
  await click("Pre-Submission Attribution Check");
  await settle();
  expect(document.body.textContent).toContain("Đã quá hạn phản hồi");
  expect(document.body.textContent).toContain("Im lặng không được tính là đồng ý");
  expect(document.body.textContent).toContain("Gửi nhắc lại");
  expect(document.body.textContent).not.toContain("Tiếp tục nếu không phản hồi");
});

it("blocks saving an authorship declaration when the snapshot has no compiled PDF (LaTeX error)", async () => {
  mocks.get.mockResolvedValue({
    checkId: null, version: 0, snapshotChecksum: "abc", status: "UNINITIALIZED",
    proposedAuthors: [{ userId: "A", order: 1, creditRoles: ["WRITING_ORIGINAL_DRAFT" as const], displayName: "Student A", email: "a@example.invalid", affiliation: "QA University", corresponding: true, rationale: "" }],
    acknowledgements: [], omittedContributors: [],
    detectedContributors: [{ userId: "A", name: "Student A", email: "a@example.invalid", affiliation: "QA University", sources: ["LaTeX source revision"], membershipStatus: "OWNER", allocationPercentage: null, creditRoles: ["WRITING_ORIGINAL_DRAFT" as const], retainedWords: 120, attributionState: "AUTHOR" }],
    decisions: [], blockingReasons: [], readyForInternalSubmission: false,
    viewerCanManage: true, viewerCanDecide: false, hasSucceededCompilation: false, publicationPolicy: policy,
  });
  await render(<ManuscriptAttributionDialog inline projectId="p" manuscriptId="m" snapshotId="s" snapshotLabel="v4" sourceVersion={4} canWrite editorReview={reviewProps()} />);
  const saveButton = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Khóa và gửi xác nhận"))!;
  expect(saveButton.disabled).toBe(true);
  expect(document.body.textContent).toContain("chưa biên dịch ra tệp PDF");
  expect(document.body.textContent).toContain("Quay lại bản thảo");
  expect(mocks.save).not.toHaveBeenCalled();
});

it("strips view-only fields (avatarUrl, email) from acknowledgements and empty optional fields before saving", async () => {
  const check = {
    checkId: null, version: 0, snapshotChecksum: "abc", status: "UNINITIALIZED",
    proposedAuthors: [],
    acknowledgements: [],
    omittedContributors: [],
    inheritedDraft: {
      sourceVersion: 2,
      proposedAuthors: [{
        userId: "A", order: 1, creditRoles: ["WRITING_ORIGINAL_DRAFT" as const],
        displayName: "Student A", name: "Student A", email: "a@example.invalid",
        affiliation: "QA University", orcid: "", corresponding: true, rationale: "",
      }],
      acknowledgements: [{
        userId: "B", name: "Student B", email: "b@example.invalid", avatarUrl: "https://cdn.example.invalid/b.png",
        affiliation: "QA University", contributionSummary: "Provided helpful feedback", creditRoles: [],
      }],
      omittedContributors: [],
      publicationPolicy: { ...policy, guidanceUrl: "" },
    },
    detectedContributors: [
      { userId: "A", name: "Student A", email: "a@example.invalid", affiliation: "QA University", sources: ["LaTeX source revision"], membershipStatus: "OWNER", allocationPercentage: null, creditRoles: ["WRITING_ORIGINAL_DRAFT" as const], retainedWords: 120, attributionState: "AUTHOR" },
      { userId: "B", name: "Student B", email: "b@example.invalid", affiliation: "QA University", sources: ["Project contribution (accepted)"], membershipStatus: "ACTIVE", allocationPercentage: null, creditRoles: [], retainedWords: 0, attributionState: "ACKNOWLEDGED" },
    ],
    decisions: [], blockingReasons: [], readyForInternalSubmission: false,
    viewerCanManage: true, viewerCanDecide: false, hasSucceededCompilation: true, publicationPolicy: policy,
  };
  mocks.get.mockResolvedValue(check);
  mocks.save.mockResolvedValue({ ...check, checkId: "check-1", version: 1, status: "PENDING_CONFIRMATION" });

  const onSent = vi.fn();
  await render(<ManuscriptAttributionDialog inline projectId="p" manuscriptId="m" snapshotId="s" snapshotLabel="v3" sourceVersion={3} canWrite
    editorReview={{ draft: check.inheritedDraft, revision: 7, onEdit: vi.fn(), onSent }} />);
  expect(document.body.textContent).toContain("Chỉnh sửa bản khai");
  expect(document.body.textContent).not.toContain("Khai báo tác giả");
  await click("Khóa và gửi xác nhận");
  await confirmLock();

  expect(onSent).toHaveBeenCalledOnce();
  const payload = mocks.save.mock.calls[0]![3];
  expect(payload.expectedDraftRevision).toBe(7);
  expect(payload.acknowledgements[0]).not.toHaveProperty("avatarUrl");
  expect(payload.acknowledgements[0]).not.toHaveProperty("email");
  expect(payload.proposedAuthors[0]).not.toHaveProperty("orcid");
  expect(payload.publicationPolicy).not.toHaveProperty("guidanceUrl");
});
