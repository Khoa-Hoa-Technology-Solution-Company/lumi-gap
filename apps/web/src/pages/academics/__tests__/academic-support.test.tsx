// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AcademicSupportEntryPage, AcademicSupportPage, MentorProjectPanel, ConsentComposer } from '../academic-support';
import { MentorAccessWorkspace } from '@/features/projects/components/mentor-access-workspace';
const mocks=vi.hoisted(()=>({mine:vi.fn(),preferences:vi.fn(),savePreferences:vi.fn(),opportunities:vi.fn(),respond:vi.fn(),requestInfo:vi.fn(),offer:vi.fn(),draft:vi.fn(),saveDraft:vi.fn(),projects:vi.fn(),workspace:vi.fn(),list:vi.fn(),mentors:vi.fn(),guidance:vi.fn(),settings:vi.fn(),saveSettings:vi.fn(),request:vi.fn(),requestDetail:vi.fn(),previewDossier:vi.fn(),suggestions:vi.fn(),suggest:vi.fn(),dismissSuggestion:vi.fn(),plan:vi.fn(),changePlan:vi.fn(),mentorEvidence:vi.fn(),messagePage:vi.fn(),sendMessage:vi.fn()}));
const accessMocks=vi.hoisted(()=>({workspace:vi.fn(),feedback:vi.fn(),history:vi.fn(),agreements:vi.fn(),comment:vi.fn()}));
const consentMocks=vi.hoisted(()=>({myProfileConsent:vi.fn(),updateMyProfileConsent:vi.fn()}));
vi.mock('@/features/projects/api/mentor-access.api',()=>({mentorAccessApi:accessMocks}));
const applications=vi.hoisted(()=>({apply:vi.fn(),mine:vi.fn(),list:vi.fn(),detail:vi.fn(),action:vi.fn(),note:vi.fn()}));
vi.mock('@/features/projects/api/mentorship-applications.api',()=>({mentorshipApplicationsApi:applications}));
const state=vi.hoisted(()=>({role:'LECTURER',loading:false,failed:false}));
vi.mock('@/features/projects/api/academic-support.api',()=>({academicSupportApi:{...mocks,...consentMocks}}));
vi.mock('@/features/projects/api/projects.api',()=>({projectsApi:{list:mocks.projects}}));
vi.mock('@/features/credits/api/credits.api', () => ({
  creditsApi: { getBalance: async () => ({ success: true, data: { credits: 0 } }) },
}));
vi.mock('@/features/auth/api/auth.api',()=>({authApi:{academicOnboardingOptions:async()=>({researchAreas:[]})}}));
vi.mock('@/features/academic-profile/hooks/use-academic-profile',()=>({useAcademicAvatar:(url?:string)=>url,useAcademicProfile:()=>({data:{academicRole:state.role},isLoading:state.loading,isError:state.failed,refetch:vi.fn()})}));
vi.mock('@/features/academic-profile/components/position-verification-panel',()=>({PositionVerificationPanel:()=> <p>Verify position</p>}));
vi.mock('@/features/projects/components/mentor-discovery-settings',()=>({MentorDiscoverySettings:()=>null}));
vi.mock('@/features/projects/components/mentor-preview',()=>({MentorPreviewContent:({preview}:any)=><p>{preview.summary}</p>,MentorInvitationSender:({sender}:any)=><p>{sender.fullName}</p>,MentorInvitationAccessNotice:()=><p>Project access starts after acceptance</p>}));
vi.mock('@/stores/auth-store',()=>({useAuthStore:Object.assign((select:any)=>select({user:{id:'mentor'}}),{getState:()=>({user:{id:'mentor'}})})}));
vi.mock('@/i18n',()=>({useI18n:()=>({language:'en',t:(key:string)=>key})}));
vi.mock('sonner',()=>({toast:{success:vi.fn()}}));
const meta={page:1,pageSize:10,total:1,totalPages:1};
const project={id:'project',title:'Student research team',summary:'Shared project introduction',researchAreas:['Security'],expertise:[],stage:'PLANNING',mentoringNeeds:'Help with experiments',availableRoles:['PRIMARY']};
const invitation={kind:'REQUEST',id:'request',projectId:'project',project,mentorUser:{_id:'mentor',fullName:'Demo mentor'},requestedBy:{_id:'leader',fullName:'Student leader'},mentorRole:'PRIMARY',direction:'PROJECT_TO_LECTURER',status:'PENDING',message:'Please guide our research',attachments:[],actions:{accept:true,decline:true,cancel:false,end:false,openProject:false}};
let host:HTMLDivElement,root:Root,client:QueryClient;
async function tick(){await act(async()=>{await new Promise(r=>setTimeout(r,30));});}
function LocationProbe(){return <output data-testid="current-location">{useLocation().pathname}</output>;}
async function mount(url='/academic-support?view=incoming', embedded=false){await act(async()=>root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[url]}><AcademicSupportPage embedded={embedded}/><LocationProbe/></MemoryRouter></QueryClientProvider>));await tick();await tick();}
function button(label:string){return [...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent?.startsWith(label))!;}
async function click(label:string){await act(async()=>button(label).click());await tick();}
async function openAcceptance() {
  const callsBefore = mocks.respond.mock.calls.length;
  await click('Accept supervision');
  expect(mocks.respond).toHaveBeenCalledTimes(callsBefore);
  expect(button('Confirm acceptance')).toBeDefined();
}
async function confirmSupervision() {
  await openAcceptance();
  await click('Confirm acceptance');
}
async function doubleConfirmSupervision() {
  await openAcceptance();
  const confirm = button('Confirm acceptance');
  await act(async () => { confirm.click(); confirm.click(); });
  expect(mocks.respond).toHaveBeenCalledTimes(1);
}
beforeEach(()=>{vi.resetAllMocks();sessionStorage.clear();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);mocks.messagePage.mockResolvedValue({items:[],total:0,nextCursor:null,latestRequestId:'request'});state.role='LECTURER';state.loading=false;state.failed=false;
applications.apply.mockResolvedValue({id:'application'});applications.mine.mockResolvedValue({items:[],meta:{page:1,pageSize:10,total:0,totalPages:0}});applications.list.mockResolvedValue({items:[],meta:{page:1,pageSize:10,total:0,totalPages:0}});
accessMocks.workspace.mockResolvedValue({viewerId:'mentor',projectId:'project',title:project.title,canManage:false,readOnly:false,policies:[],page:1,pageSize:20,total:0,hasNext:false});
for (const method of ['feedback','history','agreements'] as const) accessMocks[method].mockResolvedValue({items:[],total:0,page:1,pageSize:20,hasNext:false});
mocks.preferences.mockResolvedValue({canEnable:true,acceptingMentorships:true,emailEnabled:false,locale:'en'});
mocks.mine.mockImplementation(async({view}:any)=>({requests:view==='incoming'?[invitation]:[],relationships:[],counts:{incoming:1,active:0,pending:1},requestMeta:meta,relationshipMeta:meta}));
mocks.opportunities.mockResolvedValue({items:[project],meta});mocks.respond.mockResolvedValue({});mocks.requestInfo.mockResolvedValue({});mocks.offer.mockResolvedValue({});mocks.projects.mockResolvedValue([]);
mocks.requestDetail.mockResolvedValue(invitation);
mocks.suggestions.mockResolvedValue({items:[],meta:{page:1,pageSize:10,total:0,totalPages:0},counts:{pending:0,total:0,mine:0,minePending:0}});
mocks.suggest.mockResolvedValue({id:'suggestion-1'});
mocks.dismissSuggestion.mockResolvedValue({id:'suggestion-1'});
mocks.plan.mockResolvedValue({version:1,parallelInvitations:false,autoSend:false,currentMentors:[],currentInvitations:[],closedRoles:[],canManage:false,positions:{PRIMARY:{status:'VACANT',pendingRequests:0},SECONDARY:{status:'LOCKED',pendingRequests:0}},candidates:[]});
mocks.changePlan.mockResolvedValue({});
mocks.draft.mockResolvedValue({message:'I can help with experiments',mentorRole:'PRIMARY',attachments:[],version:1});mocks.saveDraft.mockImplementation(async(_p:any,_d:any,input:any)=>({...input,attachments:[],version:2}));
client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());client.clear();host.remove();vi.unstubAllGlobals();});
function EntryLocation() { const location=useLocation();return <output data-testid="entry-destination">{location.pathname}{location.search}{location.hash}</output>; }
async function mountEntry(url='/academic-support?view=history') {
  await act(async()=>root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[url]} future={{v7_startTransition:true,v7_relativeSplatPath:true}}><Routes><Route path="/academic-support" element={<AcademicSupportEntryPage/>}/><Route path="*" element={<p>Canonical workspace</p>}/></Routes><EntryLocation/></MemoryRouter></QueryClientProvider>));
  await tick();
}
it.each([
  ['LECTURER','/academic-support?view=history','/mentor-workspace?view=history'],
  ['LECTURER','/academic-support?view=active','/mentor-workspace?view=projects'],
  ['STUDENT','/academic-support?view=history','/projects'],
  ['RESEARCHER','/academic-support?projectId=project','/projects/project?tab=support&view=requests'],
])('replaces the standalone support page with the correct workspace for %s',async(role,url,destination)=>{
  state.role=role;await mountEntry(url);
  expect(host.querySelector('[data-testid="entry-destination"]')?.textContent).toBe(destination);
  expect(host.querySelector('.academic-support-page')).toBeNull();
  expect(mocks.mine).not.toHaveBeenCalled();expect(mocks.projects).not.toHaveBeenCalled();expect(mocks.preferences).not.toHaveBeenCalled();
});
it.each(['loading','failed'] as const)('does not redirect or load mentorship data while the profile is %s',async status=>{
  state[status]=true;await mountEntry();
  expect(host.querySelector('[data-testid="entry-destination"]')?.textContent).toBe('/academic-support?view=history');
  expect(host.querySelector(status==='loading'?'[role="status"]':'[role="alert"]')).not.toBeNull();
  expect(mocks.mine).not.toHaveBeenCalled();expect(mocks.projects).not.toHaveBeenCalled();
});
it('reuses real invitation queries and tabs within the mentor workspace',async()=>{
  await mount('/mentor-workspace?view=incoming',true);
  expect(host.querySelector('.mentor-embedded-support')).not.toBeNull();
  expect(host.textContent).toContain(project.summary);
  expect(mocks.mine).toHaveBeenCalledWith(expect.objectContaining({view:'incoming'}));
  expect(host.textContent).not.toContain('Teams you mentor');
  await act(async()=>root.unmount());
  root=createRoot(host);
  await mount('/mentor-workspace?view=discover',true);
  expect(host.querySelector('[data-testid="current-location"]')?.textContent).toBe('/mentor-workspace');
  expect(mocks.opportunities).toHaveBeenCalled();
});
async function mountMentorFinder(total = 13, url = '/') {
  mocks.workspace.mockResolvedValue({project:{...project,discovery:'CLOSED'},accessRole:'TEAM',canManage:false,canProvideFeedback:true,guidance:[]});
  mocks.list.mockResolvedValue({relationships:[],requests:[],counts:{active:0,pending:0},policy:{maxActiveMentors:2,maxPendingRequests:3},requestMeta:meta,relationshipMeta:meta});
  mocks.mentors.mockImplementation(async (_id, input) => ({ items: Array.from({length: Math.max(0, Math.min(input.pageSize, total - (input.page - 1) * input.pageSize))}, (_, index) => ({ _id:`mentor-${(input.page - 1) * input.pageSize + index}`,fullName:`Lecturer ${(input.page - 1) * input.pageSize + index + 1}`,matchedTerms:[],expertiseAreas:[],researchInterests:[] })), meta:{page:input.page,pageSize:input.pageSize,total,totalPages:Math.ceil(total/input.pageSize)} }));
  await act(async()=>root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[url]}><MentorProjectPanel projectId="project"/></MemoryRouter></QueryClientProvider>));await tick();await tick();
}
it('ignores legacy profile-sharing links without querying or changing personal privacy', async () => {
  await mountMentorFinder(0, '/projects/project?tab=support&shareMentorProfile=1');

  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(host.textContent).not.toContain('Profile sharing consent');
  expect(consentMocks.myProfileConsent).not.toHaveBeenCalled();
  expect(consentMocks.updateMyProfileConsent).not.toHaveBeenCalled();
});
it('paginates mentor results on the server and keeps search filters across pages',async()=>{
  await mountMentorFinder();
  expect(host.querySelectorAll('.mentor-result')).toHaveLength(6);
  expect(mocks.mentors).toHaveBeenLastCalledWith('project',{availability:'accepting',page:1,pageSize:6});
  const pager=()=>host.querySelector<HTMLElement>('[aria-label="Mentor pagination"]')!;
  const next=()=>[...pager().querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='Next')!;
  await act(async()=>next().click());await tick();
  expect(mocks.mentors).toHaveBeenLastCalledWith('project',{availability:'accepting',page:2,pageSize:6});
  expect(host.querySelector('.mentor-result')?.textContent).toContain('Lecturer 7');
  const input=host.querySelector<HTMLInputElement>('[aria-label="Search available mentors"]')!;
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'learning');input.dispatchEvent(new Event('input',{bubbles:true}));});
  await act(async()=>{await new Promise(r=>setTimeout(r,340));});await tick();
  expect(mocks.mentors).toHaveBeenLastCalledWith('project',{availability:'accepting',q:'learning',page:1,pageSize:6});
  await act(async()=>next().click());await tick();
  expect(mocks.mentors).toHaveBeenLastCalledWith('project',{availability:'accepting',q:'learning',page:2,pageSize:6});
  const size=pager().querySelector('select')!;
  await act(async()=>{size.value='12';size.dispatchEvent(new Event('change',{bubbles:true}));});await tick();
  expect(mocks.mentors).toHaveBeenLastCalledWith('project',{availability:'accepting',q:'learning',page:1,pageSize:12});
  expect(host.querySelectorAll('.mentor-result')).toHaveLength(12);
});
it('defaults to accepting mentors, toggles to all eligible lecturers, syncs empty state and resets cleanly',async()=>{
  await mountMentorFinder(0);
  expect(mocks.mentors).toHaveBeenLastCalledWith('project',{availability:'accepting',page:1,pageSize:6});
  expect(host.textContent).toContain('No matching lecturers are accepting invitations right now.');
  const showAllBtn=[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent?.includes('Show all eligible lecturers'))!;
  expect(showAllBtn).toBeDefined();
  mocks.mentors.mockResolvedValue({items:[{_id:'full-1',fullName:'Dr. Full Capacity',acceptingMentorships:true,capacityReached:true,activeProjectCount:2,maxActiveProjects:2,remainingSlots:0,matchedTerms:[],expertiseAreas:[],researchInterests:[]}],meta:{page:1,pageSize:6,total:1,totalPages:1}});
  await act(async()=>showAllBtn.click());
  await act(async()=>{await new Promise(r=>setTimeout(r,340));});await tick();
  expect(mocks.mentors).toHaveBeenLastCalledWith('project',{availability:'all',page:1,pageSize:6});
  expect(host.textContent).toContain('All eligible lecturers');
  expect(host.textContent).toContain('Dr. Full Capacity');
  const clearBtn=[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent?.includes('Clear filters'))!;
  expect(clearBtn).toBeDefined();
  await act(async()=>clearBtn.click());
  await act(async()=>{await new Promise(r=>setTimeout(r,340));});await tick();
  expect(mocks.mentors).toHaveBeenLastCalledWith('project',{availability:'accepting',page:1,pageSize:6});
});
it('shows a disabled single-page pager rather than hiding pagination for short mentor lists',async()=>{
  await mountMentorFinder(2);
  const pager=host.querySelector('[aria-label="Mentor pagination"]')!;
  expect(pager).not.toBeNull();
  const buttons=[...pager.querySelectorAll<HTMLButtonElement>('button')];
  expect(buttons.find(b=>b.textContent==='Previous')!.disabled).toBe(true);
  expect(buttons.find(b=>b.textContent==='Next')!.disabled).toBe(true);
  expect(pager.querySelector('[aria-current="page"]')?.textContent).toBe('1');
});
it('returns to the last available mentor page when the directory shrinks after refetch',async()=>{
  await mountMentorFinder();
  await act(async()=>{[...host.querySelectorAll<HTMLButtonElement>('[aria-label="Mentor pagination"] button')].find(b=>b.textContent==='3')!.click();});await tick();
  expect(mocks.mentors).toHaveBeenLastCalledWith('project',{availability:'accepting',page:3,pageSize:6});
  mocks.mentors.mockImplementation(async(_id,input)=>({items:[],meta:{page:input.page,pageSize:input.pageSize,total:0,totalPages:0}}));
  await act(async()=>{await client.invalidateQueries({queryKey:['academic-support','mentor','mentor-search']});});await tick();await tick();
  expect(mocks.mentors).toHaveBeenLastCalledWith('project',{availability:'accepting',page:1,pageSize:6});
  expect(host.querySelector('[aria-label="Mentor pagination"]')).toBeNull();
});
it('shows both lecturer flows prominently and hides the student mentor finder',async()=>{await mount();expect(button('Find teams to mentor')).toBeDefined();expect(button('Incoming Requests').textContent).toContain('1');expect(host.querySelector('#mentorship-project')).toBeNull();expect(host.querySelector('h3')?.textContent).toBe(project.title);expect(mocks.projects).not.toHaveBeenCalled();});
it('loads discover deep links with team needs and an offer action',async()=>{await mount('/academic-support?view=discover');expect(host.textContent).toContain(project.mentoringNeeds);expect(button('Offer to support team')).toBeDefined();expect(mocks.opportunities).toHaveBeenCalledWith({q:'',area:undefined,page:1});expect(button('Find teams to mentor').getAttribute('aria-current')).toBe('page');});
it('requires explicit confirmation before accepting an invitation', async () => {
  await mount();
  await click('supervisor.viewInvitation');
  expect(mocks.respond).not.toHaveBeenCalled();
  await openAcceptance();
  const dialog = button('Confirm acceptance').closest('[role="dialog"]')!;
  const cancel = [...dialog.querySelectorAll('button')].find(b => b.textContent === 'Cancel')!;
  await act(async () => cancel.click());
  await tick();
  expect(mocks.respond).not.toHaveBeenCalled();
  await confirmSupervision();
  expect(mocks.respond).toHaveBeenCalledWith(expect.objectContaining({ id: 'request' }), 'accept', '');
});
it('shows the approved abstract before opening any dialog, and repeats the topic brief before consent',async()=>{await mount();await click('supervisor.viewInvitation');expect(document.querySelector('[role="dialog"]')?.textContent).toContain(project.summary);expect(document.querySelector('[role="dialog"]')?.textContent).toContain(invitation.message);expect(mocks.respond).not.toHaveBeenCalled();expect(mocks.workspace).not.toHaveBeenCalled();});
it('lets the recipient review the same snapshot and explicitly accept from the viewer',async()=>{await mount();await click('supervisor.viewInvitation');expect(mocks.respond).not.toHaveBeenCalled();await confirmSupervision();expect(mocks.respond).toHaveBeenCalledWith(expect.objectContaining({id:'request'}),'accept','');});

it('shows the sender the current approved abstract immediately instead of stale project data',async()=>{
  mocks.settings.mockResolvedValue({...project,summary:'Approved abstract from settings',version:1,discovery:'CLOSED'});
  mocks.list.mockResolvedValue({positions:{PRIMARY:{status:'VACANT',pendingRequests:0},SECONDARY:{status:'LOCKED',pendingRequests:0}},policy:{maxPendingPerRole:3}});
  await act(async()=>root.render(<QueryClientProvider client={client}><MemoryRouter><ConsentComposer project={{...project,discovery:'CLOSED',stage:'PLANNING',availableRoles:['PRIMARY']}} mentor={{_id:'lecturer',fullName:'Lecturer'}} onClose={()=>{}} /></MemoryRouter></QueryClientProvider>));await tick();await tick();
  const dialog=document.querySelector('[role="dialog"]')!;
  expect(dialog.querySelector('textarea')?.value).toBe('Approved abstract from settings');
  expect(dialog.querySelector('textarea')?.value).toBe('Approved abstract from settings');
  expect(dialog.textContent).not.toContain('Shared project introduction');
  expect(dialog.textContent).not.toContain('supervisor.sharedInfo');
  expect(dialog.textContent).toContain('supervisor.invite');
  expect(mocks.request).not.toHaveBeenCalled();
});
it('preserves the confirmation and note if accepting fails',async()=>{mocks.respond.mockRejectedValueOnce({response:{data:{error:{message:'Position filled'}}}});await mount();await click('supervisor.viewInvitation');await confirmSupervision();expect(document.querySelector('[role="dialog"] [role="alert"]')?.textContent).toContain('Position filled');expect(document.querySelector('[data-testid="invitation-message-preview"]')?.textContent).toBe(invitation.message);});
it('waits for the current brief and submits the reviewed policy instead of the stale list item',async()=>{let resolve!:(value:unknown)=>void;mocks.requestDetail.mockImplementation(()=>new Promise(r=>{resolve=r;}));await mount();await click('supervisor.viewInvitation');expect(button('Accept supervision')).toBeUndefined();const current={...invitation,previewToken:'b'.repeat(64),project:{...project,summary:'Updated approved abstract'},accessPolicy:{id:'access',version:2,preset:'ADVISOR',permissions:[],expiresAt:null}};await act(async()=>resolve(current));await tick();expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Updated approved abstract');await confirmSupervision();expect(mocks.respond).toHaveBeenCalledWith(current,'accept','');});
it('keeps the note and blocks confirmation until a failed detail check can be retried',async()=>{mocks.requestDetail.mockRejectedValueOnce(Error('Offline')).mockResolvedValue(invitation);await mount();await click('supervisor.viewInvitation');expect(button('Accept supervision')).toBeUndefined();await click('Reload invitation');await confirmSupervision();expect(mocks.respond).toHaveBeenCalledWith(invitation,'accept','');});
it('does not accept a withdrawn or expired invitation returned by the fresh check',async()=>{mocks.requestDetail.mockResolvedValue({...invitation,status:'CANCELED_BY_PROJECT',actions:{...invitation.actions,accept:false}});await mount();await click('supervisor.viewInvitation');expect(button('Accept supervision')).toBeUndefined();expect(mocks.respond).not.toHaveBeenCalled();});
it('refreshes stale permissions after a conflict and retains the note for explicit confirmation', async () => {
  const current = {
    ...invitation,
    previewToken: 'c'.repeat(64),
    accessPolicy: { id: 'access', version: 2, preset: 'ADVISOR', permissions: [], expiresAt: null },
  };
  mocks.requestDetail.mockResolvedValueOnce(invitation).mockResolvedValue(current);
  mocks.respond.mockRejectedValueOnce({ response: { status: 409, data: { error: { message: 'Policy changed' } } } })
    .mockResolvedValue({ ...current, status: 'ACCEPTED' });
  await mount();
  await click('supervisor.viewInvitation');
  await openAcceptance();
  const note = document.querySelector<HTMLTextAreaElement>('#accept-invitation-note')!;
  const message = 'Please share your first outline.';
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note, message);
    note.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click('Confirm acceptance');
  await tick();
  expect(mocks.respond).toHaveBeenCalledTimes(1);
  expect(mocks.respond).toHaveBeenCalledWith(invitation, 'accept', message);
  expect(mocks.requestDetail).toHaveBeenCalledTimes(2);
  expect(button('Confirm acceptance')).toBeUndefined();
  expect(document.querySelector('[role="dialog"] [role="alert"]')?.textContent).toContain('Review the latest details');
  await openAcceptance();
  expect(document.querySelector<HTMLTextAreaElement>('#accept-invitation-note')?.value).toBe(message);
  await click('Confirm acceptance');
  expect(mocks.respond).toHaveBeenCalledTimes(2);
  expect(mocks.respond).toHaveBeenLastCalledWith(current, 'accept', message);
});

it('does not let a revoked invitation be confirmed again after a conflict', async () => {
  mocks.requestDetail.mockResolvedValueOnce(invitation).mockResolvedValue({
    ...invitation, status: 'CANCELED_BY_PROJECT', actions: { ...invitation.actions, accept: false, decline: false },
  });
  mocks.respond.mockRejectedValueOnce({ response: { status: 409 } });
  await mount();
  await click('supervisor.viewInvitation');
  await confirmSupervision();
  await tick();
  expect(mocks.respond).toHaveBeenCalledTimes(1);
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('CANCELED_BY_PROJECT');
  expect(button('Accept supervision')).toBeUndefined();
  expect(button('Confirm acceptance')).toBeUndefined();
});
it('sends one confirmation when the button is clicked twice before React updates',async()=>{let finish!:()=>void;mocks.respond.mockImplementation(()=>new Promise<void>(r=>{finish=r;}));await mount();await click('supervisor.viewInvitation');await doubleConfirmSupervision();await act(async()=>finish());await tick();});
async function fillApplication(availabilityValue?: string){
  const message=document.querySelector<HTMLTextAreaElement>('#application-message')!;
  const availability=document.querySelector<HTMLTextAreaElement>('#application-availability');
  await act(async()=>{
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(message,'I can guide experiments and research methods');
    message.dispatchEvent(new Event('input',{bubbles:true}));
    if (availability && availabilityValue !== undefined) {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(availability,availabilityValue);
      availability.dispatchEvent(new Event('input',{bubbles:true}));
    }
  });
  await tick();
}
it('sends one application when submitted twice before React updates',async()=>{
  let finish!:()=>void;applications.apply.mockImplementation(()=>new Promise<void>(r=>{finish=r;}));
  await mount('/academic-support?view=discover');await click('Offer to support team');await fillApplication();const form=document.querySelector('#application-message')!.closest('form')!;
  await act(async()=>{form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});await tick();expect(applications.apply).toHaveBeenCalledTimes(1);expect(mocks.offer).not.toHaveBeenCalled();
  await act(async()=>finish());await tick();
});
it('does not require a primary or secondary vacancy before preparing an unassigned invitation',async()=>{
  mocks.settings.mockResolvedValue({...project,version:1,discovery:'CLOSED', invitationContext:{title:project.title,researchAreas:project.researchAreas,senderDisplayName:'Student leader',memberCount:3,token:'b'.repeat(64)}});
  mocks.list.mockResolvedValue({positions:{PRIMARY:{status:'ASSIGNED',pendingRequests:0},SECONDARY:{status:'LOCKED',pendingRequests:0}},policy:{maxPendingPerRole:3}});
  await act(async()=>root.render(<QueryClientProvider client={client}><MemoryRouter><ConsentComposer project={{...project,discovery:'CLOSED',stage:'PLANNING',availableRoles:['PRIMARY']}} mentor={{_id:'lecturer',fullName:'Lecturer'}} onClose={()=>{}} /></MemoryRouter></QueryClientProvider>));await tick();await tick();
  expect(document.querySelector('[role="dialog"] select')).toBeNull();
  expect(button('Send Invitation').disabled).toBe(false);expect(mocks.request).not.toHaveBeenCalled();
});
it('opens simplified support offer dialog without comma fields or role picker and submits with only message required',async()=>{
  await mount('/academic-support?view=discover');
  await click('Offer to support team');
  expect(applications.apply).not.toHaveBeenCalled();
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain('Applying does not reserve a mentor position or grant project access.');
  expect(dialog.querySelector('#application-areas')).toBeNull();
  expect(dialog.querySelector('#application-methodologies')).toBeNull();
  expect(dialog.querySelector('#application-capabilities')).toBeNull();
  expect(dialog.querySelector('#application-role')).toBeNull();
  expect(button('Send support offer').disabled).toBe(true);
  await fillApplication();
  expect(button('Send support offer').disabled).toBe(false);
  await click('Send support offer');
  expect(applications.apply).toHaveBeenCalledWith('project',expect.objectContaining({message:'I can guide experiments and research methods',idempotencyKey:expect.any(String)}));
  expect(applications.apply.mock.calls[0]?.[1]).not.toHaveProperty('mentorRole');
  expect(applications.apply.mock.calls[0]?.[1]).not.toHaveProperty('availability');
  expect(mocks.offer).not.toHaveBeenCalled();
});
it('prevents duplicate support offer in discover UI when a pending offer already exists',async()=>{
  applications.mine.mockResolvedValue({items:[{id:'app-1',projectId:'project',project,lecturer:{id:'mentor',name:'Demo mentor',verifiedLecturer:true},mentorRole:'PRIMARY',message:'Already offered support for this team',areas:[],methodologies:[],capabilities:[],availability:'',status:'APPLIED',version:1,createdAt:'2026-10-21T08:00:00Z',updatedAt:'2026-10-21T08:00:00Z',canManage:false,canWithdraw:true,canInvite:false,canClarify:true}],meta});
  await mount('/academic-support?view=discover');
  const sentBtn = button('Offer already sent');
  expect(sentBtn).toBeDefined();
  expect(sentBtn.disabled).toBe(true);
  expect(button('Offer to support team')).toBeUndefined();
});
it('explains disabled discovery and exposes availability settings',async()=>{mocks.preferences.mockResolvedValue({canEnable:true,acceptingMentorships:false,emailEnabled:false});await mount('/academic-support?view=discover');expect(host.textContent).toContain('Enable mentoring availability');expect(mocks.opportunities).not.toHaveBeenCalled();await click('Mentoring availability');expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Mentoring availability & notifications');});
it('shows a retriable discovery error without falsely showing an empty state',async()=>{mocks.opportunities.mockRejectedValue(new Error('Offline'));await mount('/academic-support?view=discover');expect(host.querySelector('[role="alert"]')).not.toBeNull();expect(host.textContent).not.toContain('No projects are seeking mentors right now.');expect(button('Try again')).toBeDefined();});
it('loads active and sent views through the existing API',async()=>{await mount();await click('Teams you mentor');expect(mocks.mine).toHaveBeenLastCalledWith({page:1,view:'active'});await click('My mentoring applications');expect(mocks.mine).toHaveBeenLastCalledWith({page:1,view:'outgoing'});});
it('does not expose lecturer discovery or load opportunities for students',async()=>{state.role='STUDENT';await mount('/academic-support?view=discover');expect(button('Find teams to mentor')).toBeUndefined();expect(mocks.opportunities).not.toHaveBeenCalled();expect(host.querySelector('#mentorship-project')).not.toBeNull();});
it('shows an approved team brief without adding legacy expertise or cadence to discovery',async()=>{mocks.opportunities.mockResolvedValue({items:[{...project,expertise:['Experimental design'],expectedFrequency:'WEEKLY'}],meta});await mount('/academic-support?view=discover');const card=host.querySelector('.team-opportunity');expect(card?.textContent).not.toMatch(/Experimental design|WEEKLY/);expect(card?.textContent).toContain('View team and member profiles');expect(card?.querySelector('[data-testid="mentor-discovery-profile"]')?.textContent).toContain(project.summary);expect(mocks.offer).not.toHaveBeenCalled();expect(mocks.projects).not.toHaveBeenCalled();});
it('filters discovery on the server and clears both fields together',async()=>{await mount('/academic-support?view=discover');await click('Research Area');expect(host.querySelector<HTMLElement>('#team-area-filter')!.hidden).toBe(false);const search=host.querySelector<HTMLInputElement>('[aria-label="Search mentor opportunities"]')!,area=host.querySelector<HTMLInputElement>('#team-area-input')!;await act(async()=>{for(const [field,value] of [[search,'learning'],[area,'Education']] as const){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field,value);field.dispatchEvent(new Event('input',{bubbles:true}));}});await act(async()=>{await new Promise(r=>setTimeout(r,360));});await tick();expect(mocks.opportunities).toHaveBeenLastCalledWith({q:'learning',area:'Education',page:1});await click('Clear filters');await act(async()=>{await new Promise(r=>setTimeout(r,360));});await tick();expect(search.value).toBe('');expect(area.value).toBe('');expect(mocks.opportunities).toHaveBeenLastCalledWith({q:'',area:undefined,page:1});});
it('opens availability settings popup from the header without changing preferences',async()=>{await mount('/academic-support?view=discover');expect(document.querySelector('[role="dialog"]')).toBeNull();await act(async()=>host.querySelector<HTMLAnchorElement>('.lecturer-availability')!.click());expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Mentoring availability & notifications');expect(mocks.savePreferences).not.toHaveBeenCalled();});
it('opens an active project on its dedicated guidance page',async()=>{mocks.mine.mockResolvedValue({requests:[],relationships:[{...invitation,kind:'RELATIONSHIP',status:'ACTIVE',startedAt:'2026-10-21T08:00:00Z',actions:{openProject:true,end:true}}],counts:{incoming:0,active:1},requestMeta:meta,relationshipMeta:meta});await mount('/academic-support?view=active');await click('Open project');expect(host.querySelector('[data-testid="current-location"]')?.textContent).toBe('/academic-support/projects/project');expect(host.querySelector('.mentor-workspace')).toBeNull();});
it('redirects old lecturer project links to the dedicated guidance page',async()=>{await mount('/academic-support?projectId=project');expect(host.querySelector('[data-testid="current-location"]')?.textContent).toBe('/academic-support/projects/project');});
it('keeps an unsent mentor message mounted when the conversation background request fails',async()=>{
  mocks.workspace.mockResolvedValue({project:{...project,discovery:'CLOSED'},accessRole:'TEAM',canManage:false,canProvideFeedback:true,guidance:[]});
  mocks.list.mockResolvedValue({relationships:[],requests:[],counts:{active:0,pending:0},policy:{maxActiveMentors:2,maxPendingRequests:3},requestMeta:meta,relationshipMeta:meta});
  mocks.mentors.mockResolvedValue({items:[],meta});
  accessMocks.workspace.mockResolvedValue({viewerId:'mentor',projectId:'project',title:project.title,canManage:false,readOnly:false,page:1,pageSize:20,total:1,hasNext:false,policies:[{mentorId:'lecturer',mentorName:'Lecturer',invitationState:'ACCEPTED',policy:{id:'access',requestId:'request',relationshipId:'relation',version:1,preset:'ADVISOR',permissions:['MENTOR_CHAT'],expiresAt:null,revokedAt:null,effective:true},shares:[]}]});
  await act(async()=>root.render(<QueryClientProvider client={client}><MemoryRouter><MentorAccessWorkspace projectId="project" mode="conversation"/></MemoryRouter></QueryClientProvider>));await tick();await tick();
  const note=host.querySelector<HTMLTextAreaElement>('.mentor-collab-composer textarea')!;
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(note,'Keep this follow-up question');note.dispatchEvent(new Event('input',{bubbles:true}));});
  accessMocks.workspace.mockRejectedValue(new Error('Background request interrupted'));
  await act(async()=>{await client.invalidateQueries({queryKey:['mentor-access','mentor','project','workspace']});});await tick();
  expect(host.querySelector('textarea')).toBe(note);expect(note.value).toBe('Keep this follow-up question');expect(host.querySelector('[role="alert"]')).not.toBeNull();
});

it('opens an exact invitation outside the first list page without entering the restricted workspace',async()=>{
  mocks.mine.mockResolvedValue({requests:[],relationships:[],counts:{incoming:15,active:0,pending:15},requestMeta:{...meta,total:15,totalPages:2},relationshipMeta:meta});
  await mount('/academic-support?view=incoming&invitationProjectId=project&requestId=request');
  expect(mocks.requestDetail).toHaveBeenCalledWith('project','request');
  expect(host.textContent).toContain(project.summary);
  expect(mocks.workspace).not.toHaveBeenCalled();
  await click('supervisor.viewInvitation'); await confirmSupervision();
  expect(mocks.respond).toHaveBeenCalledWith(expect.objectContaining({id:'request'}),'accept','');
});
it('renders a notification invitation once when it is also in the current list page',async()=>{
  await mount('/academic-support?view=incoming&invitationProjectId=project&requestId=request');
  expect(host.querySelectorAll('.mentorship-list li')).toHaveLength(1);
  expect(host.textContent).not.toContain('No mentorship requests or active mentors.');
  await click('Teams you mentor');
  expect(button('Accept')).toBeUndefined();
});
it('keeps an unauthorized deep link closed and allows a safe retry',async()=>{
  mocks.mine.mockResolvedValue({requests:[],relationships:[],counts:{incoming:0,active:0,pending:0},requestMeta:meta,relationshipMeta:meta});
  mocks.requestDetail.mockRejectedValue({response:{status:403,data:{error:{message:'Not authorized'}}}});
  await mount('/academic-support?view=incoming&invitationProjectId=other&requestId=private');
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Not authorized');
  expect(button('Accept')).toBeUndefined();
  await click('Try again');
  expect(mocks.requestDetail).toHaveBeenCalledTimes(2);
  expect(mocks.workspace).not.toHaveBeenCalled();
});

it('opens the shared direct invitation form without rewriting project discovery settings',async()=>{
  mocks.settings.mockResolvedValue({...project,version:1,invitationDefaults:{summary:'The team compares reproducible research methods and plans a documented baseline evaluation for the study.',goal:'Benchmark robustness',keywords:['Evaluation']}});
  mocks.list.mockResolvedValue({positions:{PRIMARY:{status:'VACANT',pendingRequests:0},SECONDARY:{status:'LOCKED',pendingRequests:0}}});
  await act(async()=>root.render(<QueryClientProvider client={client}><MemoryRouter><ConsentComposer project={{...project,stage:'PLANNING',discovery:'CLOSED',availableRoles:['PRIMARY']}} mentor={{_id:'lecturer',fullName:'Dr. Tran'}} onClose={()=>{}} /></MemoryRouter></QueryClientProvider>));await tick();await tick();
  const dialog=document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain('supervisor.invite');
  expect(dialog.querySelector('textarea')?.value).toBe(project.summary);
  expect(dialog.textContent).not.toContain('Benchmark robustness');
  expect(mocks.saveSettings).not.toHaveBeenCalled();
  expect(mocks.request).not.toHaveBeenCalled();
});

it('opens the invitation conversation from the lecturer supervision request card',async()=>{await mount();expect(host.textContent).toContain(project.summary);expect(button('supervisor.inboxConversation')).toBeDefined();await click('supervisor.inboxConversation');expect(document.querySelector('#miv-tab-conversation')?.getAttribute('aria-selected')).toBe('true');expect(mocks.respond).not.toHaveBeenCalled();expect(mocks.requestInfo).not.toHaveBeenCalled();});

it('shows an unanswered hint after fourteen days while keeping the invitation pending and actionable',async()=>{mocks.mine.mockResolvedValue({requests:[{...invitation,mentorRole:'UNASSIGNED',createdAt:new Date(Date.now()-15*86400000).toISOString()}],relationships:[],counts:{incoming:1,active:0,pending:1},requestMeta:meta,relationshipMeta:meta});await mount();await click('supervisor.viewInvitation');expect(host.textContent).toContain('supervisor.unanswered');expect(button('Accept supervision').disabled).toBe(false);});

const briefInvitation = {
  ...invitation, createdAt: '2026-11-18T00:00:00Z', mentorRole: 'UNASSIGNED',
  dossier: { version:1, presentation:'BRIEF', senderDisplayName:'Frozen representative', generatedAt:'2026-11-18T00:00:00Z',
    project:{id:'project',title:project.title,abstract:'Frozen research summary.',abstractApproved:true,researchField:'Security',researchAreas:['Security'],keywords:[],stage:'PLANNING',teamMemberCount:3},
    team:{teamMemberCount:3,representative:null,sharedMembersCount:0,sharedMembers:[],privacyRedactedCount:2},
    competencies:{researchMethods:[],technicalSkills:[],researchTools:[],experienceHighlights:[],integrityNotice:''},
    whyThisLecturer:{message:'Please guide our research'},expectations:{supportAreas:[]},accessPreview:{mentorRole:'UNASSIGNED',preset:'ADVISOR',permissionCount:1,permissions:['OVERVIEW_VIEW'],sharedResourceSummary:[],expiresAt:null,beforeAcceptNotice:'',afterAcceptNotice:''}
  }
};
function provideBrief() { mocks.mine.mockResolvedValue({requests:[briefInvitation],relationships:[],counts:{incoming:1,active:0,pending:1},requestMeta:meta,relationshipMeta:meta}); mocks.requestDetail.mockResolvedValue(briefInvitation); }
it('opens the exact conversation from a notification without opening the project workspace',async()=>{
  const received={...briefInvitation,viewer:'RECIPIENT',actions:{...briefInvitation.actions,clarify:true},latestClarificationMessage:{id:'message',requestId:'request',authorId:'leader',authorName:'Frozen representative',authorRole:'OWNER',body:'Please clarify the evaluation plan.',createdAt:'2026-12-02T10:00:00Z'}};
  mocks.requestDetail.mockResolvedValue(received);
  await mount('/academic-support?view=incoming&invitationProjectId=project&requestId=request&invitationTab=conversation');
  expect(document.querySelector('#miv-tab-conversation')?.getAttribute('aria-selected')).toBe('true');
  expect(mocks.messagePage).toHaveBeenCalledWith('project','request',undefined);
  expect(mocks.workspace).not.toHaveBeenCalled();expect(mocks.respond).not.toHaveBeenCalled();
});
it('opens a compact invitation with the frozen summary and accepts once after confirmation with a next-step project link',async()=>{
  provideBrief(); await mount(); expect(host.textContent).toContain('Frozen research summary.');
  await click('supervisor.viewInvitation'); expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Frozen representative');
  expect(document.querySelector('[data-testid="invitation-summary-preview"]')?.textContent).toBe('Frozen research summary.');
  expect(mocks.respond).not.toHaveBeenCalled();
  let finish!:(value:unknown)=>void; mocks.respond.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  await doubleConfirmSupervision();
  const accepted={...briefInvitation,status:'ACCEPTED',actions:{accept:false,decline:false,cancel:false,end:false,openProject:true}};
  mocks.requestDetail.mockResolvedValue(accepted); mocks.mine.mockResolvedValue({requests:[],relationships:[],counts:{incoming:0,active:1,pending:0},requestMeta:meta,relationshipMeta:meta}); await act(async()=>finish(accepted)); await tick();
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('You are now supervising this project');
  expect([...document.querySelectorAll('a')].some(link=>link.textContent==='Open Mentoring Workspace' && link.getAttribute('href')?.includes('mentor-workspace'))).toBe(true);
});
it('refreshes a cancelled invitation before permitting consent and shows its current state',async()=>{
  provideBrief(); mocks.requestDetail.mockResolvedValue({...briefInvitation,status:'CANCELED_BY_PROJECT',actions:{accept:false,decline:false,cancel:false,end:false,openProject:false}});
  await mount(); await click('supervisor.viewInvitation');
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('CANCELED_BY_PROJECT');
  expect(button('Accept supervision')).toBeUndefined(); expect(mocks.respond).not.toHaveBeenCalled();
});
it('keeps the short invitation open after a failed decline and retries without requiring a reason',async()=>{
  provideBrief(); mocks.respond.mockRejectedValueOnce(new Error('Offline')); await mount(); await click('supervisor.viewInvitation');
  await click('Decline');
  expect(mocks.respond).not.toHaveBeenCalled();
  await click('Confirm decline');
  expect(mocks.respond).toHaveBeenCalledWith(expect.objectContaining({id:'request'}),'decline',''); expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  expect(document.querySelector('[role="dialog"] [role="alert"]')).not.toBeNull();
  const declined={...briefInvitation,status:'DECLINED',actions:{accept:false,decline:false,cancel:false,end:false,openProject:false}};
  mocks.requestDetail.mockResolvedValue(declined); mocks.respond.mockResolvedValue(declined);
  await click('Confirm decline'); expect(mocks.respond).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('DECLINED');
});
it('filters by specialization and technology on the backend without inventing a suitability score', async () => {
  await mountMentorFinder();
  await click('Filters');
  const filters = host.querySelector<HTMLElement>('[role="region"][aria-label="Lecturer filters"]')!;
  expect(filters).not.toBeNull();
  await act(async () => filters.querySelector('summary')!.click());
  expect(filters.querySelector('details')?.open).toBe(true);
  for (const [label, value] of [['Research Specializations', 'Computer Vision'], ['Skill or method', 'PyTorch']] as const) {
    const input = filters.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    expect(input).not.toBeNull();
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
  }
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 450)); }); await tick();
  expect(mocks.mentors).toHaveBeenLastCalledWith('project', expect.objectContaining({ specialization: 'Computer Vision', technology: 'PyTorch', page: 1 })); expect(host.textContent).not.toContain('similarity score');
});
it('loads matching evidence only after a member requests it and never sends an invitation', async () => {
  mocks.mentorEvidence.mockResolvedValue({ method:'STRUCTURED_TERMS_V1',profileVisible:true,verifiedLecturer:true,topics:[],methodologies:[],mentoringNeeds:[],publications:[],identities:[],missing:['No matching evidence available.'],requestedTopics:[],requestedMethodologies:[] });
  await mountMentorFinder(); expect(mocks.mentorEvidence).not.toHaveBeenCalled(); await click('View details');
  expect(mocks.mentorEvidence).toHaveBeenCalledWith('project','mentor-0','en'); expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Lecturer 1'); expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Direct evidence is insufficient to assess these needs.'); expect(document.querySelector('[role="dialog"]')?.textContent).toContain('No linked publications.'); expect(mocks.request).not.toHaveBeenCalled();
});
