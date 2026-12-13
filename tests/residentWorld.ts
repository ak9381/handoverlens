// A small property with an owner list, starter procedures, a property book and the JSM portal, for resident requests.
import { PropertySetup } from '../src/service/propertySetup';
import { PropertyBook } from '../src/service/propertyBook';
import { makeService } from './helpers';

export const admin = { accountId: 'akash' };
export const owner = { accountId: 'owner-1' };
export const PAT = 'pat@example.test';

export async function residentWorld() {
  const m = makeService();
  const ps = new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence });
  await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'building', floors: 2, unitsPerFloor: 2, rooms: ['Kitchen', 'Bath'] }, handoverDate: '2026-10-01' });
  await ps.saveContractor(admin, { company: 'Lone Star', trades: ['plumbing', 'architectural'], area: { kind: 'all' }, emails: [] });
  await ps.saveOwners(admin, { owners: [{ unitId: 'A-02-201', email: PAT }] });
  await m.store.putSettings({ ...(await m.store.getSettings()), projectKey: 'HL', spaceKey: 'MC', demoMode: true, portal: { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', ownerRequestTypeId: '321', url: 'u' } });
  await ps.createStarterProcedures(admin);
  await new PropertyBook({ store: m.store, jira: m.jira, confluence: m.confluence }).writeBook(admin);
  let n = 0;
  /** Files one portal request ("Report a problem in my home") and runs the rules on it. Returns the punch item key. */
  const file = async (r: { email?: string; summary: string; description?: string; photo?: boolean }) => {
    const key = `DCP-${++n}`;
    m.jira.ownerRequests.set(key, { requestTypeId: '321', reporterAccountId: owner.accountId, ...(r.email ? { reporterEmail: r.email } : {}), summary: r.summary, description: r.description ?? '', ...(r.photo ? { photoDataUrl: `data:image/jpeg;base64,${btoa('owner-photo')}` } : {}) });
    const made = await m.svc.ingestOwnerReport(key);
    if (!made.ok || !made.data.issueKey) throw new Error(`not ingested: ${JSON.stringify(made)}`);
    return made.data.issueKey;
  };
  return { ...m, ps, file };
}
