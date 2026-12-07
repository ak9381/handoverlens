// Who could check this work? Teammates from Teamwork Graph (Preview, read-only, as the user), else people who can be
// assigned in the Jira project. Suggestions only: the server still refuses anyone who did the work.
import api, { route } from '@forge/api';
import type { People } from '../service/ports';

const idOf = (ari: string) => String(ari ?? '').split('/').pop() ?? '';

/**
 * Service and integration accounts often have accountType "atlassian" too (e.g. "config-fy26-bot", "OneAtlassian Bitbucket").
 * shortcut: name-based; a person literally named "...bot" would be hidden from suggestions (they can still be picked by hand).
 */
export const looksLikeBot = (name: string) => /(^|[\s_-])bot\d*($|[\s_-])|bitbucket|automation|integration|service account|\[app\]/i.test(name);
const isPerson = (u: { accountType?: string; active?: boolean; displayName?: string }) =>
  u.accountType === 'atlassian' && u.active !== false && !!u.displayName && !looksLikeBot(u.displayName);

async function graph(query: string, variables: Record<string, unknown>): Promise<any> {
  const r = await api.asUser().requestTeamworkGraph(query, variables);
  if (!r.ok) return undefined;
  const b = (await r.json()) as { data?: any; errors?: unknown[] };
  // Errors can come back with HTTP 200, and a missing scope comes back empty: both mean "no answer".
  return b.errors?.length ? undefined : b.data;
}

export class ForgePeople implements People {
  async teammates(accountId: string): Promise<string[]> {
    try {
      const teams = await graph(
        'query handoverlens_userTeams($userId: ID!) { atlassianUserInTeams(userId: $userId, first: 10) { edges { node { __typename ... on AtlassianTeam { id } } } } }',
        { userId: `ari:cloud:identity::user/${accountId}` },
      );
      const teamIds: string[] = (teams?.atlassianUserInTeams?.edges ?? []).map((e: any) => e?.node?.id).filter(Boolean);
      const out = new Set<string>();
      for (const teamAri of teamIds.slice(0, 5)) {
        const members = await graph('query handoverlens_teamMembers($teamAri: ID!) { atlassianTeamMembers(teamAri: $teamAri, first: 25) { edges { node { __typename ... on AtlassianUser { id } } } } }', { teamAri });
        for (const e of members?.atlassianTeamMembers?.edges ?? []) if (e?.node?.id) out.add(idOf(e.node.id));
      }
      out.delete(accountId);
      return [...out];
    } catch {
      return [];
    }
  }

  async projectPeople(projectKey: string): Promise<{ accountId: string; name: string }[]> {
    const r = await api.asUser().requestJira(route`/rest/api/3/user/assignable/search?project=${projectKey}&maxResults=50`, { headers: { Accept: 'application/json' } });
    if (!r.ok) return [];
    const list = (await r.json()) as { accountId: string; displayName: string; accountType?: string; active?: boolean }[];
    return list.filter(isPerson).map((u) => ({ accountId: u.accountId, name: u.displayName }));
  }

  async names(accountIds: string[]): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const id of accountIds.slice(0, 10)) {
      const r = await api.asUser().requestJira(route`/rest/api/3/user?accountId=${id}`, { headers: { Accept: 'application/json' } });
      if (!r.ok) continue;
      const u = (await r.json()) as { displayName?: string; accountType?: string; active?: boolean };
      // People only: no bots, apps or deactivated accounts.
      if (isPerson(u)) out[id] = u.displayName!;
    }
    return out;
  }
}
