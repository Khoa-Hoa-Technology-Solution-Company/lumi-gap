// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mentorWorkspaceEn } from "@/i18n/locales/mentor-workspace";
const api = vi.hoisted(() => ({ workspace: vi.fn(), catalog: vi.fn(), configure: vi.fn() }));
vi.mock("../api/mentor-access.api", () => ({ mentorAccessApi: api }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({user:{id:"owner"}}) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({t:(key:string)=>(mentorWorkspaceEn as Record<string,string>)[key] ?? key}) }));
import { MentorGapSharing } from "../components/mentor-gap-sharing";
let host: HTMLDivElement, root: Root, cache: QueryClient;
const entry = (id:string) => ({ mentorName: `Mentor ${id}`, policy:{id,effective:true,version:3,preset:"ADVISOR",permissions:["OVERVIEW_VIEW","MENTOR_CHAT"],expiresAt:null},shares:[] });
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true); api.workspace.mockReset(); api.catalog.mockReset();api.configure.mockReset();
  api.workspace.mockResolvedValue({canManage:true,readOnly:false,policies:[entry("a"),entry("b")]});
  api.catalog.mockResolvedValue({items:[{resourceId:"gap",title:"Specific candidate",content:"v3\nObserved limitation"}]});
  api.configure.mockResolvedValue({id:"a"}); host=document.createElement("div");document.body.append(host);root=createRoot(host);cache=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
});
afterEach(async()=>{await act(async()=>root.unmount());cache.clear();host.remove();vi.unstubAllGlobals();});
async function render(){await act(async()=>root.render(<QueryClientProvider client={cache}><MemoryRouter><MentorGapSharing projectId="project" gapId="gap" /></MemoryRouter></QueryClientProvider>));await vi.waitFor(()=>expect(host.querySelector("select")).not.toBeNull());}
async function select(id:string){await act(async()=>{const input=host.querySelector("select")!;Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value")!.set!.call(input,id);input.dispatchEvent(new Event("change",{bubbles:true}));});await vi.waitFor(()=>expect(host.textContent).toContain("Observed limitation"));}
it("requires a recipient when two mentors are active and explicitly shares only the selected snapshot",async()=>{
  await render();expect(host.querySelector("select")!.value).toBe("");expect(api.catalog).not.toHaveBeenCalled();
  await select("a");expect(api.catalog).toHaveBeenCalledWith("project","GAP",1,"","gap");
  await act(async()=>host.querySelector("button")!.click());
  expect(api.configure).toHaveBeenCalledWith("project","a",expect.objectContaining({expectedVersion:3,permissions:["OVERVIEW_VIEW","MENTOR_CHAT","GAPS_VIEW"],shares:[{kind:"GAP",resourceId:"gap",sectionKey:"",title:"Specific candidate",content:"v3\nObserved limitation"}]}));
  expect(api.configure).toHaveBeenCalledTimes(1);
});
it("does not grant members permission to share and does not fetch the owner-only catalog",async()=>{
  api.workspace.mockResolvedValue({canManage:false,readOnly:false,policies:[entry("a")]});await render();
  expect(host.textContent).toContain("Ask the project owner");expect(host.querySelector("button")).toBeNull();expect(api.catalog).not.toHaveBeenCalled();expect(api.configure).not.toHaveBeenCalled();
});
it("opens the exact mentor and shared artifact without duplicating a share",async()=>{
  api.workspace.mockResolvedValue({canManage:false,readOnly:false,policies:[{...entry("a"),shares:[{id:"shared",kind:"GAP",resourceId:"gap",revokedAt:null}]}]});await render();
  const url=new URL(host.querySelector("a")!.href,"http://localhost");expect(url.searchParams.get("mentorAccess")).toBe("a");expect(url.searchParams.get("guidanceResource")).toBe("gap");expect(url.searchParams.get("guidanceCompose")).toBe("1");expect(api.catalog).not.toHaveBeenCalled();
});
it("preserves recipient and candidate when a concurrent policy update rejects sharing",async()=>{
  await render();await select("b");api.configure.mockRejectedValueOnce(Error("Policy changed"));await act(async()=>host.querySelector("button")!.click());
  expect(host.querySelector("select")!.value).toBe("b");expect(host.textContent).toContain("Observed limitation");await vi.waitFor(()=>expect(host.querySelector('[role="alert"]')).not.toBeNull());
});
