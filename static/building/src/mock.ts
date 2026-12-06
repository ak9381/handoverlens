// Local mock backend: the real HandoverService with in-memory Jira, Confluence and storage.
import { HandoverService } from '@app/service/service';
import { FakeConfluence, FakeJira, MemoryStore } from '@app/service/memory';

export async function createMock() {
  const store = new MemoryStore();
  const jira = new FakeJira('HL');
  const confluence = new FakeConfluence();
  const svc = new HandoverService({ store, jira, confluence });
  jira.validator = (k) => svc.validateClose(k);
  const me = { accountId: 'local-demo-user' };
  await svc.seedDemo(me, {});
  const role = new URLSearchParams(location.search).get('role');
  if (role) await svc.setActingRole(me, { role: role as any });
  const S = svc as any;
  const map: Record<string, (p: any) => Promise<any>> = {
    whoami: () => svc.whoami(me),
    setActingRole: (p) => svc.setActingRole(me, p),
    getPlanView: (p) => svc.getPlanView(me, p),
    getUnit: (p) => svc.getUnit(me, p),
    createSnag: (p) => svc.createSnag(me, p),
    getSnagChain: (p) => svc.getSnagChain(me, p),
    recordRca: (p) => svc.recordRca(me, p),
    reviewRca: (p) => svc.reviewRca(me, p),
    proposeFromProcedure: (p) => svc.proposeFromProcedure(me, p),
    reviewPlan: (p) => svc.reviewPlan(me, p),
    uploadPhoto: (p) => svc.uploadPhoto(me, p),
    getPhoto: (p) => svc.getPhoto(me, p),
    recordStage: (p) => svc.recordStage(me, p),
    witnessStage: (p) => svc.witnessStage(me, p),
    requestClose: (p) => svc.requestClose(me, p),
    signAndClose: (p) => svc.signAndClose(me, p),
    draftPayer: (p) => svc.draftPayerFor(me, p),
    reviewPayer: (p) => svc.reviewPayer(me, p),
    createHandoverReport: (p) => svc.createHandoverReport(me, p),
    getSetup: () => svc.getSetup(me),
    saveSetup: (p) => svc.saveSetup(me, p),
    seedDemo: (p) => svc.seedDemo(me, p),
    // agent simulation (mock only): the same action calls the Rovo agent makes
    findProcedure: (p) => svc.findProcedure(p),
    getProcedure: (p) => svc.getProcedure(p),
    saveProposal: (p) => svc.saveProposal(me, p, 'agent'),
    explainBlock: (p) => svc.explainBlock(p),
  };
  return {
    call: async (name: string, payload: any) => {
      await new Promise((r) => setTimeout(r, 60));
      const fn = map[name] ?? (S[name] ? (p: any) => S[name](me, p) : null);
      if (!fn) return { ok: false, error: { code: 'NOT_FOUND', message: `No mock for ${name}` } };
      return fn(payload);
    },
  };
}
