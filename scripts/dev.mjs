// Runs the API (tsx watch) and the Vite dev server together. Ctrl+C stops both.
import { spawn } from 'node:child_process';

const apiPort = process.env.PORT ?? '8787';
const webPort = process.env.WEB_PORT ?? '5173';
const env = { ...process.env, PORT: apiPort, API_PORT: apiPort, WEB_PORT: webPort, PUBLIC_URL: process.env.PUBLIC_URL ?? `http://localhost:${webPort}` };
const run = (name, args) => {
  const p = spawn('npx', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const tag = (d) => d.toString().split('\n').filter(Boolean).map(l => `[${name}] ${l}`).join('\n') + '\n';
  p.stdout.on('data', d => process.stdout.write(tag(d)));
  p.stderr.on('data', d => process.stderr.write(tag(d)));
  p.on('exit', code => { console.log(`[${name}] exited ${code}`); shutdown(); });
  return p;
};
const procs = [run('api', ['tsx', 'watch', 'server/src/index.ts']), run('web', ['vite', '--config', 'web/vite.config.ts', '--port', webPort, '--strictPort'])];
let down = false;
function shutdown() { if (down) return; down = true; for (const p of procs) p.kill('SIGTERM'); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
console.log(`CommerceForge dev: open http://localhost:${webPort} (API on ${apiPort})`);
