import api, { route } from '@forge/api';
import type { Jira } from '../service/ports';

const adf = (text: string) => ({
  type: 'doc',
  version: 1,
  content: text.split('\n').map((line) => (line ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph', content: [] })),
});

async function asUserThenApp(path: ReturnType<typeof route>, init?: Parameters<ReturnType<typeof api.asApp>['requestJira']>[1]) {
  try {
    const r = await api.asUser().requestJira(path, init);
    if (r.status !== 401 && r.status !== 403) return r;
  } catch {
    /* no user context (validator, automation) */
  }
  return api.asApp().requestJira(path, init);
}

export class ForgeJira implements Jira {
  async createIssues(projectKey: string, issueTypeName: string, items: { summary: string; description: string }[]) {
    const keys: string[] = [];
    for (let i = 0; i < items.length; i += 50) {
      const res = await asUserThenApp(route`/rest/api/3/issue/bulk`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          issueUpdates: items.slice(i, i + 50).map((it) => ({
            fields: { project: { key: projectKey }, issuetype: { name: issueTypeName }, summary: it.summary, description: adf(it.description), labels: ['handoverlens'] },
          })),
        }),
      });
      const body = (await res.json()) as { issues?: { key: string }[]; errors?: unknown[] };
      if (!res.ok || !body.issues || body.issues.length === 0) throw new Error(`Jira create failed (${res.status}): ${JSON.stringify(body.errors ?? body).slice(0, 300)}`);
      keys.push(...body.issues.map((x) => x.key));
    }
    return keys;
  }

  async transition(issueKey: string, toCategory: 'indeterminate' | 'done') {
    const res = await asUserThenApp(route`/rest/api/3/issue/${issueKey}/transitions`, { headers: { Accept: 'application/json' } });
    if (!res.ok) return false;
    const body = (await res.json()) as { transitions: { id: string; to: { statusCategory: { key: string } } }[] };
    const t = body.transitions.find((x) => x.to?.statusCategory?.key === toCategory);
    if (!t) return false;
    const post = await asUserThenApp(route`/rest/api/3/issue/${issueKey}/transitions`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ transition: { id: t.id } }),
    });
    return post.ok;
  }

  async checkProject(projectKey: string) {
    const res = await asUserThenApp(route`/rest/api/3/project/${projectKey}`, { headers: { Accept: 'application/json' } });
    if (!res.ok) return { ok: false, issueTypes: [] as string[] };
    const p = (await res.json()) as { style?: string; issueTypes?: { name: string }[] };
    return { ok: true, style: p.style, issueTypes: (p.issueTypes || []).map((t) => t.name) };
  }

  async siteUrl() {
    const res = await api.asApp().requestJira(route`/rest/api/3/serverInfo`, { headers: { Accept: 'application/json' } });
    const body = (await res.json()) as { baseUrl?: string };
    return body.baseUrl ?? '';
  }
}
