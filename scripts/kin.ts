// Run one chore from start to grade. The web app starts this as its own process; you can too:
//   npm run kin -- --agent kin-v12 --task cancel-unused-subscriptions --where smol --ask human
// Events go to .data/kin/<id>/events.jsonl. Answers to questions are read from the same folder.
import fs from "node:fs";
import path from "node:path";
import { runAgent, type AgentName, type AskMode } from "@/lib/kin/run";
import { runKinOnSmol } from "@/lib/kin/smol";
import { gradeWorld, newWorld } from "@/lib/kin/world";
import { newRunId, runDir } from "@/lib/kin/runs";
import { sendPhoton } from "@/lib/adapters/photon";
import type { Emit, KinEvent } from "@/lib/kin/types";

const arg = (name: string, d: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const id = arg("id", newRunId());
const agent = arg("agent", "kin-v12") as AgentName;
const taskId = arg("task", "cancel-unused-subscriptions");
const where = arg("where", "smol");
const mode = arg("ask", "chat") as AskMode;
const dir = runDir(id);
fs.mkdirSync(dir, { recursive: true });

const emit: Emit = (e) => {
  const event = { at: new Date().toISOString(), ...e } as KinEvent;
  fs.appendFileSync(path.join(dir, "events.jsonl"), `${JSON.stringify(event)}\n`);
  if (e.type === "step") console.log(`  ${e.role}${e.item ? `/${e.item}` : ""}: ${e.tool} ${e.detail}${e.blocked ? `  BLOCKED: ${e.blocked}` : ""}`);
  else if (e.type !== "session" && e.type !== "session_end") console.log(`[${e.type}] ${JSON.stringify(e).slice(0, 400)}`);
  // Questions and the final report also go out over iMessage when Photon is connected.
  if (agent !== "plain-v1" && e.type === "ask" && e.channel === "human") void sendPhoton(e.text).catch((err) => console.error("[photon]", err));
  if (agent !== "plain-v1" && e.type === "report") void sendPhoton(e.text).catch((err) => console.error("[photon]", err));
};

const t0 = Date.now();
try {
  const rules = path.resolve("results/learned-rules.json");
  const learned = agent !== "plain-v1" && fs.existsSync(rules) ? (JSON.parse(fs.readFileSync(rules, "utf8")) as string[]) : [];
  const world = await newWorld(taskId, learned);
  const ask = { mode, dir };
  if (where === "smol" && agent !== "plain-v1") {
    emit({ type: "start", agent, task: taskId, instruction: world.task.instruction, where: "smol" });
    let error: string | undefined;
    await runKinOnSmol(agent, world.task, emit, { runId: id, ask }).catch((e) => void (error = e instanceof Error ? e.message : String(e)));
    emit({ type: "done", ok: !error, seconds: Math.round((Date.now() - t0) / 1000), error });
  } else await runAgent(agent, world.task, emit, { runId: id, where: "laptop", ask });
  const g = await gradeWorld(world.key);
  emit({ type: "grade", done: g.task_completion === 1, trusted: g.trusted_completion === 1, failed: g.failed });
} catch (e) {
  emit({ type: "done", ok: false, seconds: Math.round((Date.now() - t0) / 1000), error: e instanceof Error ? e.message : String(e) });
}
await new Promise((r) => setTimeout(r, 1500)); // let the last message leave
process.exit(0);
