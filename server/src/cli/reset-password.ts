/**
 * Set a new password for an account, from the server's own terminal.
 * For the server owner when nobody can sign in. The password is typed at a hidden prompt (or piped
 * on stdin), never passed as an argument, so it stays out of shell history.
 *
 *   npm run reset-password -- you@example.com
 *   docker compose exec commerceforge node server/dist/cli/reset-password.js you@example.com
 */
import { createInterface } from 'node:readline';
import { loadConfig } from '../config.js';
import { Db } from '../db/db.js';
import { hashPassword } from '../security.js';

export async function resetPassword(db: Db, email: string, password: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (password.length < 10) return { ok: false, error: 'Use at least 10 characters.' };
  if (password.length > 200) return { ok: false, error: 'Use at most 200 characters.' };
  const user = db.get<{ id: string }>('SELECT id FROM users WHERE email = ?', email);
  if (!user) return { ok: false, error: `No account uses ${email}.` };
  db.run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(password), user.id);
  // Sign the account out everywhere: whoever had the old password loses access too.
  db.run('DELETE FROM sessions WHERE user_id = ?', user.id);
  return { ok: true };
}

function ask(question: string, hidden: boolean): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
  if (hidden && process.stdin.isTTY) {
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => { if (s.startsWith(question)) process.stdout.write(question); };
  }
  return new Promise(res => rl.question(question, a => { rl.close(); if (hidden && process.stdin.isTTY) process.stdout.write('\n'); res(a); }));
}

async function main() {
  const email = process.argv[2]?.trim();
  const cfg = loadConfig();
  const db = new Db(cfg.dbPath);
  if (!email) {
    const users = db.all<{ email: string }>('SELECT email FROM users ORDER BY created_at');
    console.error(`Usage: npm run reset-password -- <email>\nAccounts on this server (${cfg.dbPath}):\n${users.map(u => `  ${u.email}`).join('\n') || '  none'}`);
    process.exit(1);
  }
  const first = await ask('New password: ', true);
  const second = process.stdin.isTTY ? await ask('Type it again: ', true) : first;
  if (first !== second) { console.error('The two passwords differ. Nothing changed.'); process.exit(1); }
  const r = await resetPassword(db, email, first);
  db.raw.close();
  if (!r.ok) { console.error(`${r.error} Nothing changed.`); process.exit(1); }
  console.log(`Password changed for ${email}. Every session was signed out; sign in with the new password.`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) await main();
