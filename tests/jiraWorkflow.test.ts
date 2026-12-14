// The three-status punch item workflow: the exact Jira calls setup makes, with the app's existing scopes only.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sent: { path: string; method: string; body?: unknown }[] = [];
let replies: Record<string, { status: number; body: unknown }> = {};

vi.mock('@forge/api', () => {
  const route = (strings: TemplateStringsArray, ...vals: unknown[]) => strings.reduce((a, s, i) => a + s + (i < vals.length ? String(vals[i]) : ''), '');
  const requestJira = async (path: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? 'GET';
    sent.push({ path, method, ...(init?.body ? { body: JSON.parse(init.body) } : {}) });
    const r = replies[`${method} ${path.split('?')[0]}`] ?? { status: 200, body: {} };
    return { ok: r.status < 300, status: r.status, json: async () => r.body, text: async () => JSON.stringify(r.body) };
  };
  return { route, default: { asUser: () => ({ requestJira }), asApp: () => ({ requestJira }) } };
});

import { ForgeJiraAdmin } from '../src/forge/jira';

const keep = [
  { id: '1', name: 'Open', category: 'TODO' as const },
  { id: '3', name: 'In Progress', category: 'IN_PROGRESS' as const },
  { id: '10002', name: 'Done', category: 'DONE' as const },
];

beforeEach(() => {
  sent.length = 0;
  replies = {};
});

describe('punch item workflow calls', () => {
  it('reuses the site Open status, and creates a global one only when there is none', async () => {
    replies['GET /rest/api/3/statuses/search'] = { status: 200, body: { values: [{ id: '1', name: 'Open', scope: { type: 'GLOBAL' } }] } };
    expect(await new ForgeJiraAdmin().ensureStatus('Open', 'TODO')).toEqual({ id: '1', name: 'Open', category: 'TODO' });
    expect(sent.map((x) => `${x.method} ${x.path}`)).toEqual(['GET /rest/api/3/statuses/search?searchString=Open&statusCategory=TODO']);
    sent.length = 0;
    replies['GET /rest/api/3/statuses/search'] = { status: 200, body: { values: [{ id: '77', name: 'Open', scope: { type: 'PROJECT' } }] } };
    replies['POST /rest/api/3/statuses'] = { status: 200, body: [{ id: '10100', name: 'Open' }] };
    expect((await new ForgeJiraAdmin().ensureStatus('Open', 'TODO')).id).toBe('10100');
    expect(sent[1]).toMatchObject({ method: 'POST', path: '/rest/api/3/statuses', body: { scope: { type: 'GLOBAL' }, statuses: [{ name: 'Open', statusCategory: 'TODO' }] } });
  });

  it('the workflow has only the three statuses and the validator on every transition into Done', async () => {
    replies['GET /rest/api/3/workflowscheme'] = { status: 200, body: { values: [] } };
    replies['POST /rest/api/3/workflowscheme'] = { status: 201, body: { id: 10500 } };
    expect(await new ForgeJiraAdmin().ensureGatedScheme('SKY: SmartSnagFix punch items', 'SmartSnagFix punch items (SKY)', keep, 'rule-id')).toBe('10500');
    const wf = sent.find((x) => x.path === '/rest/api/3/workflows/create')!.body as {
      statuses: { id: string; statusReference: string }[];
      workflows: { transitions: { type: string; toStatusReference: string; validators: { parameters: { key: string } }[] }[] }[];
    };
    expect(wf.statuses.map((x) => x.id)).toEqual(['1', '3', '10002']);
    const done = wf.statuses.find((x) => x.id === '10002')!.statusReference;
    const open = wf.statuses.find((x) => x.id === '1')!.statusReference;
    const trs = wf.workflows[0].transitions;
    expect(trs.find((t) => t.type === 'INITIAL')?.toStatusReference).toBe(open);
    const intoDone = trs.filter((t) => t.toStatusReference === done);
    expect(intoDone.length).toBeGreaterThan(0);
    for (const t of intoDone) expect(t.validators.map((v) => v.parameters.key)).toEqual(['rule-id']);
    for (const t of trs.filter((x) => x.toStatusReference !== done)) expect(t.validators).toEqual([]);
  });

  it('an existing scheme of that name is reused: nothing is created twice', async () => {
    replies['GET /rest/api/3/workflowscheme'] = { status: 200, body: { values: [{ id: 10500, name: 'SKY: SmartSnagFix punch items' }] } };
    expect(await new ForgeJiraAdmin().ensureGatedScheme('SKY: SmartSnagFix punch items', 'w', keep, 'rule-id')).toBe('10500');
    expect(sent.map((x) => x.method)).toEqual(['GET']);
  });

  it('the switch moves items out of dropped statuses to the kept status of the same category', async () => {
    replies['GET /rest/api/3/project/10300/statuses'] = {
      status: 200,
      body: [
        { id: '10002', statuses: [{ id: '10032', statusCategory: { key: 'new' } }, { id: '10033', statusCategory: { key: 'new' } }, { id: '3', statusCategory: { key: 'indeterminate' } }, { id: '10002', statusCategory: { key: 'done' } }] },
        { id: '10003', statuses: [{ id: '3', statusCategory: { key: 'indeterminate' } }] },
      ],
    };
    replies['POST /rest/api/3/workflowscheme/project/switch'] = { status: 303, body: {} };
    await new ForgeJiraAdmin().switchScheme('10300', '10500', keep);
    expect(sent.at(-1)).toEqual({
      path: '/rest/api/3/workflowscheme/project/switch',
      method: 'POST',
      body: { projectId: '10300', targetSchemeId: '10500', mappingsByIssueTypeOverride: [{ issueTypeId: '10002', statusMappings: [{ oldStatusId: '10032', newStatusId: '1' }, { oldStatusId: '10033', newStatusId: '1' }] }] },
    });
  });
});
