// One phase of a Kin run, as its own process. This is what executes inside the smol machine.
//   tsx scripts/phase.ts <dir> scout | investigate <index> | finish <chat|human>
// Reads JSON state from <dir>, appends events to <dir>/<name>.events.jsonl, writes its result next to it.
import fs from "node:fs";
import path from "node:path";
import { scout } from "@/lib/kin/kin";
import { finishRun, investigateSafely, traced, type AskMode } from "@/lib/kin/run";
import type { Emit, Finding, Task } from "@/lib/kin/types";

const [dir, phase, extra] = process.argv.slice(2);
const load = <T>(f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as T;
const name = phase === "investigate" ? `investigate-${extra}` : phase;
const emit: Emit = (e) => fs.appendFileSync(path.join(dir, `${name}.events.jsonl`), `${JSON.stringify({ at: new Date().toISOString(), ...e })}\n`);
const save = (value: unknown) => fs.writeFileSync(path.join(dir, `${name}.result.json`), JSON.stringify(value));

let error: string | undefined;
try {
  const { task, runId, agent } = load<{ task: Task; runId: string; agent: string }>("run.json");
  const tags = [agent, task.id, "smol"];
  if (phase === "scout") save(await traced(`${agent}.scout`, runId, tags, emit, () => scout(task, emit)));
  else if (phase === "investigate") {
    const s = load<Awaited<ReturnType<typeof scout>>>("scout.result.json");
    const item = s.items[Number(extra)];
    save(await traced(`${agent}.investigate ${item.name}`, runId, tags, emit, () => investigateSafely(task, item, s, emit)));
  } else if (phase === "finish") {
    const s = load<Awaited<ReturnType<typeof scout>>>("scout.result.json");
    const findings = load<Finding[]>("findings.json");
    await traced(`${agent}.finish`, runId, tags, emit, () => finishRun(task, s, findings, emit, { mode: extra as AskMode, dir }));
    save({ ok: true });
  } else throw new Error(`unknown phase ${phase}`);
} catch (e) {
  error = e instanceof Error ? (e.stack ?? e.message) : String(e);
}
fs.writeFileSync(path.join(dir, `${name}.exit.json`), JSON.stringify({ error }));
process.exit(error ? 1 : 0);
