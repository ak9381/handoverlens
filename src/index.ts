// Forge entry points: Custom UI resolver, Jira workflow validator, Rovo actions.
import Resolver from '@forge/resolver';
import { getAppContext } from '@forge/api';
import { publishGlobal } from '@forge/realtime';
import { driverOf, screenChannel } from './core/screens';
import { HandoverService } from './service/service';
import { KvsStore } from './forge/kvsStore';
import { memoStore } from './service/memoStore';
import { ForgeJira, ForgeJiraAdmin } from './forge/jira';
import { ForgeConfluence } from './forge/confluence';
import { PropertySetup } from './service/propertySetup';
import { PropertyBook } from './service/propertyBook';
import { ForgePeople } from './forge/people';
import { ForgeGraph } from './forge/teamworkGraph';
import { CONNECTION_KEY } from './service/graphSync';
import type { Caller } from './service/ports';
import { whatsappDesk } from './forge/whatsapp';
import { PhoneDesk } from './service/phone';
import { routeComment } from './service/commentRoute';
import { RoomScanDesk } from './service/roomScan';
import { ForgeRoomScanner } from './forge/roomScanner';
import { ForgePhotoLooker } from './forge/photoLooker';
import { PhotoLookDesk } from './service/photoLook';
import { ForgePublicDirectory } from './forge/publicDirectory';
import type { Result } from './core/types';
import { actionInput, activityEntry, activityKey, lookActivity, recordActivity } from './core/activity';
import { fail } from './core/types';
import { contextStatus } from './core/status';
import { isPortalCaller, mayCall, NO_REQUEST, OTHER_REQUEST, otherRequest } from './service/surfaces';

// Resolvers and Rovo actions run as the user; the workflow validator has no user, so it runs as the app.
/** The site's base URL, once per installation for the life of a warm runtime (it may serve another site, so never one shared value). */
const siteBases = new Map<string, Promise<string>>();
function siteBase(): Promise<string> {
  const id = String(getAppContext().installationAri ?? '');
  let base = siteBases.get(id);
  if (!base) {
    base = new ForgeJira('app').siteUrl();
    siteBases.set(id, base);
    // A failed or empty answer is asked again next time.
    base.then((b) => b || siteBases.delete(id), () => siteBases.delete(id));
  }
  return base;
}
/** The app's project page on this site: /jira/software/projects/{key}/apps/{appId}/{environmentId}. */
async function appPageUrl(projectKey: string) {
  try {
    const ctx = getAppContext();
    const id = (ari: string) => ari.split('/').pop() ?? '';
    const base = await siteBase();
    return `${base}/jira/software/projects/${projectKey}/apps/${id(String(ctx.appAri))}/${id(String(ctx.environmentAri))}`;
  } catch {
    return undefined;
  }
}
/** The SmartSnagFix tower page on this site: /jira/apps/{appId}/{environmentId}?{query}. */
async function towerUrl(query: string) {
  try {
    const ctx = getAppContext();
    const id = (ari: string) => ari.split('/').pop() ?? '';
    const base = await siteBase();
    return `${base}/jira/apps/${id(String(ctx.appAri))}/${id(String(ctx.environmentAri))}?${query}`;
  } catch {
    return undefined;
  }
}
// One read cache per invocation (src/service/memoStore.ts): Forge bills KVS reads by size.
const kvs = () => memoStore(new KvsStore());
const service = (mode: 'user' | 'app' = 'user', store = kvs(), extra: { jiraAdmin?: ForgeJiraAdmin } = {}) => new HandoverService({ ...extra, store, jira: new ForgeJira(mode), confluence: new ForgeConfluence(mode), appPageUrl, towerUrl, pushScreen: async (id: string, query: string, agent: string) => void (await publishGlobal(screenChannel(id), { query, agent })), demoTools: process.env.HL_DEMO_TOOLS !== 'off', graph: new ForgeGraph(), ...(mode === 'user' ? { people: new ForgePeople() } : {}),
  // Approved fixers who ticked the consent box are published for the phone's public mode; a site turns it off with PUBLIC_DIRECTORY=off.
  ...(process.env.PUBLIC_DIRECTORY === 'off' ? {} : { publicDirectory: new ForgePublicDirectory() }),
  // The AI before and after check uses the photo read's Worker route; PHOTO_LOOK=off turns both off.
  ...(process.env.PHOTO_LOOK === 'off' ? {} : { looker: new ForgePhotoLooker() }) });
// Only "Set up DemoDev" gets the Jira configuration port (manage-configuration scope); the service checks for a Jira admin.
// towerUrl: the pages setup writes (procedures, the space home) link to the tower from the first setup on.
const setupService = () => new HandoverService({ store: kvs(), jira: new ForgeJira('user'), confluence: new ForgeConfluence('user'), jiraAdmin: new ForgeJiraAdmin(), graph: new ForgeGraph(), towerUrl });

// ---------------- Custom UI resolver ----------------
const resolver = new Resolver();
type Req = { payload: any; context: { accountId?: string; moduleKey?: string; accountType?: string; extension?: { issue?: { key?: string } } } };
// customer: a portal-side caller never gets a SmartSnagFix role, demo mode included (src/service/surfaces.ts).
const caller = (req: Req): Caller => ({ accountId: req.context.accountId ?? '', ...(isPortalCaller(req.context) ? { customer: true } : {}) });
// The portal module (customers, unlicensed people) may only reach the portal's own calls; every other name is refused.
const defineAny = resolver.define.bind(resolver);
resolver.define = ((name: string, fn: (req: Req) => unknown) =>
  defineAny(name, async (req: Req) => (mayCall(name, req.context) ? fn(req) : fail('FORBIDDEN_ROLE', 'This is not available in the portal.')))) as typeof resolver.define;
const issueKeyOf = (req: Req) => String(req.payload?.issueKey ?? req.context.extension?.issue?.key ?? '');

resolver.define('whoami', async (req: Req) => service().whoami(caller(req)));
resolver.define('setActingRole', async (req: Req) => service().setActingRole(caller(req), req.payload));
resolver.define('getPlanView', async (req: Req) => service().getPlanView(caller(req), req.payload));
resolver.define('getUnit', async (req: Req) => service().getUnit(caller(req), req.payload));
resolver.define('createSnag', async (req: Req) => service().createSnag(caller(req), req.payload));
// The web walk on a phone browser: the raise plus the photo read (the capture trigger reads crop.jpg once it lands).
resolver.define('raiseCapture', async (req: Req) => service().raiseCapture(caller(req), req.payload ?? {}));
resolver.define('getPhotoRead', async (req: Req) => service().photoRead(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('answerPhotoRead', async (req: Req) => service().answerPhotoRead(caller(req), { answer: req.payload?.answer, issueKey: issueKeyOf(req) }));
resolver.define('importPunchItems', async (req: Req) => service().importPunchItems(caller(req), { csv: req.payload?.csv, from: req.payload?.from }));
resolver.define('getSnagChain', async (req: Req) => service().getSnagChain(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('recordRca', async (req: Req) => service().recordRca(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('reviewRca', async (req: Req) => service().reviewRca(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('proposeFromProcedure', async (req: Req) => service().proposeFromProcedure(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('reviewPlan', async (req: Req) => service().reviewPlan(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('uploadPhoto', async (req: Req) => service().uploadPhoto(caller(req), req.payload));
resolver.define('getPhoto', async (req: Req) => service().getPhoto(caller(req), req.payload));
resolver.define('getClip', async (req: Req) => service().getClip(caller(req), { issueKey: String(req.payload?.issueKey ?? '') }));
resolver.define('compareRepair', async (req: Req) => service().compareRepair(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('recordStage', async (req: Req) => service().recordStage(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('witnessStage', async (req: Req) => service().witnessStage(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
// A critical step's video check: the contractor's frames and words, the engineer's visit and findings, the AI check again.
resolver.define('inspectVisit', async (req: Req) => service().inspectVisit(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('inspectVideo', async (req: Req) => service().inspectVideo(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('inspectFindings', async (req: Req) => service().inspectFindings(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('inspectRead', async (req: Req) => service().inspectRead(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('confirmCrew', async (req: Req) => service().confirmCrew(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('measureStep', async (req: Req) => service().measureStep(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('doorCodes', async (req: Req) => service().doorCodes(caller(req)));
resolver.define('setDoorCodes', async (req: Req) => service().setDoorCodes(caller(req), req.payload));
resolver.define('reviewClaim', async (req: Req) => service().reviewClaim(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('requestClose', async (req: Req) => service().requestClose(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('signAndClose', async (req: Req) => service().signAndClose(caller(req), { issueKey: issueKeyOf(req), demoOverride: req.payload?.demoOverride === true }));
resolver.define('draftPayer', async (req: Req) => service().draftPayerFor(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('reviewPayer', async (req: Req) => service().reviewPayer(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('createHandoverReport', async (req: Req) => service().createHandoverReport(caller(req), { issueKey: issueKeyOf(req) }));
// The setup checks read the project's workflow scheme (is the validator on Done?), as the signed-in user.
resolver.define('getSetup', async (req: Req) => service('user', kvs(), { jiraAdmin: new ForgeJiraAdmin() }).getSetup(caller(req)));
resolver.define('saveSetup', async (req: Req) => service().saveSetup(caller(req), req.payload));
resolver.define('setPersonaView', async (req: Req) => service().setPersonaView(caller(req), req.payload));
resolver.define('bringIntoHoldpoint', async (req: Req) => service().bringIntoHoldpoint(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('triageSnag', async (req: Req) => service().triageSnag(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('correctComebackStep', async (req: Req) => service().correctComebackStep(caller(req), { failedStep: req.payload?.failedStep, reason: req.payload?.reason, issueKey: issueKeyOf(req) }));
resolver.define('residentBrief', async (req: Req) => service().residentBrief(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('reviewTriageChange', async (req: Req) => service().reviewTriageChange(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('tenantView', async (req: Req) => service().tenantView(caller(req)));
resolver.define('tenantRaiseSnag', async (req: Req) => service().tenantRaiseSnag(caller(req), req.payload));
resolver.define('tenantAcknowledge', async (req: Req) => service().tenantAcknowledge(caller(req), req.payload));
resolver.define('tenantConfirmFixed', async (req: Req) => service().tenantConfirmFixed(caller(req), req.payload));
resolver.define('contractorQueue', async (req: Req) => service().contractorQueue(caller(req)));
resolver.define('billStatement', async (req: Req) => service().billStatement(caller(req), req.payload ?? {}));
resolver.define('getRates', async (req: Req) => service().getRates(caller(req)));
resolver.define('contractorScorecard', async (req: Req) => service().contractorScorecard(caller(req), req.payload ?? {}));
resolver.define('saveRates', async (req: Req) => service().saveRates(caller(req), req.payload ?? {}));
resolver.define('musterToday', async (req: Req) => service().musterToday(caller(req)));
resolver.define('recordMuster', async (req: Req) => service().recordMuster(caller(req), req.payload ?? {}));
resolver.define('setMusters', async (req: Req) => service().setMusters(caller(req), req.payload ?? {}));
// Crew evidence ("show the workers"): who may send or review comes from the caller's context, never the payload.
resolver.define('laborEvidence', async (req: Req) => service().laborEvidence(caller(req), req.payload ?? {}));
resolver.define('submitLaborEvidence', async (req: Req) => service().submitLaborEvidence(caller(req), req.payload ?? {}));
resolver.define('reviewLaborEvidence', async (req: Req) => service().reviewLaborEvidence(caller(req), req.payload ?? {}));
resolver.define('importRunningBill', async (req: Req) => service().importRunningBill(caller(req), req.payload ?? {}));
resolver.define('runningBills', async (req: Req) => service().runningBills(caller(req), req.payload ?? {}));
resolver.define('runningBillSheet', async (req: Req) => service().runningBillSheet(caller(req), req.payload ?? {}));
resolver.define('crewMoney', async (req: Req) => service().crewMoney(caller(req)));
resolver.define('askForProof', async (req: Req) => service().askForProof(caller(req), req.payload ?? {}));
resolver.define('getContractorList', async (req: Req) => service().getContractorList(caller(req), req.payload ?? {}));
resolver.define('sendContractorList', async (req: Req) => service().sendContractorList(caller(req), req.payload ?? {}));
resolver.define('retainage', async (req: Req) => service().retainage(caller(req)));
resolver.define('releaseRetainage', async (req: Req) => service().releaseRetainage(caller(req), req.payload ?? {}));
resolver.define('portalMoney', async (req: Req) => service('app').portalMoney(caller(req), { requestKey: portalRequestKey(req) }));
resolver.define('certifyRunningBill', async (req: Req) => service().certifyRunningBill(caller(req), req.payload ?? {}));
resolver.define('writeCertificationPage', async (req: Req) => service().writeCertificationPage(caller(req), req.payload ?? {}));
resolver.define('boqItems', async (req: Req) => service().boqItems(caller(req), req.payload ?? {}));
resolver.define('saveBoqItems', async (req: Req) => service().saveBoqItems(caller(req), req.payload ?? {}));
resolver.define('boqStatus', async (req: Req) => service().boqStatus(caller(req), req.payload ?? {}));
resolver.define('recalcBills', async (req: Req) => service().recalcBills(caller(req), req.payload ?? {}));
resolver.define('getDashboard', async (req: Req) => service().getDashboard(caller(req)));
// One call each for the tower page and the issue panel (KVS reads are billed by size); the single calls above stay.
resolver.define('getHome', async (req: Req) => service().getHome(caller(req), req.payload ?? {}));
resolver.define('getIssuePanel', async (req: Req) => {
  const store = kvs();
  const issueKey = issueKeyOf(req);
  const [panel, roomScan] = await Promise.all([service('user', store).getIssuePanel(caller(req), { issueKey }), roomScanDesk(store).getRoomScan(caller(req), { issueKey })]);
  return panel.ok ? { ...panel, data: { ...panel.data, roomScan } } : panel;
});
resolver.define('graphStatus', async (req: Req) => service().graphStatus(caller(req)));
resolver.define('syncGraph', async (req: Req) => service().syncGraph(caller(req), { from: req.payload?.from }));
resolver.define('setGraphMoney', async (req: Req) => service().setGraphMoney(caller(req), { on: (req.payload as { on?: unknown })?.on === true }));
resolver.define('agentActivity', async (req: Req) => service().agentActivity(caller(req)));
// The Agents lens: one read of the hop index, and one item's job card (src/core/hops.ts). Site team only, in the service.
resolver.define('getAgentsLens', async (req: Req) => service().getAgentsLens(caller(req)));
resolver.define('getAgentCard', async (req: Req) => service().getAgentCard(caller(req), { issueKey: issueKeyOf(req) }));
// The job card's Memory box: the item's record read back from Teamwork Graph (or built here); site team only, in the service.
resolver.define('graphMemory', async (req: Req) => service().graphMemory(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('createFlatReport', async (req: Req) => service().createFlatReport(caller(req), req.payload));
// Contractor portal (JSM customers): they can't call Jira as themselves (ECO-838). The service checks the person's
// company against the work order first, then reads the request's link with the app's rights.
const portalRequestKey = (req: Req) => String((req.context as { extension?: { request?: { key?: string } } }).extension?.request?.key ?? req.payload?.requestKey ?? '');
resolver.define('portalView', async (req: Req) => service('app').portalView(caller(req), { requestKey: portalRequestKey(req) }));
resolver.define('portalListView', async (req: Req) => service('app').portalListView(caller(req), { requestKey: portalRequestKey(req) }));
resolver.define('portalDispute', async (req: Req) => service('app').portalDispute(caller(req), { ...req.payload, requestKey: portalRequestKey(req) }));
resolver.define('portalNeedAccess', async (req: Req) => service('app').portalNeedAccess(caller(req), { ...req.payload, requestKey: portalRequestKey(req) }));
resolver.define('portalDisputePayer', async (req: Req) => service('app').portalDisputePayer(caller(req), { ...req.payload, requestKey: portalRequestKey(req) }));
resolver.define('setLane', async (req: Req) => service().setLane(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
// Severity (QA or the approver) and the back-charge ledger. Issuing a charge is the billing engineer's, checked in the service.
resolver.define('setSeverity', async (req: Req) => service().setSeverity(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('recordCureNotice', async (req: Req) => service().recordCureNotice(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('draftCharge', async (req: Req) => service().draftCharge(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('issueCharge', async (req: Req) => service().issueCharge(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('suggestChecker', async (req: Req) => service().suggestChecker(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('disputeItem', async (req: Req) => service().disputeItem(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('needAccess', async (req: Req) => service().needAccess(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('answerVisit', async (req: Req) => service().answerVisit(caller(req), req.payload ?? {}));
// Fixer network: the fixer's own request in the portal (join form, job reply), and QA's check of who joined.
resolver.define('fixerPortalView', async (req: Req) => service('app').fixerPortalView(caller(req), { requestKey: portalRequestKey(req) }));
resolver.define('fixerJoinSave', async (req: Req) => service('app').fixerJoinSave(caller(req), { ...(req.payload ?? {}), requestKey: portalRequestKey(req) }));
resolver.define('fixerJobReply', async (req: Req) => service('app').fixerJobReply(caller(req), { ...(req.payload ?? {}), requestKey: portalRequestKey(req) }));
resolver.define('fixerJobPhoto', async (req: Req) => service('app').fixerJobPhoto(caller(req), { which: String(req.payload?.which ?? ''), requestKey: portalRequestKey(req) }));
resolver.define('fixerJobDone', async (req: Req) => service('app').fixerJobDone(caller(req), { dataUrl: req.payload?.dataUrl, requestKey: portalRequestKey(req) }));
resolver.define('listFixers', async (req: Req) => service().listFixers(caller(req)));
resolver.define('decideFixer', async (req: Req) => service().decideFixer(caller(req), { fixerId: String(req.payload?.fixerId ?? ''), decision: String(req.payload?.decision ?? '') }));
resolver.define('ownerView', async (req: Req) => service('app').ownerView(caller(req), { requestKey: portalRequestKey(req) }));
resolver.define('ownerConfirm', async (req: Req) => service('app').ownerConfirm(caller(req), { ...req.payload, requestKey: portalRequestKey(req) }));
resolver.define('ownerCardPhoto', async (req: Req) => service('app').ownerCardPhoto(caller(req), { photoKey: String(req.payload?.photoKey ?? ''), requestKey: portalRequestKey(req) }));
// The owner's fixer job on their own report: the request comes from the portal page they opened, never the payload.
resolver.define('ownerAnswerVisit', async (req: Req) => service('app').ownerAnswerVisit(caller(req), { requestKey: portalRequestKey(req), answer: req.payload?.answer }));
resolver.define('ownerFixersNear', async (req: Req) => service('app').ownerFixersNear(caller(req), { requestKey: portalRequestKey(req) }));
resolver.define('ownerAskFixers', async (req: Req) => service('app').ownerAskFixers(caller(req), { requestKey: portalRequestKey(req), defect: req.payload?.defect }));
resolver.define('ownerFixerReplies', async (req: Req) => service('app').ownerFixerReplies(caller(req), { requestKey: portalRequestKey(req), jobId: String(req.payload?.jobId ?? '') }));
resolver.define('ownerPickFixer', async (req: Req) => service('app').ownerPickFixer(caller(req), { requestKey: portalRequestKey(req), jobId: String(req.payload?.jobId ?? ''), fixer: String(req.payload?.fixer ?? '') }));
// A step kept in the browser's outbox carries the request it was taken on: sent from another request's page it is
// refused as CONFLICT (kept, never recorded on the wrong job or deleted).
resolver.define('portalRecordStep', async (req: Req) => {
  const opened = (req.context as { extension?: { request?: { key?: string } } }).extension?.request?.key;
  if (otherRequest(opened, req.payload?.requestKey)) return fail('CONFLICT', OTHER_REQUEST);
  // An outbox send always names its request: one without (an older page's) is refused, never recorded on a guess.
  if (req.payload?.clientId && !req.payload?.requestKey) return fail('VALIDATION', NO_REQUEST);
  return service('app').portalRecordStep(caller(req), { ...req.payload, requestKey: portalRequestKey(req) });
});
// The resident's tap on their own report's photo, then the photo read on its punch item (checked as ownerView is).
resolver.define('ownerPinLook', async (req: Req) => service('app').ownerPinLook(caller(req), { pointX: req.payload?.pointX, pointY: req.payload?.pointY, requestKey: portalRequestKey(req) }));
resolver.define('ownerLookAnswer', async (req: Req) => service('app').ownerLookAnswer(caller(req), { answer: req.payload?.answer, requestKey: portalRequestKey(req) }));
resolver.define('portalInspectFrame', async (req: Req) => service('app').portalInspectFrame(caller(req), { dataUrl: req.payload?.dataUrl, requestKey: portalRequestKey(req) }));
resolver.define('portalInspectVideo', async (req: Req) => service('app').portalInspectVideo(caller(req), { seq: req.payload?.seq, frames: req.payload?.frames, transcript: req.payload?.transcript, requestKey: portalRequestKey(req) }));
resolver.define('portalLaborEvidence', async (req: Req) => service('app').portalLaborEvidence(caller(req), { ...(req.payload ?? {}), requestKey: portalRequestKey(req) }));
resolver.define('draftLocalRules', async (req: Req) => service().draftLocalRules(caller(req), req.payload));
resolver.define('approveLocalRules', async (req: Req) => service().approveLocalRules(caller(req), req.payload ?? {}));
resolver.define('getScanDraft', async (req: Req) => service().getScanDraft(caller(req)));
resolver.define('clearScanDraft', async (req: Req) => service().clearScanDraft(caller(req)));
// Who can fix this, for the raise card: the same ranked list the Rovo action returns. The caller comes from the context.
resolver.define('findContractors', async (req: Req) => service().findContractors(caller(req), { trade: String(req.payload?.trade ?? ''), defect: String(req.payload?.defect ?? ''), room: req.payload?.room ? String(req.payload.room) : undefined }));
resolver.define('nearbyContractors', async (req: Req) => service().nearbyContractors(caller(req), { trade: String(req.payload?.trade ?? ''), ...(req.payload?.unitId ? { unitId: String(req.payload.unitId) } : {}), ...(req.payload?.issueKey ? { issueKey: String(req.payload.issueKey) } : {}) }));
resolver.define('sendFixerRequest', async (req: Req) => service().sendFixerRequest(caller(req), (req.payload ?? {}) as Record<string, unknown>));
resolver.define('fixerReplies', async (req: Req) => service().fixerReplies(caller(req), { jobId: String(req.payload?.jobId ?? '') }));
resolver.define('pickFixer', async (req: Req) => service().pickFixer(caller(req), { jobId: String(req.payload?.jobId ?? ''), fixer: String(req.payload?.fixer ?? '') }));
resolver.define('fixersNear', async (req: Req) => service().fixersNear(caller(req), { trade: req.payload?.trade }));
resolver.define('checkFixerWork', async (req: Req) => service().checkFixerWork(caller(req), { issueKey: req.payload?.issueKey, looksDone: req.payload?.looksDone }));
resolver.define('tenantNext', async (req: Req) => service().tenantNext(caller(req), { ref: req.payload?.ref }));
resolver.define('ownerNextForUnit', async (req: Req) => service().ownerNextForUnit(caller(req), { unitId: req.payload?.unitId }));
resolver.define('sendItemJob', async (req: Req) => service().sendItemJob(caller(req), { issueKey: issueKeyOf(req), fixer: req.payload?.fixer }));
resolver.define('itemFixerJob', async (req: Req) => service().itemFixerJob(caller(req), { issueKey: issueKeyOf(req) }));
// Materials for this repair: the card reads the draft; only a person pressing "Send to purchasing" creates the Jira item.
resolver.define('getMaterials', async (req: Req) => service().getMaterials(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('sendMaterialRequest', async (req: Req) => service().sendMaterialRequest(caller(req), { issueKey: issueKeyOf(req), items: req.payload?.items }));
// Materials phase 2: every decision is a person in the panel; the role comes from the caller, checked in the service.
resolver.define('requestExtraMaterials', async (req: Req) => service().requestExtraMaterials(caller(req), { issueKey: issueKeyOf(req), items: req.payload?.items, reason: req.payload?.reason, note: req.payload?.note }));
resolver.define('reviewMaterialRequest', async (req: Req) => service().reviewMaterialRequest(caller(req), { issueKey: issueKeyOf(req), decision: req.payload?.decision, extraId: req.payload?.extraId, reason: req.payload?.reason, demoOverride: req.payload?.demoOverride === true }));
resolver.define('issueMaterials', async (req: Req) => service().issueMaterials(caller(req), { issueKey: issueKeyOf(req), name: req.payload?.name, unit: req.payload?.unit, qty: req.payload?.qty }));
resolver.define('confirmMaterialReceipt', async (req: Req) => service().confirmMaterialReceipt(caller(req), { issueKey: issueKeyOf(req), slipId: req.payload?.slipId, demoOverride: req.payload?.demoOverride === true }));
resolver.define('returnMaterials', async (req: Req) => service().returnMaterials(caller(req), { issueKey: issueKeyOf(req), name: req.payload?.name, unit: req.payload?.unit, qty: req.payload?.qty }));
resolver.define('decideRecovery', async (req: Req) => service().decideRecovery(caller(req), { ...(req.payload ?? {}), issueKey: issueKeyOf(req), demoOverride: req.payload?.demoOverride === true }));
resolver.define('getStock', async (req: Req) => service().getStock(caller(req)));
resolver.define('getMaterialsPolicy', async (req: Req) => service().getMaterialsPolicy(caller(req)));
resolver.define('draftMaterialsPolicy', async (req: Req) => service().draftMaterialsPolicy(caller(req)));
resolver.define('keepProcedures', async (req: Req) => service().keepProceduresNow(caller(req)));
resolver.define('procedurePage', async (req: Req) => service().procedurePage(caller(req), { pageId: req.payload?.pageId ?? (req.context.extension as { content?: { id?: string } } | undefined)?.content?.id }));
resolver.define('getProcedureChanges', async (req: Req) => service().getProcedureChanges(caller(req)));
resolver.define('decideProcedureChange', async (req: Req) => service().decideProcedureChange(caller(req), { id: req.payload?.id, decision: req.payload?.decision, demoOverride: req.payload?.demoOverride === true }));
resolver.define('approveMaterialsPolicy', async (req: Req) => service().approveMaterialsPolicy(caller(req), { demoOverride: req.payload?.demoOverride === true }));
resolver.define('portalConfirmReceipt', async (req: Req) => service('app').portalConfirmReceipt(caller(req), { requestKey: portalRequestKey(req), slipId: String(req.payload?.slipId ?? ''), demoOverride: req.payload?.demoOverride === true }));
resolver.define('seedDemo', async (req: Req) => service().seedDemo(caller(req), req.payload));
resolver.define('setupDemoDev', async (req: Req) => setupService().setupDemoDev(caller(req), req.payload ?? {}));
resolver.define('resetDemo', async (req: Req) => service().resetDemo(caller(req), req.payload ?? {}));
// Demo mode, Jira admin only (checked in the service): one item, HL-10, put into each state the demo video films.
resolver.define('videoStory', async (req: Req) => service().videoStory(caller(req), req.payload ?? {}));
// Your own property: each call checks for a Jira admin on the server. The UI runs them in order with a progress bar.
const property = () => {
  const ps = new PropertySetup({ store: kvs(), jira: new ForgeJira('user'), confluence: new ForgeConfluence('user') });
  ps.publish = () => service().publishUnits();
  return ps;
};
// The property book: Confluence pages written and read as the user (writes and Apply check for a Jira admin).
const book = () => {
  const b = new PropertyBook({ store: kvs(), jira: new ForgeJira('user'), confluence: new ForgeConfluence('user') });
  b.publish = () => service().publishUnits();
  return b;
};
resolver.define('writePropertyBook', async (req: Req) => book().writeBook(caller(req)));
resolver.define('checkPropertyBook', async (req: Req) => book().checkBook(caller(req)));
resolver.define('applyBookChanges', async (req: Req) => book().applyBookChanges(caller(req), { pageId: req.payload?.pageId, version: req.payload?.version, decisions: req.payload?.decisions }));
resolver.define('readPropertyBook', async (req: Req) => book().readBook(caller(req), { unit: req.payload?.unit, room: req.payload?.room }));
resolver.define('propertySummary', async (req: Req) => property().summary(caller(req)));
resolver.define('createProperty', async (req: Req) => property().createProperty(caller(req), req.payload));
resolver.define('setupWorkspace', async (req: Req) => setupService().setupDemoDev(caller(req), { ...(req.payload ?? {}), withDemo: false }));
resolver.define('createStarterProcedures', async (req: Req) => property().createStarterProcedures(caller(req)));
resolver.define('saveContractor', async (req: Req) => property().saveContractor(caller(req), req.payload?.contractor, req.payload?.previousCompany));
resolver.define('deleteContractor', async (req: Req) => property().deleteContractor(caller(req), req.payload));
resolver.define('clearProperty', async (req: Req) => property().clearProperty(caller(req), req.payload));
resolver.define('saveOwners', async (req: Req) => property().saveOwners(caller(req), req.payload));
resolver.define('getLayoutDraft', async (req: Req) => property().getLayoutDraft(caller(req)));
resolver.define('clearLayoutDraft', async (req: Req) => property().clearLayoutDraft(caller(req)));
resolver.define('savePlanImage', async (req: Req) => property().savePlanImage(caller(req), req.payload));
resolver.define('removePlanImage', async (req: Req) => property().removePlanImage(caller(req), req.payload));
resolver.define('getPlanImage', async (req: Req) => service().getPlanImage(caller(req), req.payload));
resolver.define('rejectQuickFix', async (req: Req) => service().rejectQuickFix(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('setNotice', async (req: Req) => service().setNotice(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
// Re-check (QA or a witness, from the Forge context) and the triage field cases: the account always comes from the context.
resolver.define('recheckItem', async (req: Req) => service().recheckItem(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('recheckNoAccess', async (req: Req) => service().recheckNoAccess(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('getQaWalk', async (req: Req) => service().getQaWalk(caller(req), req.payload));
resolver.define('markWalkPoint', async (req: Req) => service().markWalkPoint(caller(req), req.payload));
resolver.define('walkFail', async (req: Req) => service().walkFail(caller(req), req.payload));
resolver.define('finishQaWalk', async (req: Req) => service().finishQaWalk(caller(req), req.payload));
resolver.define('raiseDamage', async (req: Req) => service().raiseDamage(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('disputePayer', async (req: Req) => service().disputePayer(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('decideDispute', async (req: Req) => service().decideDispute(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('markDuplicate', async (req: Req) => service().markDuplicate(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('moveOptions', async (req: Req) => service().moveOptions(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('moveItem', async (req: Req) => service().moveItem(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
// Connect WhatsApp (Settings): Jira admins only, checked in the service. The secret is returned once, on generate.
resolver.define('whatsappSetup', async (req: Req) => whatsappDesk('user').whatsappSetup(caller(req)));
resolver.define('whatsappGenerateSecret', async (req: Req) => whatsappDesk('user').whatsappGenerateSecret(caller(req)));
// Room in 3D (step 1): big uploads arrive in parts (Forge's invoke request limit is 500 KB); the service checks the
// caller's role and the punch item on every call. The 3D file is attached to the work item as the user.
const roomScanDesk = (store = kvs()) => new RoomScanDesk({ store, jira: new ForgeJira('user'), confluence: new ForgeConfluence('user'), // Video → 3D uses a paid outside model (fal), so it is off unless the site turns it on: forge variables set ROOM_SCAN_VIDEO on
  scanner: process.env.ROOM_SCAN_VIDEO === 'on' ? new ForgeRoomScanner() : undefined });
resolver.define('getRoomScan', async (req: Req) => roomScanDesk().getRoomScan(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('roomScanPart', async (req: Req) => roomScanDesk().roomScanPart(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('startRoomScan', async (req: Req) => roomScanDesk().startRoomScan(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('roomScanStatus', async (req: Req) => roomScanDesk().roomScanStatus(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('saveRoomScanFile', async (req: Req) => roomScanDesk().saveRoomScanFile(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('getRoomScanModel', async (req: Req) => roomScanDesk().getRoomScanModel(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('getRoomScanLayout', async (req: Req) => roomScanDesk().getRoomScanLayout(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('setRoomScanPin', async (req: Req) => roomScanDesk().setRoomScanPin(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));
resolver.define('getVpSummary', async (req: Req) => service().getVpSummary(caller(req), { project: req.payload?.project ? String(req.payload.project) : undefined }));
resolver.define('getItemTrail', async (req: Req) => service().getItemTrail(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('getItemReplay', async (req: Req) => service().getItemReplay(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('getUnitItems', async (req: Req) => service().getUnitItems(caller(req), { unitId: String(req.payload?.unitId ?? '') }));
resolver.define('portalReplay', async (req: Req) => service('app').portalReplay(caller(req), { requestKey: portalRequestKey(req) }));
resolver.define('portalPhoto', async (req: Req) => service('app').portalPhoto(caller(req), { photoKey: String(req.payload?.photoKey ?? ''), requestKey: portalRequestKey(req) }));
resolver.define('writeVpReport', async (req: Req) => service().writeVpReport(caller(req)));
resolver.define('getItemThread', async (req: Req) => service().getItemThread(caller(req), { issueKey: issueKeyOf(req) }));
resolver.define('waitingFor', async (req: Req) => service().waitingFor(caller(req), { issueKey: issueKeyOf(req) }));
// The legal agent (src/service/legalDesk.ts, legalSurfaces.ts): site staff only, checked in the desk. Not portal calls.
resolver.define('getLegal', async (req: Req) => service().getLegal(caller(req)));
resolver.define('legalAcknowledge', async (req: Req) => service().legalAcknowledge(caller(req), { flagId: req.payload?.flagId, reason: req.payload?.reason, demoOverride: req.payload?.demoOverride === true }));
resolver.define('draftSiteRules', async (req: Req) => service().draftSiteRules(caller(req), { kind: req.payload?.kind }));
resolver.define('pinSiteRules', async (req: Req) => service().pinSiteRules(caller(req), { pageId: req.payload?.pageId, demoOverride: req.payload?.demoOverride === true }));
resolver.define('writeLegalRegister', async (req: Req) => service().writeLegalRegister(caller(req)));
resolver.define('assignContractor', async (req: Req) => service().assignContractor(caller(req), { ...req.payload, issueKey: issueKeyOf(req) }));

export const handler = resolver.getDefinitions();

// ---------------- Jira workflow validator ----------------
export const validateClose = async (args: { issue?: { key?: string } }) => service('app').validateClose(String(args?.issue?.key ?? ''));
// jira:issueContext dynamicProperties: the item's status lozenge on the collapsed SmartSnagFix entry (one storage read, no Jira call).
export const contextStatusProps = async (p: { extension?: { issue?: { key?: string } } }) => {
  const key = String(p?.extension?.issue?.key ?? '');
  return contextStatus(key ? await new KvsStore().getSnag(key).catch(() => undefined) : undefined);
};

// ---------------- Rovo actions (manifest key `action`) ----------------
type ActionPayload = Record<string, unknown> & { context?: { jira?: { issueKey?: unknown } } };
/** The action's service, keyed by its payload (one per invocation), so out() records the hop on the same read cache. */
const actionServices = new WeakMap<ActionPayload, HandoverService>();
const actService = (p: ActionPayload) => actionServices.get(p) ?? (actionServices.set(p, service()), actionServices.get(p)!);
type ActionContext = { principal?: { accountId?: string }; accountId?: string } | undefined;
const actionCaller = (ctx: ActionContext): Caller => ({ accountId: ctx?.principal?.accountId ?? ctx?.accountId ?? '' });
const KEY_RE = /^[A-Z][A-Z0-9]+-\d+$/;
/** Inputs come from the model and can be wrong: prefer a valid input key, else the issue in view. */
function actionIssueKey(p: ActionPayload): string {
  // "hl 3", "HL3" and "HL_3" are HL-3: the model sometimes passes the key as the person typed it.
  const fromInput = String(p.issueKey ?? '').trim().toUpperCase().replace(/^([A-Z][A-Z0-9]*?)[\s_-]*(\d+)$/, '$1-$2');
  if (KEY_RE.test(fromInput)) return fromInput;
  const fromCtx = String(p.context?.jira?.issueKey ?? '').toUpperCase();
  return KEY_RE.test(fromCtx) ? fromCtx : fromInput;
}
/**
 * Every action result passes here: it is returned as-is (doc 06) and recorded for the Agent activity view. The caller
 * is the context's accountId. Recording never changes what Rovo gets back. t0: Date.now() as the first argument, read
 * before the awaited call beside it, so the row says how long the action took.
 */
async function out<T>(t0: number, action: string, p: ActionPayload, ctx: ActionContext, r: Result<T>): Promise<Result<T>> {
  const key = actionIssueKey(p);
  // One call per payload: the next call with the same object (a retry) starts a fresh read cache.
  const svc = actionServices.get(p) ?? service('app');
  actionServices.delete(p);
  const e = activityEntry(action, KEY_RE.test(key) ? key : undefined, actionCaller(ctx).accountId, r, new Date().toISOString(), Date.now() - t0, actionInput(p));
  // The row, and the calling agent's hop on the Agents lens when the call names an item (src/core/hops.ts), on the
  // action's own store so its reads are cached. Neither changes the answer.
  await Promise.all([recordActivity(new KvsStore(), e).catch(() => undefined), Promise.resolve().then(() => svc.notePenn(e, driverOf(p.agent))).catch(() => undefined)]);
  return r;
}

export const actGetSnag = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'get-snag', p, ctx, await actService(p).getSnagChain(actionCaller(ctx), { issueKey: actionIssueKey(p) }));
export const actFindProcedure = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'find-procedure', p, ctx, await actService(p).findProcedureFor(actionCaller(ctx), { query: String(p.query ?? ''), discipline: p.discipline ? String(p.discipline) : undefined }));
export const actGetProcedure = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'get-procedure', p, ctx, await actService(p).getProcedureFor(actionCaller(ctx), { pageId: String(p.pageId ?? '') }));
export const actSaveProposal = async (p: ActionPayload, ctx: ActionContext) =>
  out(Date.now(), 'save-proposal', p, ctx,
    await actService(p).saveProposal(actionCaller(ctx), {
      issueKey: actionIssueKey(p),
      pageId: String(p.pageId ?? ''),
      stepIds: String(p.stepIds ?? ''),
      causeClass: String(p.causeClass ?? ''),
      causeNote: String(p.causeNote ?? ''),
    }),
  );
export const actFindContractors = async (p: ActionPayload, ctx: ActionContext) => {
  const t0 = Date.now();
  const r = await actService(p).findContractors(actionCaller(ctx), { trade: String(p.trade ?? ''), defect: String(p.defect ?? ''), room: p.room ? String(p.room) : undefined, zip: p.zip ? String(p.zip) : undefined, ...(KEY_RE.test(actionIssueKey(p)) ? { issueKey: actionIssueKey(p) } : {}) });
  // A caller with no SmartSnagFix role gets links only, and leaves nothing in this site's storage (no activity row).
  return r.ok && r.data.publicOnly ? r : out(t0, 'find-contractors', p, ctx, r);
};
// Drafts only (the lines, cited, and who supplies them). It never writes to Jira; a person sends it from the panel.
export const actDraftMaterialRequest = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'draft-material-request', p, ctx, await actService(p).draftMaterialRequest(actionCaller(ctx), { issueKey: actionIssueKey(p) }));
// Read only, both: Rovo explains the materials on a punch item and reads the company's policy. It decides nothing.
export const actExplainMaterials = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'explain-materials', p, ctx, await actService(p).explainMaterials(actionCaller(ctx), { issueKey: actionIssueKey(p) }));
export const actMaterialsPolicy = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'materials-policy', p, ctx, await actService(p).getMaterialsPolicy(actionCaller(ctx)));
export const actDraftLocalRules = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'draft-local-rules', p, ctx, await actService(p).draftLocalRules(actionCaller(ctx), { country: String(p.country ?? '') }));
// Rovo read a drawing: a draft of unit types and rooms. Admin only, from the context's accountId; nothing is applied.
export const actProposeLayouts = async (p: ActionPayload, ctx: ActionContext) =>
  out(Date.now(), 'propose-layouts', p, ctx, await property().proposeLayouts(actionCaller(ctx), { types: String(p.types ?? ''), notes: p.notes === undefined ? undefined : String(p.notes) }));
// Read only, as the asking user: pages they cannot read are left out. The caller comes from the context, never an input.
export const actReadPropertyBook = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'read-property-book', p, ctx, await book().readBook(actionCaller(ctx), { unit: p.unit, room: p.room }));
// Resident requests: the brief is read only; a proposal is a draft QA accepts field by field (never the proposer).
// Optional key, as list-claims: only the model's explicit input picks one request. Blank lists the triage queue.
export const actResidentBrief = async (p: ActionPayload, ctx: ActionContext) =>
  out<unknown>(Date.now(), 'resident-brief', p, ctx, String(p.issueKey ?? '').trim() ? await actService(p).residentBrief(actionCaller(ctx), { issueKey: actionIssueKey(p) }) : await actService(p).triageQueue(actionCaller(ctx)));
export const actProposeTriageChange = async (p: ActionPayload, ctx: ActionContext) =>
  out(Date.now(), 'propose-triage-change', p, ctx, await actService(p).proposeTriageChange(actionCaller(ctx), { issueKey: actionIssueKey(p), field: p.field, value: p.value, reason: p.reason }));
// Procedure change from comebacks: rules group the comebacks (read only); a proposal is a draft a different approver signs.
export const actComebackPatterns = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'comeback-patterns', p, ctx, await actService(p).comebackPatterns(actionCaller(ctx), { procedure: String(p.procedure ?? '') }));
// Read only: comebacks per contractor and trade across every building, from the same records SmartSnagFix pushes to Teamwork Graph.
export const actGraphPatterns = async (p: ActionPayload, ctx: ActionContext) =>
  out(Date.now(), 'graph-patterns', p, ctx, await actService(p).graphPatterns(actionCaller(ctx), { trade: p.trade ? String(p.trade) : undefined, contractor: p.contractor ? String(p.contractor) : undefined, topic: p.topic ? String(p.topic) : undefined }));
// The procedure keeper on request: each procedure page's status lozenge, property and comment, from the field.
export const actKeepProcedures = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'keep-procedures', p, ctx, await actService(p).keepProceduresNow(actionCaller(ctx)));
// Read only: one item's memory (decisions and what each agent said), read back from its Teamwork Graph record.
export const actGraphMemory = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'graph-memory', p, ctx, await actService(p).graphMemory(actionCaller(ctx), { issueKey: actionIssueKey(p) }));
export const actProposeProcedureChange = async (p: ActionPayload, ctx: ActionContext) =>
  out(Date.now(), 'propose-procedure-change', p, ctx, await actService(p).proposeProcedureChange(actionCaller(ctx), { kind: p.kind, procedureId: p.procedureId, stepName: p.stepName, evidence: p.evidence, limit: p.limit, to: p.to, comebackKeys: p.comebackKeys, reading: p.reading }));
// Fixer network: send one job to the nearest approved fixers (CREATE, confirmed), read their replies, record the pick.
export const actSendFixerRequest = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'send-fixer-request', p, ctx, await actService(p).sendFixerRequest(actionCaller(ctx), { trade: p.trade, zip: p.zip, defect: p.defect, area: p.area, answers: p.answers, photoRead: p.photoRead, issueKey: p.issueKey }));
export const actFixerReplies = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'fixer-replies', p, ctx, await actService(p).fixerReplies(actionCaller(ctx), { jobId: p.jobId ? String(p.jobId) : undefined }));
export const actPickFixer = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'pick-fixer', p, ctx, await actService(p).pickFixer(actionCaller(ctx), { jobId: p.jobId ? String(p.jobId) : undefined, fixer: String(p.fixer ?? '') }));
export const actWalkAnswers = async (p: ActionPayload, ctx: ActionContext) =>
  out(Date.now(), 'walk-answers', p, ctx, await actService(p).walkAnswers(actionCaller(ctx), { issueKey: actionIssueKey(p), spot: p.spot, extent: p.extent, wetOrHazard: p.wetOrHazard, trade: p.trade, sameAs: p.sameAs, photoRead: p.photoRead, qa: p.qa }));
// Read only: the VP's numbers and what is out of line, each line with its items. The caller's role comes from the context.
export const actVpBrief = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'vp-brief', p, ctx, await actService(p).vpBrief(actionCaller(ctx), { contractor: p.contractor ? String(p.contractor) : undefined }));
// Read only: one item's decisions from its audit log; who may read it comes from the caller's role and company.
// Read only: the phone capture's stored photo read (Gemma on Workers AI), for Rovo to explain. Rovo never sees the image.
export const actPhotoRead = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'photo-read', p, ctx, await actService(p).photoRead(actionCaller(ctx), { issueKey: actionIssueKey(p) }));
export const actItemThread = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'item-thread', p, ctx, await actService(p).getItemThread(actionCaller(ctx), { issueKey: actionIssueKey(p) }));
export const actExplainBlock = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'explain-block', p, ctx, await actService(p).explainBlock(actionCaller(ctx), { issueKey: actionIssueKey(p), agent: p.agent }));
export const actOpenScreen = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'open-screen', p, ctx, await actService(p).openScreen(actionCaller(ctx), { screen: p.screen, issueKey: p.issueKey ? actionIssueKey(p) : '', unit: p.unit, floor: p.floor, agent: p.agent, contractor: p.contractor, step: p.step }));
// Optional key: only the model's explicit input picks one item. Blank lists every item waiting on an engineer.
export const actListClaims = async (p: ActionPayload, ctx: ActionContext) =>
  out(Date.now(), 'list-claims', p, ctx, await actService(p).listClaims(actionCaller(ctx), { issueKey: String(p.issueKey ?? '').trim() ? actionIssueKey(p) : undefined }));
// Read only; who may see which work order comes from the caller's role and company, never from the inputs.
// With a bill number and a work order: a summary of that running bill's certification sheet (still read only).
// A work order with a BOQ also gets its BOQ cards (done, labour billed, seen and justified, certifiable and hold).
export const actBillStatement = async (p: ActionPayload, ctx: ActionContext) => {
  const woId = String(p.woId ?? '').trim();
  const billNo = String(p.billNo ?? '').trim();
  if (woId && billNo) return out(Date.now(), 'bill-statement', p, ctx, await actService(p).certificationSummary(actionCaller(ctx), { woId, billNo }));
  return out(Date.now(), 'bill-statement', p, ctx, await actService(p).billStatement(actionCaller(ctx), { woId: woId || undefined, contractor: String(p.contractor ?? '').trim() || undefined }));
};
// Read only; the caller's role and company decide which contractors show, never the inputs.
export const actContractorScorecard = async (p: ActionPayload, ctx: ActionContext) =>
  out(Date.now(), 'contractor-scorecard', p, ctx, await actService(p).contractorScorecard(actionCaller(ctx), { contractor: String(p.contractor ?? '').trim() || undefined, woId: String(p.woId ?? '').trim() || undefined }));
// Read only, both: the rules on an item, a work order or the site with their cites, and the flags. Site staff only
// (the caller's role from the context); the agent never acknowledges or changes a value. Inputs are checked in the desk.
export const actLegalCheck = async (p: ActionPayload, ctx: ActionContext) => {
  const key = actionIssueKey(p);
  const woId = String(p.woId ?? '').trim();
  return out(Date.now(), 'legal-check', p, ctx, await actService(p).legalCheck(actionCaller(ctx), woId ? { woId } : { issueKey: KEY_RE.test(key) ? key : String(p.issueKey ?? '').trim() || undefined }));
};
export const actLegalFlags = async (p: ActionPayload, ctx: ActionContext) =>
  out(Date.now(), 'legal-flags', p, ctx, await actService(p).legalFlags(actionCaller(ctx), { tower: p.tower, floor: p.floor, woId: p.woId }));
export const actDraftPayer = async (p: ActionPayload, ctx: ActionContext) => out(Date.now(), 'draft-payer', p, ctx, await actService(p).draftPayerFor(actionCaller(ctx), { issueKey: actionIssueKey(p) }));
export const actCreateHandoverReport = async (p: ActionPayload, ctx: ActionContext) =>
  out(Date.now(), 'create-handover-report', p, ctx, await actService(p).createHandoverReport(actionCaller(ctx), { issueKey: actionIssueKey(p), spaceKey: p.spaceKey ? String(p.spaceKey) : undefined }));

// ---------- Android capture app: issues labelled handoverlens-capture become punch items ----------
type IssueEvent = { eventType?: string; issue?: { key?: string; fields?: { labels?: string[]; status?: { statusCategory?: { key?: string } } } }; atlassianId?: string; changelog?: { items?: { field?: string; fieldId?: string }[] }; comment?: { id?: string | number } };
// The photo read (Gemma on Workers AI through the chain-auditor remote). The owner can turn it off: PHOTO_LOOK=off.
// deadlineMs: the trigger runs at most 25 s (timeoutSeconds does not apply to product events); 3 s is kept for the write.
const LOOK_DEADLINE_MS = 22_000;
const lookDesk = (startedMs = Date.now()) => (process.env.PHOTO_LOOK === 'off' ? undefined : new PhotoLookDesk({ jira: new ForgeJira('app'), looker: new ForgePhotoLooker(), claim: (k, v) => new KvsStore().claimMeta(k, v, 30), release: (k) => new KvsStore().deleteMeta(k), deadlineMs: startedMs + LOOK_DEADLINE_MS,
  // shortcut: one write and no read, so the trigger stays inside its time and its KVS budget; the next Rovo action's row trims the list. Upgrade if photo reads outnumber ACTIVITY_MAX between Rovo calls.
  done: (k, l) => new KvsStore().putMeta(activityKey(l.at), lookActivity(k, l)) }));
export const captureCreated = async (event: IssueEvent) => {
  const startedMs = Date.now();
  const key = String(event?.issue?.key ?? '');
  if (!key) return;
  // A comment (avi:jira:commented:issue): the photo read's answer or a phone block, routed by its words.
  if (event.comment?.id !== undefined) {
    await commentEvent(key, String(event.comment.id), event.atlassianId ? String(event.atlassianId) : undefined);
    return;
  }
  const store = kvs();
  const svc = service('app', store);
  // A deleted work item (avi:jira:deleted:issue): a punch item in our project is forgotten; any other issue costs one settings read.
  if (event.eventType === 'avi:jira:deleted:issue') {
    const s = await store.getSettings();
    if (s.projectKey && key.startsWith(`${s.projectKey}-`) && (await svc.forgetDeleted(key, event.atlassianId ? String(event.atlassianId) : 'jira'))) console.log(`deleted in jira ${key}: forgotten`);
    return;
  }
  // Portal issues: maybe a homeowner's "Report a problem in my home" request. Event payloads don't always carry labels.
  const s = await store.getSettings();
  if (s.portal && key.startsWith(`${s.portal.projectKey}-`)) {
    const owner = await svc.ingestOwnerReport(key);
    console.log(`owner report ${key}: ${owner.ok ? (owner.data.issueKey ?? 'asked for the unit') : owner.error.code}`);
    return;
  }
  // Every issue on the site fires this: one outside the SmartSnagFix project is not ours (no more reads, no photo read).
  if (!s.projectKey || !key.startsWith(`${s.projectKey}-`)) return;
  const made = await svc.ingestCapture(key, String(event.atlassianId ?? ''));
  console.log(`capture ${key}: ${made.ok ? 'ingested' : made.error.code + ' ' + made.error.message}`);
  // Already a punch item (the photo upload is an issue update): pick up the photo if it wasn't there yet.
  if (!made.ok && made.error.code === 'INVALID_STATE') await svc.fillCapturePhoto(key);
  // An item moved out of Done or edited in plain Jira: recorded, and QA is asked to re-check it. Never moves Jira.
  if (!made.ok && made.error.code === 'INVALID_STATE') {
    const fields = (event.changelog?.items ?? []).map((i) => String(i.fieldId ?? i.field ?? '').toLowerCase());
    const seen = await svc.jiraUpdated(key, { category: event.issue?.fields?.status?.statusCategory?.key, by: String(event.atlassianId ?? ''), fields });
    if (seen !== 'none') console.log(`jira update ${key}: ${seen}`);
  }
  // Last, so the item is saved first: the read starts once crop.jpg (or the frame) is attached. It never throws.
  await lookDesk(startedMs)?.onCapture(key);
};

// ---------- Teamwork Graph connector: a site admin connects SmartSnagFix in Atlassian Administration ----------
// The connection id is all we keep (no form, no credentials: the data source is this app's own storage).
type ConnectionChange = { action?: 'CREATED' | 'UPDATED' | 'DELETED'; name?: string; connectionId?: string };
export const twgConnectionChange = async (req: ConnectionChange) => {
  try {
    const store = new KvsStore();
    if (req?.action === 'DELETED') await store.deleteMeta(CONNECTION_KEY);
    else if (req?.connectionId) {
      await store.putMeta(CONNECTION_KEY, { connectionId: String(req.connectionId), name: String(req.name ?? '').slice(0, 100), at: new Date().toISOString() });
      // First push, as the app (the trigger has no user): what fits in one call; the daily job pushes the rest.
      if (req.action === 'CREATED') await service('app').syncGraphAsApp().catch(() => undefined);
    }
    return { success: true, message: `Connection ${String(req?.action ?? '').toLowerCase()} handled.` };
  } catch {
    return { success: false, message: 'Connection change failed.' };
  }
};

// ---------- comments: the photo read's answers, and the phone app for crews and residents ----------
// The author is read from the comment as the app (src/service/phone.ts); the event only says which comment to read.
async function commentEvent(key: string, id: string, atlassianId?: string) {
  const jira = new ForgeJira('app');
  const look = lookDesk();
  const phone = new PhoneDesk({ store: kvs(), jira, confluence: new ForgeConfluence('app'), appPageUrl });
  const route = await routeComment({ jira, look: look ? (k, c) => look.onComment(k, c) : undefined, tally: (k, text) => service('app').noteTally(k, text), phone: async (ev) => {
    const r = await phone.phoneComment(ev);
    // Only the outcome reaches the log: never the words, a photo or an account.
    if (r.done !== 'ignored') console.log(`phone ${key}: ${r.done}`);
  } }, { issueKey: key, commentId: id, atlassianId });
  return route;
}

// ---------- WhatsApp webtrigger (signed by the holdpoint-whatsapp Worker) ----------
export { whatsappHook } from './forge/whatsapp';

// ---------- daily overdue nudge (scheduled trigger) ----------
export const dailyNudge = async () => {
  const r = await service('app').nudgeOverdue();
  console.log(`daily nudge: ${r.nudged} overdue item(s)`);
  // The procedure keeper: each procedure page's status and comment, from the field, once a day.
  const k = await service('app').keepProcedures().catch((e) => ({ error: String(e) }));
  console.log(`procedure keeper: ${JSON.stringify(k).slice(0, 300)}`);
};
