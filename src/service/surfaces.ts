// Who may call what from which screen. Every Custom UI module shares one resolver function, so the module a call came
// from decides which names exist for it. The JSM portal (crews, owners, fixers: customers and unlicensed people) gets
// its own calls only; staff resolvers and the demo's role switch are refused there (audit 15 Dec, finding 1).

/** The only module customers and unlicensed people can open (manifest: unlicensedAccess). */
export const PORTAL_MODULES = new Set(['hl-portal-step']);
/** Forge's accountType for people without a Jira licence. */
const NOT_LICENSED = new Set(['customer', 'unlicensed', 'anonymous']);

/** The calls the portal UI makes (PortalStep.tsx, FixerPortal.tsx, the portal's Replay and the contractor's list). Nothing else runs there. */
export const PORTAL_CALLS = new Set([
  'portalView', 'portalDispute', 'portalNeedAccess', 'portalDisputePayer', 'portalRecordStep', 'portalInspectFrame', 'portalInspectVideo', 'portalLaborEvidence', 'portalConfirmReceipt', 'portalReplay', 'portalPhoto', 'portalMoney', 'portalListView',
  'fixerPortalView', 'fixerJoinSave', 'fixerJobReply', 'fixerJobPhoto', 'fixerJobDone',
  'ownerView', 'ownerConfirm', 'ownerPinLook', 'ownerLookAnswer', 'ownerCardPhoto',
  // The owner's own fixer job from their report (What happens next): each checks the request the owner opened.
  'ownerFixersNear', 'ownerAskFixers', 'ownerFixerReplies', 'ownerPickFixer', 'ownerAnswerVisit',
]);

export type CallContext = { moduleKey?: unknown; accountType?: unknown };

/** A portal-side caller: the portal module, or anyone Forge says has no Jira licence, whatever module they name. */
export const isPortalCaller = (ctx: CallContext | undefined): boolean => PORTAL_MODULES.has(String(ctx?.moduleKey ?? '')) || NOT_LICENSED.has(String(ctx?.accountType ?? ''));

/** True when this call may run for this context. */
export const mayCall = (name: string, ctx: CallContext | undefined): boolean => !isPortalCaller(ctx) || PORTAL_CALLS.has(name);

/** A send from the outbox taken on another portal request than the one open: it waits for its own page. */
export const otherRequest = (opened: unknown, sent: unknown): boolean => !!opened && !!sent && String(opened).toUpperCase() !== String(sent).toUpperCase();
export const OTHER_REQUEST = 'This step was taken on another request. It is sent from that request.';
export const NO_REQUEST = 'This step does not say which request it was taken on. Take it again on that request.';
