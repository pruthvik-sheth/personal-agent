// Show a judge what the smol machine can and cannot do. Read-only: it changes nothing in the machine.
//   npm run smol-proof
import fs from "node:fs";
import { Machine } from "smolmachines";

const { id } = JSON.parse(fs.readFileSync(".data/smol.json", "utf8")) as { id: string };
const m = await Machine.connect(id, { target: "cloud" });
const js = `
const key = (n) => console.log('  ' + n.padEnd(20), (process.env[n] || '(not set)').slice(0, 16) + '...');
const go = async (name, url, headers) => { try { const r = await fetch(url, { headers, signal: AbortSignal.timeout(9000) }); console.log('  ' + name.padEnd(20), 'reached, HTTP ' + r.status); } catch (e) { console.log('  ' + name.padEnd(20), 'BLOCKED (' + (e.cause?.code || e.name) + ')'); } };
console.log('\\nInside the smol machine: ' + require('os').hostname() + ', ' + require('os').type() + ' ' + require('os').release());
console.log('\\nWhat Kin sees instead of our API keys:'); key('NOTTE_API_KEY'); key('OPENAI_API_KEY'); key('TRACEROOT_API_KEY');
(async () => { console.log('\\nWhere Kin can connect:');
await go('OpenAI (real call)', 'https://api.openai.com/v1/models', { Authorization: 'Bearer ' + process.env.OPENAI_API_KEY });
await go('Notte (real call)', 'https://api.notte.cc/profiles?page_size=1', { Authorization: 'Bearer ' + process.env.NOTTE_API_KEY });
await go('example.com', 'https://example.com'); await go('github.com', 'https://github.com'); })();`;
const r = await m.exec(["node", "-e", js], { timeout: 60 });
console.log(r.stdout || r.stderr);
