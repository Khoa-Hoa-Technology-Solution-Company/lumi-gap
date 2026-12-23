// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ResearchContributionResult } from "@trend/shared-types";
import { ResearchContributionsPanel } from "../components/research-contributions-panel";
import { ContributionIntegrityIssues } from "../components/contribution-integrity-issues";
import { ProjectContributionsWorkspace } from "../components/project-contributions-workspace";
import { researchContributionEn, researchContributionVi } from "@/i18n/locales/research-contribution";

const mocks=vi.hoisted(()=>({research:vi.fn(),researchPeople:vi.fn(),statement:vi.fn(),artifact:vi.fn(),activity:vi.fn(),summary:vi.fn(),overview:vi.fn(),work:vi.fn(),cases:vi.fn()}));
vi.mock("../api/contributions.api",()=>({contributionsApi:mocks}));
vi.mock("../api/projects.api",()=>({projectsApi:{integrityCases:mocks.cases}}));
vi.mock("@/stores/auth-store",()=>({useAuthStore:(select:(state:unknown)=>unknown)=>select({user:{id:"me"}})}));
vi.mock("@/i18n",()=>({useI18n:()=>({language:"en",t:(key:string,params:Record<string,string|number>={})=>{
  let text=researchContributionEn[key as keyof typeof researchContributionEn]??key;for(const[k,v]of Object.entries(params))text=text.replaceAll(`{{${k}}}`,String(v));return text;
}})}));
let root:Root,host:HTMLDivElement,client:QueryClient,data:ResearchContributionResult;
beforeEach(()=>{
  vi.clearAllMocks();vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  mocks.researchPeople.mockResolvedValue([]);
  mocks.summary.mockResolvedValue({totalRecords:0,independentlyAcknowledged:0,pendingForViewer:0}); mocks.overview.mockResolvedValue({people:[],distinctArtifactCount:0});
  data={items:[{id:"REVIEW:r1",projectId:"p",actor:{id:"mentor",name:"Actual mentor"},participantKind:"MENTOR",type:"MENTOR_REVIEW_SUBMITTED",category:"MANUSCRIPT",description:"Explain your methodology with a comparison group.",createdAt:"2026-11-17T09:00:00Z",provenance:"SYSTEM_RECORDED",sourceType:"HUMAN_REVIEW",sourceId:"r1",manuscriptKeys:["SUBMISSION:s1"],manuscriptVersionId:"v1",artifactVersion:1,link:null,suggestedRoles:["WRITING_REVIEW_EDITING"],declaredRoles:[],status:"RECORDED",evidence:""}],
    profiles:[{id:"mentor",name:"Actual mentor",participantKind:"MENTOR",recordCount:1,suggestedRoles:["WRITING_REVIEW_EDITING"]},{id:"me",name:"Actual student",participantKind:"MEMBER",recordCount:0,suggestedRoles:[]}],manuscripts:[{key:"SUBMISSION:s1",title:"Actual manuscript",kind:"SUBMISSION"}],currentActorId:"me",mentorScoped:false,total:1,page:1,pageSize:20,hasNext:false};
  mocks.research.mockImplementation(async()=>structuredClone(data));mocks.statement.mockResolvedValue({ready:false,statement:null,pendingCount:1,contributors:[],determinesAuthorship:false,scopeKey:"SUBMISSION:s1"});mocks.activity.mockResolvedValue({items:[],total:0,hasNext:false,days:[],members:[],timeZone:"UTC"});
  host=document.createElement("div");document.body.append(host);root=createRoot(host);client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
});
afterEach(async()=>{await act(async()=>root.unmount());client.clear();host.remove();vi.unstubAllGlobals();});
async function mount(element:React.ReactNode,url="/projects/p"){await act(async()=>root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[url]} future={{v7_startTransition:true,v7_relativeSplatPath:true}}>{element}</MemoryRouter></QueryClientProvider>));await act(async()=>{await new Promise(resolve=>setTimeout(resolve,25));});}
async function settle(){for(let i=0;i<3;i++)await act(async()=>{await new Promise(resolve=>setTimeout(resolve,25));});}
it("uses the core contribution and credit sections while keeping integrity deep links working",async()=>{
  await mount(<ProjectContributionsWorkspace projectId="p" currentUserId="me" isOwner readOnly={false}/>);
  const tabs=host.querySelector(".contribution-tabs")!;expect(tabs.querySelectorAll("button")).toHaveLength(2);expect(tabs.querySelector('[aria-current="page"]')?.textContent).toBe("Contributions");expect(tabs.textContent).not.toContain("allocation");
  expect(tabs.textContent).toContain("Credit recognition");expect(tabs.textContent).not.toContain("Research integrity");expect(tabs.textContent).not.toContain("Contribution recognition");expect(host.textContent).not.toContain("100%");
});
it("explains where Credit recognition flows and links directly to the public project page and manuscript authorship", async () => {
  await mount(<ProjectContributionsWorkspace projectId="p" currentUserId="me" isOwner readOnly={false} isPublic/>, "/projects/p?tab=contributions&contributionTab=credit");
  expect(host.textContent).toContain("Independently confirmed CRediT roles appear on the public project page");
  const links = [...host.querySelectorAll<HTMLAnchorElement>("a")];
  expect(links.some(a => a.getAttribute("href") === "/projects/p?preview=public" && a.textContent?.includes("Public project page"))).toBe(true);
  expect(links.some(a => a.getAttribute("href") === "/projects/p?tab=manuscripts" && a.textContent?.includes("Manuscript authorship"))).toBe(true);
});
it("links to public project privacy settings when the project is private", async () => {
  await mount(<ProjectContributionsWorkspace projectId="p" currentUserId="me" isOwner readOnly={false} isPublic={false}/>, "/projects/p?tab=contributions&contributionTab=credit");
  expect([...host.querySelectorAll<HTMLAnchorElement>("a")].some(a => a.getAttribute("href") === "/projects/p?tab=members&team=settings&section=privacy")).toBe(true);
});
it("shows former contributors before the work feed loads and keeps the contributor filter when switching people", async () => {
  const finish = { initial: (_result: ResearchContributionResult) => {}, next: (_result: ResearchContributionResult) => {} };
  mocks.research.mockImplementationOnce(() => new Promise<ResearchContributionResult>(resolve => { finish.initial = resolve; }));
  mocks.researchPeople.mockResolvedValue([
    { id: "left", name: "Former researcher", formerMember: true },
    { id: "removed", name: "Removed researcher", formerMember: true },
  ]);

  await mount(<ProjectContributionsWorkspace projectId="p" currentUserId="me" isOwner readOnly={false}/>,
    "/projects/p?tab=contributions&memberId=left");
  expect(host.querySelector(".contribution-active-chips")?.textContent).toContain("Former researcher (former member)");
  const filterBtn = [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Filters"))!;
  await act(async () => filterBtn.click());
  const select = host.querySelector<HTMLSelectElement>(".contribution-filter-popover label:nth-of-type(2) select")!;
  expect(select.value).toBe("left");
  expect(select.textContent).toContain("Removed researcher (former member)");
  expect(host.querySelector(".coord-loading")).not.toBeNull();
  expect(mocks.research).toHaveBeenLastCalledWith("p", expect.objectContaining({ view: "WORK", includeProfiles: "false", memberId: "left" }));

  await act(async () => finish.initial(data));
  await settle();
  expect(host.textContent).toContain("Actual mentor");

  mocks.research.mockImplementationOnce(() => new Promise<ResearchContributionResult>(resolve => { finish.next = resolve; }));
  await act(async () => {
    select.value = "removed";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(mocks.research).toHaveBeenLastCalledWith("p", expect.objectContaining({ memberId: "removed", page: 1 }));
  expect(select.value).toBe("removed");
  expect(host.textContent).not.toContain("Actual mentor");
  expect(mocks.researchPeople).toHaveBeenCalledTimes(1);

  await act(async () => finish.next({ ...data, items: [], total: 0 }));
  await settle();
  expect(host.textContent).toContain("No work matches the filters.");
  expect(select.value).toBe("removed");
});

it("separates mentors and members, identifies source provenance, and labels suggestions as unconfirmed",async()=>{
  await mount(<ResearchContributionsPanel projectId="p"/>);
  expect(host.querySelector(".research-contribution-profiles")?.textContent).toContain("Mentors / Supervisors");expect(host.querySelector(".research-contribution-profiles")?.textContent).toContain("Research members");expect(host.textContent).toContain("System recorded");expect(host.textContent).toContain("Suggested CRediT roles, not confirmed");expect(host.textContent).not.toContain("%");expect(host.textContent).not.toContain("First author");
});
it("filters by the real contributor rather than assignee and resets pagination",async()=>{
  await mount(<ResearchContributionsPanel projectId="p"/>);
  await act(async()=>[...host.querySelectorAll<HTMLButtonElement>(".research-contribution-profiles button")].find(b=>b.textContent?.includes("Actual mentor"))!.click());await settle();expect(mocks.research).toHaveBeenLastCalledWith("p",expect.objectContaining({memberId:"mentor",page:1}));
});
it("requires a manuscript selection and sends the selected scope to the backend",async()=>{
  await mount(<ResearchContributionsPanel projectId="p" manuscript/>);
  expect(host.textContent).not.toContain("Explain your methodology");expect(mocks.statement).not.toHaveBeenCalled();
  expect(host.querySelectorAll("select")).toHaveLength(1);
  const select=host.querySelector<HTMLSelectElement>("select")!;await act(async()=>{select.value="SUBMISSION:s1";select.dispatchEvent(new Event("change",{bubbles:true}));});await settle();
  expect(mocks.research).toHaveBeenLastCalledWith("p",expect.objectContaining({scopeKey:"SUBMISSION:s1",page:1}));expect(host.textContent).toContain("Actual mentor");expect(host.textContent).toContain("A statement is available once");expect(host.textContent).not.toContain("Download contribution statement");
  expect(host.querySelectorAll("select").length).toBeGreaterThan(1);
});
it("offers a statement only after backend-confirmed agreement without declaring authorship",async()=>{
  mocks.statement.mockResolvedValue({ready:true,statement:"Actual student: Methodology.",pendingCount:0,contributors:[],determinesAuthorship:false,scopeKey:"SUBMISSION:s1"});
  await mount(<ResearchContributionsPanel projectId="p" manuscript/>);
  const select=host.querySelector<HTMLSelectElement>("select")!;await act(async()=>{select.value="SUBMISSION:s1";select.dispatchEvent(new Event("change",{bubbles:true}));});await settle();
  expect(host.querySelector("pre")?.textContent).toBe("Actual student: Methodology.");expect(host.textContent).toContain("It does not determine author eligibility");
});
it("does not fetch a shared team statement for a mentor",async()=>{
  data.mentorScoped=true;await mount(<ResearchContributionsPanel projectId="p" manuscript/>);
  const select=host.querySelector<HTMLSelectElement>("select")!;await act(async()=>{select.value="SUBMISSION:s1";select.dispatchEvent(new Event("change",{bubbles:true}));});await settle();expect(mocks.statement).not.toHaveBeenCalled();
});
it("renders escaped evidence text and an honest empty state",async()=>{
  data.items[0]!.description='<script>alert("private")</script>';await mount(<ResearchContributionsPanel projectId="p"/>);expect(host.querySelector("script")).toBeNull();expect(host.textContent).toContain('<script>alert("private")</script>');
  data.items=[];data.total=0;client.clear();await mount(<ResearchContributionsPanel projectId="other"/>);expect(host.textContent).toContain("No research contributions match this scope");
});
it("hides records after an access error and allows retry",async()=>{
  mocks.research.mockRejectedValue(new Error("Access ended"));await mount(<ResearchContributionsPanel projectId="p"/>);await act(async()=>{await new Promise(resolve=>setTimeout(resolve,1200));});expect(host.textContent).not.toContain("Actual mentor");expect(host.querySelector('[role="alert"] button')).not.toBeNull();
});
it("removes cached private manuscript choices when a later refresh loses access",async()=>{
  await mount(<ResearchContributionsPanel projectId="p" manuscript/>);
  expect(host.textContent).toContain("Actual manuscript");
  mocks.research.mockRejectedValue(new Error("Access ended"));
  await act(async()=>{await client.invalidateQueries({queryKey:["project-workspace","me","p","research-contributions"]});});await settle();
  expect(host.textContent).not.toContain("Actual manuscript");expect(host.textContent).not.toContain("Actual mentor");
});
it("keeps source reviews and external declarations inside the mentor sidebar",async()=>{
  data.mentorScoped=true;data.items[0]!.link={kind:"HUMAN_REVIEW",id:"r1"};mocks.artifact.mockResolvedValue({href:"/reviews/assignment"});
  await mount(<ResearchContributionsPanel projectId="p"/>,"/mentor-workspace?view=project&projectId=p&tab=contributions");await settle();
  expect(host.querySelector('a[href="/mentor-workspace?view=review&assignmentId=assignment"]')).not.toBeNull();
  expect(host.querySelector('a[href*="contributionTab=declarations"][href*="view=project"]')).not.toBeNull();
});
it("links open attribution cases and clarification requests to their existing resolution surfaces", async () => {
  mocks.work.mockImplementation(async (_id: string, query: { status: string }) => ({
    items: query.status === "NEEDS_CHANGES" ? [{ id: "work", title: "Clarify methodology", status: "NEEDS_CHANGES", participants: [] }] : [],
  }));
  mocks.cases.mockResolvedValue([
    { id: "open", title: "Open authorship case", kind: "ATTRIBUTION_DISPUTE", status: "UNDER_REVIEW" },
    { id: "closed", title: "Closed authorship case", kind: "ATTRIBUTION_DISPUTE", status: "CLOSED" },
    { id: "private", title: "Unrelated security case", kind: "DATA_LEAK_INCIDENT", status: "REPORTED" },
  ]);
  await mount(<ContributionIntegrityIssues projectId="p" />);
  expect(host.textContent).toContain("Open authorship case");
  expect(host.textContent).not.toContain("Closed authorship case");
  expect(host.textContent).not.toContain("Unrelated security case");
  expect(host.querySelector('a[href*="section=audit"]')?.getAttribute("href")).toContain("#integrity-case-open");
  expect(host.querySelector('a[href*="contributionId=work"]')).not.toBeNull();
});
it("counts exact backend totals when disputed or clarification items exceed pageSize", async () => {
  mocks.work.mockImplementation(async (_id: string, query: { status: string }) => ({
    items: query.status === "DISPUTED"
      ? [{ id: "d1", title: "Disputed item", status: "DISPUTED", participants: [] }]
      : [{ id: "c1", title: "Clarify item", status: "NEEDS_CHANGES", participants: [] }],
    total: query.status === "DISPUTED" ? 7 : 6,
  }));
  mocks.cases.mockResolvedValue([]);
  await mount(<ContributionIntegrityIssues projectId="p" />);
  expect(host.textContent).toContain("13 to review");
  expect(host.textContent).toContain("View all 13 declarations to review");
});
it("displays specific system activity actions instead of generic category labels", async () => {
  data = {
    ...data,
    items: [
      {
        id: "ACTIVITY:a1", projectId: "p", actor: { id: "me", name: "Actual student" }, participantKind: "MEMBER",
        type: "SCREENING_VOTE_RECORDED", category: "SCREENING", title: "LLM Survey Paper",
        description: "", createdAt: "2026-12-07T10:00:00Z", provenance: "SYSTEM_RECORDED",
        sourceType: "PAPER", sourceId: "paper-1", manuscriptKeys: [], manuscriptVersionId: null,
        artifactVersion: 1, link: { kind: "PAPER", id: "paper-1" }, suggestedRoles: [], declaredRoles: [],
        status: "RECORDED", evidence: "", workCategory: "LITERATURE_DATA",
      },
      {
        id: "ACTIVITY:a2", projectId: "p", actor: { id: "me", name: "Actual student" }, participantKind: "MEMBER",
        type: "MANUSCRIPT_REVISION_SAVED", category: "MANUSCRIPT",
        description: "", createdAt: "2026-12-08T10:00:00Z", provenance: "SYSTEM_RECORDED",
        sourceType: "MANUSCRIPT", sourceId: "ms-1", manuscriptKeys: [], manuscriptVersionId: null,
        artifactVersion: 2, link: { kind: "MANUSCRIPT", id: "ms-1" }, suggestedRoles: [], declaredRoles: [],
        status: "RECORDED", evidence: "", workCategory: "WRITING_REVISION",
      },
    ],
    total: 2,
  };
  await mount(<ProjectContributionsWorkspace projectId="p" currentUserId="me" isOwner readOnly={false} />);
  expect(host.textContent).toContain("LLM Survey Paper");
  expect(host.textContent).toContain(researchContributionEn["contributionActivity.SCREENING_VOTE_RECORDED"]);
  expect(host.textContent).toContain(researchContributionEn["contributionActivity.MANUSCRIPT_REVISION_SAVED"]);
});
it("supports switching to Mine and filtering Declared records via the collapsible filter popover with semantic status badges", async () => {
  data = {
    ...data,
    items: [
      {
        id: "DECLARED:d1:me", projectId: "p", actor: { id: "me", name: "Actual student" }, participantKind: "MEMBER",
        type: "CONTRIBUTION_DECLARED", category: "MANUSCRIPT", title: "Submitted methodology writeup",
        description: "Wrote and verified the methodology section.", createdAt: "2026-12-07T00:00:00+07:00",
        provenance: "USER_DECLARED", sourceType: "CONTRIBUTION", sourceId: "d1", manuscriptKeys: [],
        manuscriptVersionId: null, artifactVersion: 1, link: null, suggestedRoles: [], declaredRoles: ["METHODOLOGY"],
        status: "SUBMITTED", evidence: "Draft notes", workCategory: "CONCEPTUALIZATION_METHODOLOGY",
      },
    ],
    total: 1,
  };
  await mount(<ProjectContributionsWorkspace projectId="p" currentUserId="me" isOwner readOnly={false} />);
  const mineBtn = [...host.querySelectorAll<HTMLButtonElement>(".contribution-feed-views button")].find(b => b.textContent === "Mine")!;
  await act(async () => mineBtn.click());
  await settle();
  expect(mocks.research).toHaveBeenLastCalledWith("p", expect.objectContaining({ view: "WORK", mine: "true" }));
  expect(host.querySelector(".contribution-status-pill--pending")).not.toBeNull();
  const filterBtn = [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Filters"))!;
  await act(async () => filterBtn.click());
  const originSelect = host.querySelector<HTMLSelectElement>(".contribution-filter-popover select")!;
  await act(async () => {
    originSelect.value = "DECLARED";
    originSelect.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
  expect(mocks.research).toHaveBeenLastCalledWith("p", expect.objectContaining({ view: "WORK", mine: "true", origin: "DECLARED" }));
  expect(host.querySelector(".contribution-active-chips")?.textContent).toContain("Member declaration");
});
it("has complete Vietnamese translations with the same interpolation keys",()=>{
  for(const key of Object.keys(researchContributionEn) as (keyof typeof researchContributionEn)[]){expect(researchContributionVi[key]).toBeTruthy();expect([...researchContributionVi[key].matchAll(/{{([^}]+)}}/g)].map(x=>x[1])).toEqual([...researchContributionEn[key].matchAll(/{{([^}]+)}}/g)].map(x=>x[1]));}
});
