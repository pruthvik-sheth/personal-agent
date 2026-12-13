// Runs Kin inside a smol cloud machine. This file stays on the laptop.
// - The machine gets placeholders instead of API keys. smol swaps the real key in, only for the one host it belongs to.
// - Outbound traffic is limited to the hosts below.
// - Investigators run as parallel processes in the one machine. The actor runs alone, after them.
// We wanted one branch per investigator, but smol cloud refuses to branch a machine that binds credentials
// (HTTP 409, 2026-12-13), and we won't put real keys in a machine to get around that.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { Machine } from "smolmachines";
import type { Scouted } from "./kin";
import type { AskMode } from "./run";
import type { Emit, Finding, KinEvent, Task } from "./types";

const CLOUD = { target: "cloud" as const };
const STATE = path.resolve(".data/smol.json");
const KEYS = [
  { name: "kin-notte", envVar: "NOTTE_API_KEY", hosts: ["api.notte.cc"] },
  { name: "kin-openai", envVar: "OPENAI_API_KEY", hosts: ["api.openai.com"] },
  { name: "kin-traceroot", envVar: "TRACEROOT_API_KEY", hosts: ["app.traceroot.ai"] },
];
export const ALLOWED_HOSTS = ["api.notte.cc", "api.openai.com", "app.traceroot.ai", "registry.npmjs.org"];
/** Only these files go to the machine. No .env, no .data, no results. */
const CODE = ["package.json", "package-lock.json", "tsconfig.json", "lib", "scripts/phase.ts"];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type M = Awaited<ReturnType<typeof Machine.create>>;

async function sh(m: M, cmd: string, timeout = 60): Promise<string> {
  const r = await m.exec(["sh", "-c", cmd], { timeout });
  if (r.exitCode !== 0) throw new Error(`smol command failed (${r.exitCode}): ${cmd.slice(0, 80)}\n${(r.stderr || r.stdout).slice(-600)}`);
  return r.stdout;
}

async function uploadCode(m: M) {
  const tar = execFileSync("tar", ["-cf", "-", ...CODE], { maxBuffer: 64e6 });
  await m.writeFile("/tmp/code.tgz", zlib.gzipSync(tar));
  await sh(m, "mkdir -p /app && cd /app && rm -rf lib scripts && tar -xzf /tmp/code.tgz");
}

/** A warm base machine with the dependencies installed. Reused between runs. */
export async function baseMachine(log: (s: string) => void): Promise<M> {
  const saved = fs.existsSync(STATE) ? (JSON.parse(fs.readFileSync(STATE, "utf8")) as { id: string }) : undefined;
  if (saved) {
    try {
      const m = await Machine.connect(saved.id, CLOUD);
      await sh(m, "test -d /app/node_modules");
      await uploadCode(m);
      log("Using the warm smol machine");
      return m;
    } catch (e) {
      log(`The saved smol machine is gone (${e instanceof Error ? e.message.slice(0, 80) : e}), creating a new one`);
    }
  }
  log("Creating a smol cloud machine");
  const m = await Machine.create(
    {
      image: "node:24-alpine",
      resources: { cpus: 2, memoryMb: 2048, allowHosts: ALLOWED_HOSTS },
      credentials: KEYS.filter((k) => process.env[k.envVar]).map((k) => ({ ...k, value: process.env[k.envVar]! })),
      ttlSeconds: 6 * 3600,
    },
    CLOUD,
  );
  await uploadCode(m);
  log("Installing dependencies in the machine");
  await sh(m, "cd /app && npm ci --omit=optional --no-audit --no-fund --loglevel=error", 400);
  fs.mkdirSync(path.dirname(STATE), { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify({ id: m.id ?? m.name }));
  return m;
}

/** Start one phase in a machine and stream its events back until it exits. */
async function phase(m: M, dir: string, args: string[], emit: Emit, whileRunning?: () => Promise<void>): Promise<void> {
  const name = args[0] === "investigate" ? `investigate-${args[1]}` : args[0];
  const env = ["LLM_PROVIDER", "LLM_MODEL", "LLM_REASONING", "NOTTE_MAX_DURATION_MIN"].filter((k) => process.env[k]).map((k) => `${k}='${process.env[k]!.replace(/'/g, "")}'`);
  await sh(m, `cd /app && rm -f ${dir}/${name}.* && (${env.join(" ")} NOTTE_SDK_DISABLE_VERSION_CHECK=1 nohup node --import tsx scripts/phase.ts ${dir} ${args.join(" ")} > ${dir}/${name}.log 2>&1 &)`);
  let sent = 0;
  for (const end = Date.now() + 12 * 60_000; Date.now() < end; await sleep(900)) {
    const out = await sh(m, `cat ${dir}/${name}.events.jsonl 2>/dev/null; echo "@@"; cat ${dir}/${name}.exit.json 2>/dev/null || true`).catch(() => undefined);
    if (out === undefined) continue;
    const [lines, exit] = out.split("@@\n");
    const events = lines.split("\n").filter(Boolean);
    for (const line of events.slice(sent)) {
      try {
        const { at: _at, ...e } = JSON.parse(line) as KinEvent;
        emit(e as Parameters<Emit>[0]);
        sent++;
      } catch {
        break; // half-written last line: pick it up next time
      }
    }
    if (exit?.trim()) {
      const { error } = JSON.parse(exit) as { error?: string };
      if (error) throw new Error(`${name}: ${error.slice(0, 500)}`);
      return;
    }
    await whileRunning?.();
  }
  throw new Error(`${name} timed out in the machine`);
}

const readJson = async <T>(m: M, file: string) => JSON.parse((await m.readFile(file)).toString()) as T;

export async function runKinOnSmol(agent: string, task: Task, emit: Emit, opts: { runId: string; ask: { mode: AskMode; dir?: string } }): Promise<void> {
  const log = (text: string) => emit({ type: "log", text });
  const m = await baseMachine(log);
  const dir = `/tmp/kin-${opts.runId}`;
  try {
    await sh(m, `mkdir -p ${dir}`);
    await m.writeFile(`${dir}/run.json`, JSON.stringify({ task, runId: opts.runId, agent }));
    log("Kin is running inside a smol machine. It holds placeholders, not API keys.");
    await phase(m, dir, ["scout"], emit);
    const s = await readJson<Scouted>(m, `${dir}/scout.result.json`);

    emit({ type: "phase", name: "investigate", note: `${s.items.length} at the same time` });
    const findings = await Promise.all(
      s.items.map(async (_, i) => {
        await phase(m, dir, ["investigate", String(i)], emit);
        return readJson<Finding>(m, `${dir}/investigate-${i}.result.json`);
      }),
    );
    await m.writeFile(`${dir}/findings.json`, JSON.stringify(findings));

    // Answers arrive on the laptop (app or iMessage). Copy them into the machine, where Kin is waiting.
    const copied = new Set<string>();
    await phase(m, dir, ["finish", opts.ask.mode], emit, async () => {
      if (!opts.ask.dir || !fs.existsSync(opts.ask.dir)) return;
      for (const f of fs.readdirSync(opts.ask.dir).filter((x) => /^ask\d+\.json$/.test(x) && !copied.has(x))) {
        await m.writeFile(`${dir}/${f}`, fs.readFileSync(path.join(opts.ask.dir, f)));
        copied.add(f);
      }
    });
  } finally {
    // The folder holds the demo logins, so don't leave it behind.
    await sh(m, `rm -rf ${dir}`).catch(() => undefined);
  }
}
