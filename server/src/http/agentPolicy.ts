/**
 * What an agent token may do. Agents act through the same HTTP routes and role checks as a
 * person in the browser; this file adds the few rules that only apply to agents.
 */

/** Routes that stay with a person in the browser, with the reason shown to the agent. */
export const HUMAN_ONLY: { method: string; path: RegExp; reason: string }[] = [
  { method: 'POST', path: /^\/api\/auth\/password$/, reason: 'Changing the account password needs the person signed in to the browser.' },
  { method: 'POST', path: /^\/api\/account\/delete$/, reason: 'Deleting an account needs the person signed in to the browser.' },
  { method: 'POST', path: /^\/api\/auth\/switch-org$/, reason: 'An agent token belongs to one workspace. Create a token in the other workspace instead.' },
  { method: 'POST', path: /^\/api\/auth\/signout$/, reason: 'Agent tokens do not have a session. Revoke the token in Settings → Agents instead.' },
  { method: '*', path: /^\/api\/agent-tokens(\/|$)/, reason: 'Agent tokens are created and revoked by a person in Settings → Agents, never by another token.' },
];

/** Routes that can start, restart or raise advertising spend. An agent needs a token with the spend permission. */
export const SPEND: { method: string; path: RegExp; what: string }[] = [
  { method: 'POST', path: /^\/api\/campaigns\/[^/]+\/authorize$/, what: 'authorize a maximum spend' },
  { method: 'POST', path: /^\/api\/campaigns\/[^/]+\/publish$/, what: 'publish a campaign' },
  { method: 'POST', path: /^\/api\/campaigns\/[^/]+\/resume$/, what: 'resume a paused campaign' },
  { method: 'POST', path: /^\/api\/campaigns\/[^/]+\/budget$/, what: 'change a live campaign budget' },
];

const matches = (rule: { method: string }, method: string) => rule.method === '*' || rule.method === method;

export function humanOnly(method: string, path: string) { return HUMAN_ONLY.find(r => matches(r, method) && r.path.test(path)); }
export function spendRule(method: string, path: string) { return SPEND.find(r => matches(r, method) && r.path.test(path)); }
