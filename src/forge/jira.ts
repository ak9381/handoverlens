import api, { route } from '@forge/api';
import type { Jira, JiraAdmin } from '../service/ports';
import { WAITING_PROP, type WaitingProp } from '../core/notify';
import { CROP_FILE } from '../core/look';

const adf = (text: string) => ({
  type: 'doc',
  version: 1,
  content: text.split('\n').map((line) => (line ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph', content: [] })),
});

/**
 * Who a call runs as. 'user' (resolvers, Rovo actions): the user's own Jira permissions apply, and a refusal
 * (401/403) is returned as it is, never retried with the app's wider rights. 'app': only where there is no
 * user at all (the workflow validator, background jobs).
 */
export type CallMode = 'user' | 'app';

export function jiraCall(mode: CallMode) {
  return (path: ReturnType<typeof route>, init?: Parameters<ReturnType<typeof api.asApp>['requestJira']>[1]) =>
    mode === 'user' ? api.asUser().requestJira(path, init) : api.asApp().requestJira(path, init);
}

export class ForgeJira implements Jira {
  private call: ReturnType<typeof jiraCall>;
  constructor(mode: CallMode = 'user') {
    this.call = jiraCall(mode);
  }

  async createIssues(projectKey: string, issueTypeName: string, items: { summary: string; description: string; labels?: string[] }[]) {
    const keys: string[] = [];
    for (let i = 0; i < items.length; i += 50) {
      const res = await this.call(route`/rest/api/3/issue/bulk`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          issueUpdates: items.slice(i, i + 50).map((it) => ({
            fields: { project: { key: projectKey }, issuetype: { name: issueTypeName }, summary: it.summary, description: adf(it.description), labels: ['smartsnagfix', ...(it.labels ?? [])] },
          })),
        }),
      });
      const body = (await res.json()) as { issues?: { key: string }[]; errors?: unknown[] };
      if (!res.ok || !body.issues || body.issues.length === 0) throw new Error(`Jira create failed (${res.status}): ${JSON.stringify(body.errors ?? body).slice(0, 300)}`);
      keys.push(...body.issues.map((x) => x.key));
    }
    return keys;
  }

  async removeLabel(issueKey: string, label: string) {
    const r = await this.call(route`/rest/api/3/issue/${issueKey}`, {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ update: { labels: [{ remove: label }] } }),
    });
    if (!r.ok) throw new Error(`Jira label change failed (${r.status})`);
  }

  async findIssueByLabel(projectKey: string, label: string) {
    if (!/^[a-z0-9-]{1,64}$/.test(label)) return undefined;
    const res = await this.call(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jql: `project = "${projectKey}" AND labels = "${label}" ORDER BY created ASC`, fields: ['summary'], maxResults: 1 }),
    });
    if (!res.ok) throw new Error(`Jira search failed (${res.status})`);
    return ((await res.json()) as { issues?: { key: string }[] }).issues?.[0]?.key;
  }

  async findIssuesBySummary(projectKey: string, summaries: string[]) {
    // The app's own label narrows it; the newest 100 cover a seed batch made a moment ago.
    const res = await this.call(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jql: `project = "${projectKey}" AND labels = smartsnagfix ORDER BY created DESC`, fields: ['summary'], maxResults: 100 }),
    });
    if (!res.ok) throw new Error(`Jira search failed (${res.status})`);
    const body = (await res.json()) as { issues?: { key: string; fields?: { summary?: string } }[] };
    const want = new Set(summaries);
    const out: Record<string, string> = {};
    for (const i of body.issues ?? []) if (i.fields?.summary && want.has(i.fields.summary) && !out[i.fields.summary]) out[i.fields.summary] = i.key;
    return out;
  }

  /**
   * Bulk fetch (read:jira-work), 100 keys a call. As the app, always: a key hidden from the user must never look deleted.
   * Jira leaves out issues it cannot find; a moved issue comes back under its new key and a retriable failure is listed
   * by id, so a chunk where the counts do not add up is skipped (nothing in it is called deleted).
   */
  async missingIssues(keys: string[]) {
    const out: string[] = [];
    for (let i = 0; i < keys.length; i += 100) {
      const chunk = keys.slice(i, i + 100);
      const res = await api.asApp().requestJira(route`/rest/api/3/issue/bulkfetch`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ issueIdsOrKeys: chunk, fields: ['summary'] }),
      });
      if (!res.ok) throw new Error(`Jira bulk fetch failed (${res.status})`);
      const body = (await res.json()) as { issues?: { key: string }[]; issueErrors?: unknown[] };
      const found = new Set((body.issues ?? []).map((x) => x.key));
      const missing = chunk.filter((k) => !found.has(k));
      if (!(body.issueErrors ?? []).length && missing.length === chunk.length - (body.issues ?? []).length) out.push(...missing);
    }
    return out;
  }

  async raisePortalRequest(portal: { serviceDeskId: string; requestTypeId: string }, punchKey: string, summary: string, description: string) {
    const r = await this.call(route`/rest/servicedeskapi/request`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ serviceDeskId: portal.serviceDeskId, requestTypeId: portal.requestTypeId, requestFieldValues: { summary, description } }),
    });
    if (!r.ok) throw new Error(`Portal request failed (${r.status})`);
    const key = ((await r.json()) as { issueKey: string }).issueKey;
    if (!punchKey) return key;
    const l = await this.call(route`/rest/api/3/issueLink`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: { name: 'Relates' }, inwardIssue: { key }, outwardIssue: { key: punchKey } }),
    });
    if (!l.ok) throw new Error(`Portal link failed (${l.status})`);
    return key;
  }

  async readCapture(issueKey: string) {
    const r = await this.call(route`/rest/api/3/issue/${issueKey}?fields=labels,attachment,summary,description&properties=handoverlens.capture`, { headers: { Accept: 'application/json' } });
    if (!r.ok) return undefined;
    const b = (await r.json()) as { fields?: { labels?: string[]; attachment?: { id: string; mimeType: string; size: number; filename?: string }[]; summary?: string; description?: unknown }; properties?: Record<string, unknown> };
    // The raise photo is the image attachment only. The phone's short clip (video only, under 5 MB) is never read:
    // it stays a Jira attachment, linked from the panel as evidence.
    const small = (a: { mimeType: string; size: number }) => /^image\/(jpeg|png|webp)$/.test(a.mimeType) && a.size <= 170_000;
    // The phone's crop around the pin (crop.jpg) is for the photo read only, never the raise photo.
    const img = (b.fields?.attachment || []).find((a) => small(a) && a.filename !== CROP_FILE);
    const crop = (b.fields?.attachment || []).find((a) => small(a) && a.filename === CROP_FILE && a.mimeType === 'image/jpeg');
    const vid = (b.fields?.attachment || []).find((a) => a.mimeType === 'video/mp4' && a.size <= 5 * 1024 * 1024);
    const dataUrl = async (f?: { id: string; mimeType: string }) => {
      if (!f) return undefined;
      const a = await this.call(route`/rest/api/3/attachment/content/${f.id}`, { headers: { Accept: '*/*' } });
      return a.ok ? `data:${f.mimeType};base64,${Buffer.from(await a.arrayBuffer()).toString('base64')}` : undefined;
    };
    const [photoDataUrl, cropDataUrl] = await Promise.all([dataUrl(img), dataUrl(crop)]);
    return { labels: b.fields?.labels || [], capture: b.properties?.['handoverlens.capture'], photoDataUrl, summary: b.fields?.summary ?? '', text: adfText(b.fields?.description).trim(), ...(vid ? { clip: { id: String(vid.id), fileName: vid.filename || 'clip.mp4' } } : {}), ...(cropDataUrl ? { cropDataUrl } : {}) };
  }

  /** API v2 gives the body as plain text (the phone's SSF1 line as the customer wrote it); ADF is flattened if it comes back. */
  async readComment(issueKey: string, commentId: string) {
    const r = await this.call(route`/rest/api/2/issue/${issueKey}/comment/${commentId}`, { headers: { Accept: 'application/json' } });
    if (!r.ok) return undefined;
    const b = (await r.json()) as { body?: unknown; author?: { accountId?: string; accountType?: string } };
    return { text: (typeof b.body === 'string' ? b.body : adfText(b.body)).trim(), ...(b.author?.accountId ? { author: b.author.accountId } : {}), ...(b.author?.accountType ? { authorType: b.author.accountType } : {}) };
  }

  async readPortalRequest(requestKey: string) {
    const r = await this.call(route`/rest/servicedeskapi/request/${requestKey}`, { headers: { Accept: 'application/json' } });
    if (!r.ok) return undefined;
    const b = (await r.json()) as { requestTypeId?: string; reporter?: { accountId?: string; emailAddress?: string }; requestFieldValues?: { fieldId: string; value?: unknown }[] };
    const field = (id: string) => b.requestFieldValues?.find((f) => f.fieldId === id)?.value;
    const text = (v: unknown) => (typeof v === 'string' ? v : '');
    const cap = await this.readCapture(requestKey);
    return {
      requestTypeId: String(b.requestTypeId ?? ''),
      reporterAccountId: String(b.reporter?.accountId ?? ''),
      ...(b.reporter?.emailAddress ? { reporterEmail: b.reporter.emailAddress.toLowerCase() } : {}),
      summary: text(field('summary')),
      description: text(field('description')),
      ...(cap?.photoDataUrl ? { photoDataUrl: cap.photoDataUrl } : {}),
    };
  }
  async commentOnRequest(requestKey: string, body: string) {
    const r = await this.call(route`/rest/servicedeskapi/request/${requestKey}/comment`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ body, public: true }),
    });
    if (!r.ok) throw new Error(`Portal comment failed (${r.status})`);
  }
  /** ADF: one paragraph, a mention node per account, then the sentence. Always as the app (portal events have no Jira user). */
  async commentOnIssue(issueKey: string, text: string, mentions: string[]) {
    const content = [...mentions.flatMap((id) => [{ type: 'mention', attrs: { id } }, { type: 'text', text: ' ' }]), { type: 'text', text }];
    const r = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content }] } }),
    });
    if (!r.ok) throw new Error(`Comment failed (${r.status})`);
  }
  async setProjectProperty(projectKey: string, propertyKey: string, value: unknown) {
    // The app's own published data: written with the app's rights (only setup and seeding call this, after their checks).
    const r = await jiraCall('app')(route`/rest/api/3/project/${projectKey}/properties/${propertyKey}`, { method: 'PUT', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
    if (!r.ok) throw new Error(`Project property failed (${r.status})`);
  }
  async ensurePortalCustomer(serviceDeskId: string, email: string) {
    const json = { Accept: 'application/json', 'Content-Type': 'application/json' };
    // New people get a portal-only customer account; people who already have an Atlassian account are found by email.
    let accountId: string | undefined;
    const c = await jiraCall('app')(route`/rest/servicedeskapi/customer`, { method: 'POST', headers: json, body: JSON.stringify({ email, displayName: email.split('@')[0] }) });
    if (c.ok) accountId = ((await c.json()) as { accountId?: string }).accountId;
    else {
      const f = await jiraCall('app')(route`/rest/api/3/user/search?query=${email}`, { headers: { Accept: 'application/json' } });
      if (f.ok) accountId = ((await f.json()) as { accountId: string }[])[0]?.accountId;
    }
    if (!accountId) return undefined;
    await jiraCall('app')(route`/rest/servicedeskapi/servicedesk/${serviceDeskId}/customer`, { method: 'POST', headers: { ...json, 'X-ExperimentalApi': 'opt-in' }, body: JSON.stringify({ accountIds: [accountId] }) });
    return accountId;
  }
  async addRequestParticipants(requestKey: string, accountIds: string[]) {
    if (!accountIds.length) return;
    const r = await jiraCall('app')(route`/rest/servicedeskapi/request/${requestKey}/participant`, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ accountIds }) });
    if (!r.ok) throw new Error(`Participants failed (${r.status})`);
  }
  async linkIssues(a: string, b: string) {
    const l = await this.call(route`/rest/api/3/issueLink`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: { name: 'Relates' }, inwardIssue: { key: a }, outwardIssue: { key: b } }),
    });
    if (!l.ok) throw new Error(`Link failed (${l.status})`);
  }
  async linkedPunchItem(requestKey: string, projectKey: string) {
    const r = await this.call(route`/rest/api/3/issue/${requestKey}?fields=issuelinks`, { headers: { Accept: 'application/json' } });
    if (!r.ok) return undefined;
    const b = (await r.json()) as { fields?: { issuelinks?: { inwardIssue?: { key: string }; outwardIssue?: { key: string } }[] } };
    const keys = (b.fields?.issuelinks || []).flatMap((l) => [l.inwardIssue?.key, l.outwardIssue?.key]).filter((k): k is string => !!k);
    return keys.find((k) => k.startsWith(`${projectKey}-`));
  }

  async setIssueProperty(issueKey: string, propertyKey: string, value: unknown) {
    const r = await this.call(route`/rest/api/3/issue/${issueKey}/properties/${propertyKey}`, { method: 'PUT', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
    if (!r.ok) throw new Error(`Jira property write failed (${r.status})`);
  }

  async setWaitingProperty(issueKey: string, value: WaitingProp | null) {
    const path = route`/rest/api/3/issue/${issueKey}/properties/${WAITING_PROP}`;
    const r = value
      ? await jiraCall('app')(path, { method: 'PUT', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(value) })
      : await jiraCall('app')(path, { method: 'DELETE' });
    // A delete of a property that is not there is already done.
    if (!r.ok && !(value === null && r.status === 404)) throw new Error(`Waiting property failed (${r.status})`);
  }

  async updateIssue(issueKey: string, summary: string, description: string) {
    const r = await this.call(route`/rest/api/3/issue/${issueKey}`, {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { summary, description: adf(description) } }),
    });
    if (!r.ok) throw new Error(`Jira update failed (${r.status})`);
    // Items seeded before the rename carry the old app label; swap it. A separate call, so a screen without labels
    // never costs the summary and description their update.
    await this.call(route`/rest/api/3/issue/${issueKey}`, {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ update: { labels: [{ remove: 'handoverlens' }, { add: 'smartsnagfix' }] } }),
    }).catch(() => undefined);
  }

  async transition(issueKey: string, toCategory: 'new' | 'indeterminate' | 'done') {
    const res = await this.call(route`/rest/api/3/issue/${issueKey}/transitions`, { headers: { Accept: 'application/json' } });
    if (!res.ok) return false;
    const body = (await res.json()) as { transitions: { id: string; to: { statusCategory: { key: string } } }[] };
    const t = body.transitions.find((x) => x.to?.statusCategory?.key === toCategory);
    if (!t) return false;
    const post = await this.call(route`/rest/api/3/issue/${issueKey}/transitions`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ transition: { id: t.id } }),
    });
    return post.ok;
  }

  async checkProject(projectKey: string) {
    const res = await this.call(route`/rest/api/3/project/${projectKey}`, { headers: { Accept: 'application/json' } });
    if (!res.ok) return { ok: false, issueTypes: [] as string[] };
    const p = (await res.json()) as { style?: string; issueTypes?: { name: string }[] };
    return { ok: true, style: p.style, issueTypes: (p.issueTypes || []).map((t) => t.name) };
  }

  /** GET /rest/api/3/user/groups (read:jira-user), as the app: the caller's own context never decides it. */
  async inGroup(accountId: string, group: string) {
    try {
      const r = await api.asApp().requestJira(route`/rest/api/3/user/groups?accountId=${accountId}`, { headers: JSON_HEADERS });
      if (!r.ok) return false;
      return ((await r.json()) as { name?: string }[]).some((g) => g.name === group);
    } catch {
      return false;
    }
  }

  /** GET /rest/api/3/group/member (manage:jira-configuration), as the app, people only, up to 1,000. */
  async groupMembers(group: string) {
    const out: string[] = [];
    for (let at = 0; at < 1000; at += 50) {
      const r = await api.asApp().requestJira(route`/rest/api/3/group/member?groupname=${group}&startAt=${at}&maxResults=50`, { headers: JSON_HEADERS });
      if (r.status === 404) return undefined;
      if (!r.ok) throw new Error(`Jira group members failed (${r.status})`);
      const b = (await r.json()) as { values?: { accountId?: string; accountType?: string }[]; isLast?: boolean };
      out.push(...(b.values ?? []).filter((u) => u.accountId && u.accountType === 'atlassian').map((u) => u.accountId!));
      if (b.isLast !== false) break;
    }
    return out;
  }

  async isAdmin() {
    // Always as the user: the question is what this person may do, not the app.
    const r = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, { headers: { Accept: 'application/json' } });
    if (!r.ok) return false;
    const b = (await r.json()) as { permissions?: { ADMINISTER?: { havePermission?: boolean } } };
    return b.permissions?.ADMINISTER?.havePermission === true;
  }

  /**
   * Room in 3D: multipart upload (field "file", X-Atlassian-Token: no-check, per Jira's REST docs). The form is turned
   * into bytes with its boundary header first, the same way @forge/api's own sendEmail sends multipart, so nothing
   * depends on Forge's fetch accepting a FormData body.
   */
  async addAttachment(issueKey: string, fileName: string, bytes: Uint8Array, mimeType: string) {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(bytes)], { type: mimeType }), fileName);
    const packed = new Response(form);
    const contentType = packed.headers.get('content-type');
    if (!contentType) throw new Error('Could not build the upload.');
    const r = await this.call(route`/rest/api/3/issue/${issueKey}/attachments`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': contentType, 'X-Atlassian-Token': 'no-check' },
      body: await packed.arrayBuffer(),
    });
    if (r.status === 413) throw new Error('Jira refused the file as too large.');
    if (!r.ok) throw new Error(`Jira attachment failed (${r.status})`);
    const id = ((await r.json()) as { id?: string }[])[0]?.id;
    if (!id) throw new Error('Jira did not return the attachment.');
    return { id: String(id) };
  }

  async readAttachment(attachmentId: string) {
    const r = await this.call(route`/rest/api/3/attachment/content/${attachmentId}?redirect=false`, { headers: { Accept: '*/*' } });
    return r.ok ? new Uint8Array(await r.arrayBuffer()) : undefined;
  }

  async getIssueProperty(issueKey: string, propertyKey: string) {
    const r = await this.call(route`/rest/api/3/issue/${issueKey}/properties/${propertyKey}`, { headers: { Accept: 'application/json' } });
    if (r.status === 404) return undefined;
    if (!r.ok) throw new Error(`Jira property read failed (${r.status})`);
    return ((await r.json()) as { value?: unknown }).value;
  }

  async listAttachments(issueKey: string) {
    const r = await this.call(route`/rest/api/3/issue/${issueKey}?fields=attachment`, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(`Jira attachment list failed (${r.status})`);
    const b = (await r.json()) as { fields?: { attachment?: { id: string | number; filename?: string; size?: number; mimeType?: string; author?: { accountId?: string } }[] } };
    return (b.fields?.attachment ?? []).map((a) => ({
      id: String(a.id), fileName: String(a.filename ?? ''), size: Number(a.size ?? 0), mimeType: String(a.mimeType ?? ''), ...(a.author?.accountId ? { author: a.author.accountId } : {}),
    }));
  }

  /** Always as the app: the person whose write changed the chain may have no edit permission in the service project. */
  async setDescription(issueKey: string, text: string, folded?: string) {
    const doc = adf(text);
    // shortcut: the installed phone app reads the card from the description, so it stays there under a closed fold;
    // move it to an issue property once the phone reads one.
    if (folded) (doc.content as unknown[]).push({ type: 'expand', attrs: { title: 'For the SmartSnagFix phone app' }, content: adf(folded).content });
    const r = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}?notifyUsers=false`, {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { description: doc } }),
    });
    if (!r.ok) throw new Error(`Description update failed (${r.status})`);
  }

  private site?: Promise<string>;
  /** Asked once per instance (one invocation): one explain-block asked serverInfo three times. */
  siteUrl(): Promise<string> {
    this.site ??= api.asApp().requestJira(route`/rest/api/3/serverInfo`, { headers: { Accept: 'application/json' } }).then(async (res) => ((await res.json()) as { baseUrl?: string }).baseUrl ?? '');
    this.site.catch(() => (this.site = undefined));
    return this.site;
  }
}

type Cat = 'TODO' | 'IN_PROGRESS' | 'DONE';
const CAT: Record<string, Cat> = { new: 'TODO', indeterminate: 'IN_PROGRESS', done: 'DONE' };
const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

/**
 * Jira configuration for "Set up DemoDev" only. Always as the user: an admin's own rights, never the app's.
 * Payloads follow the bulk workflow API (POST /rest/api/3/workflows/create), proven by hand on the dev site 8 Dec 2026.
 */
export class ForgeJiraAdmin implements JiraAdmin {
  private call = jiraCall('user');

  async project(key: string) {
    const r = await this.call(route`/rest/api/3/project/${key}`, { headers: JSON_HEADERS });
    if (r.status === 404) return undefined;
    if (!r.ok) throw new Error(`Jira project read failed (${r.status})`);
    const p = (await r.json()) as { id: string; issueTypes?: { id: string; name: string }[] };
    return { id: String(p.id), issueTypes: (p.issueTypes || []).map((t) => ({ id: String(t.id), name: t.name })) };
  }

  async createProject(key: string, name: string, leadAccountId: string) {
    const r = await this.call(route`/rest/api/3/project`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ key, name, projectTypeKey: 'software', projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic', leadAccountId, assigneeType: 'UNASSIGNED' }),
    });
    if (!r.ok) throw new Error(`Jira project create failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
  }

  async statuses(projectKey: string, issueTypeName: string) {
    const r = await this.call(route`/rest/api/3/project/${projectKey}/statuses`, { headers: JSON_HEADERS });
    if (!r.ok) throw new Error(`Jira statuses read failed (${r.status})`);
    const types = (await r.json()) as { name: string; statuses: { id: string; name: string; statusCategory?: { key?: string } }[] }[];
    const t = types.find((x) => x.name === issueTypeName) ?? types[0];
    return (t?.statuses || []).map((st) => ({ id: String(st.id), name: st.name, category: CAT[st.statusCategory?.key ?? 'new'] ?? 'TODO' }));
  }

  async validatorRuleId(projectId: string, issueTypeId: string) {
    const r = await this.call(route`/rest/api/3/workflows/capabilities?projectId=${projectId}&issueTypeId=${issueTypeId}`, { headers: JSON_HEADERS });
    if (!r.ok) return undefined;
    const b = (await r.json()) as { forgeRules?: { id: string; ruleKey: string }[] };
    return (b.forgeRules || []).find((x) => x.ruleKey === 'forge:expression-validator' && x.id.endsWith('/static/hl-chain-signed'))?.id;
  }

  async schemeName(projectId: string) {
    const r = await this.call(route`/rest/api/3/workflowscheme/project?projectId=${projectId}`, { headers: JSON_HEADERS });
    if (!r.ok) return undefined;
    const b = (await r.json()) as { values?: { workflowScheme?: { name?: string } }[] };
    return b.values?.[0]?.workflowScheme?.name;
  }

  async ensureGatedScheme(schemeName: string, workflowName: string, statuses: { id: string; name: string; category: Cat }[], validatorRuleId: string) {
    const existing = await this.call(route`/rest/api/3/workflowscheme?maxResults=50`, { headers: JSON_HEADERS });
    if (existing.ok) {
      const found = ((await existing.json()) as { values?: { id: number; name: string }[] }).values?.find((x) => x.name === schemeName);
      if (found) return String(found.id);
    }
    const ref = (i: number) => `s${i}`;
    const validator = { ruleKey: 'forge:expression-validator', parameters: { key: validatorRuleId, config: '{}', id: crypto.randomUUID(), disabled: 'false', tag: '' } };
    const tr = (id: string, name: string, type: 'INITIAL' | 'GLOBAL', to: string, validators: unknown[] = []) => ({ id, name, type, toStatusReference: to, links: [], actions: [], validators, triggers: [], properties: {} });
    const first = Math.max(0, statuses.findIndex((st) => st.category === 'TODO'));
    const payload = {
      scope: { type: 'GLOBAL' },
      statuses: statuses.map((st, i) => ({ id: st.id, name: st.name, statusCategory: st.category, statusReference: ref(i) })),
      workflows: [
        {
          name: workflowName,
          description: 'Done is refused until the fix chain is complete and signed (SmartSnagFix).',
          statuses: statuses.map((_, i) => ({ statusReference: ref(i), properties: {} })),
          transitions: [
            tr('1', 'Create', 'INITIAL', ref(first)),
            ...statuses.map((st, i) => tr(String(11 + i * 10), st.name, 'GLOBAL', ref(i), st.category === 'DONE' ? [validator] : [])),
          ],
        },
      ],
    };
    const wf = await this.call(route`/rest/api/3/workflows/create`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(payload) });
    // A rerun after a half-finished setup finds the workflow already there; the scheme below reuses it by name.
    if (!wf.ok && wf.status !== 409 && !/already exists/i.test(await wf.text())) throw new Error(`Workflow create failed (${wf.status})`);
    const sc = await this.call(route`/rest/api/3/workflowscheme`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ name: schemeName, description: 'Done needs a complete, signed fix chain (SmartSnagFix).', defaultWorkflow: workflowName, issueTypeMappings: {} }),
    });
    if (!sc.ok) throw new Error(`Workflow scheme create failed (${sc.status})`);
    return String(((await sc.json()) as { id: number }).id);
  }

  async ensurePortal(key: string, name: string, leadAccountId: string) {
    const desks = async () => {
      const r = await this.call(route`/rest/servicedeskapi/servicedesk?limit=100`, { headers: JSON_HEADERS });
      if (!r.ok) return undefined; // no JSM on this site
      return ((await r.json()) as { values?: { id: string; projectKey: string }[] }).values ?? [];
    };
    let list = await desks();
    if (!list) return undefined;
    if (!list.find((d) => d.projectKey === key)) {
      const c = await this.call(route`/rest/api/3/project`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ key, name, projectTypeKey: 'service_desk', projectTemplateKey: 'com.atlassian.servicedesk:company-managed-general-service-project', leadAccountId, assigneeType: 'UNASSIGNED' }),
      });
      if (!c.ok) throw new Error(`Portal project create failed (${c.status})`);
      list = (await desks()) ?? [];
    }
    const desk = list.find((d) => d.projectKey === key);
    if (!desk) throw new Error('Portal created, but not readable yet');
    const rt = await this.call(route`/rest/servicedeskapi/servicedesk/${desk.id}/requesttype`, { headers: JSON_HEADERS });
    const types = rt.ok ? (((await rt.json()) as { values?: { id: string; name: string; issueTypeId?: string }[] }).values ?? []) : [];
    const pick = types.find((t) => /submit a request/i.test(t.name)) ?? types[0];
    if (!pick) throw new Error('The portal has no request types');
    // Owners report problems with their own request type, so the app can tell them from repair-step requests.
    let owner = types.find((t) => /report a problem in my home/i.test(t.name));
    if (!owner) {
      const issueTypeId = (pick.issueTypeId ?? types.find((t) => t.issueTypeId)?.issueTypeId) ?? '';
      // Creating a request type can need rights the app does not ask for; then setup says how to add it by hand.
      const c = issueTypeId
        ? await this.call(route`/rest/servicedeskapi/servicedesk/${desk.id}/requesttype`, {
            method: 'POST',
            headers: JSON_HEADERS,
            body: JSON.stringify({ issueTypeId, name: 'Report a problem in my home', description: 'Tell your builder what is wrong. Start with your unit number.', helpText: 'Your unit number, the room, what you see, and a photo if you can.' }),
          }).catch(() => undefined)
        : undefined;
      if (c?.ok) owner = (await c.json()) as { id: string; name: string };
    }
    // Materials requests for purchasing get their own request type too, so they never look like a repair request.
    let purchasing = types.find((t) => /^materials request$/i.test(t.name));
    if (!purchasing) {
      const issueTypeId = (pick.issueTypeId ?? types.find((t) => t.issueTypeId)?.issueTypeId) ?? '';
      const c = issueTypeId
        ? await this.call(route`/rest/servicedeskapi/servicedesk/${desk.id}/requesttype`, {
            method: 'POST',
            headers: JSON_HEADERS,
            body: JSON.stringify({ issueTypeId, name: 'Materials request', description: 'Materials a repair needs from purchasing, with the quantities from the procedure.', helpText: 'Raised from a punch item in SmartSnagFix. A request, not an order.' }),
          }).catch(() => undefined)
        : undefined;
      if (c?.ok) purchasing = (await c.json()) as { id: string; name: string };
    }
    // The fixer network: fixers join with their own request type, and each job goes to them as a "Fixer job" request.
    const ensureType = async (name: string, description: string, helpText: string) => {
      const found = types.find((t) => t.name.toLowerCase() === name.toLowerCase());
      if (found) return found;
      const issueTypeId = (pick.issueTypeId ?? types.find((t) => t.issueTypeId)?.issueTypeId) ?? '';
      const c = issueTypeId ? await this.call(route`/rest/servicedeskapi/servicedesk/${desk.id}/requesttype`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ issueTypeId, name, description, helpText }) }).catch(() => undefined) : undefined;
      return c?.ok ? ((await c.json()) as { id: string; name: string }) : undefined;
    };
    const fixerJoin = await ensureType('Join as a fixer', 'Local fixers: join to get job requests from homeowners near you.', 'Raise this, then fill in your trades, ZIP and license on the request.');
    const fixerJob = await ensureType('Fixer job', 'A job request from a homeowner, sent by SmartSnagFix.', 'Reply on the request with a price and your earliest date, or decline.');
    const base = await new ForgeJira('user').siteUrl();
    return { projectKey: key, serviceDeskId: String(desk.id), requestTypeId: String(pick.id), ...(owner ? { ownerRequestTypeId: String(owner.id) } : {}), ...(purchasing ? { purchasingRequestTypeId: String(purchasing.id) } : {}), ...(fixerJoin ? { fixerJoinRequestTypeId: String(fixerJoin.id) } : {}), ...(fixerJob ? { fixerJobRequestTypeId: String(fixerJob.id) } : {}), url: `${base}/servicedesk/customer/portal/${desk.id}` };
  }

  async switchScheme(projectId: string, schemeId: string) {
    const r = await this.call(route`/rest/api/3/workflowscheme/project/switch`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ projectId, targetSchemeId: schemeId, mappingsByIssueTypeOverride: [] }),
    });
    // 303 = accepted as an async task (statuses are reused, so no mappings are needed).
    if (!r.ok && r.status !== 303) throw new Error(`Workflow scheme switch failed (${r.status})`);
  }

  /** POST /rest/api/3/group (manage:jira-configuration, site admin); 400 when it exists already. */
  async ensureGroup(name: string) {
    const r = await this.call(route`/rest/api/3/group`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ name }) });
    if (r.ok) return true;
    const found = await this.call(route`/rest/api/3/group/member?groupname=${name}&maxResults=1`, { headers: JSON_HEADERS });
    return found.ok;
  }
}

/** Plain text of an Atlassian document (issue description): text nodes, one line per block. */
export function adfText(node: unknown): string {
  if (!node || typeof node !== 'object') return typeof node === 'string' ? node : '';
  const n = node as { type?: string; text?: string; content?: unknown[] };
  if (n.type === 'text') return n.text ?? '';
  if (n.type === 'hardBreak') return '\n';
  const inner = (n.content ?? []).map(adfText).join('');
  return ['paragraph', 'heading', 'listItem', 'codeBlock', 'blockquote'].includes(String(n.type)) ? `${inner}\n` : inner;
}
