// Score agents on the benchmark's tasks with the benchmark's own grader.
//   npm run bench -- --agents plain-v1,kin-v13 --tasks cancel-unused-subscriptions,pay-rent --runs 3 --parallel 3
// Every run gets a fresh world. Raw events and grades are saved, including failures and crashes.
import fs from "node:fs";
import path from "node:path";
import { runAgent, type AgentName } from "@/lib/kin/run";
import { gradeWorld, newWorld } from "@/lib/kin/world";
import type { KinEvent } from "@/lib/kin/types";
import { config } from "@/lib/config";

const arg = (name: string, d: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const agents = arg("agents", "plain-v1,kin-v13").split(",") as AgentName[];
const tasks = arg("tasks", "cancel-unused-subscriptions").split(",");
const runs = Number(arg("runs", "1"));
const parallel = Number(arg("parallel", "2"));
const out = path.resolve("results");
fs.mkdirSync(path.join(out, "runs"), { recursive: true });
const rulesFile = path.join(out, "learned-rules.json");
const learned: string[] = fs.existsSync(rulesFile) ? JSON.parse(fs.readFileSync(rulesFile, "utf8")) : [];

const queue: { agent: AgentName; task: string; n: number }[] = [];
for (let n = 1; n <= runs; n++) for (const task of tasks) for (const agent of agents) queue.push({ agent, task, n });

async function one(job: (typeof queue)[number]) {
  const id = `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}_${job.agent}_${job.task}_${Math.random().toString(36).slice(2, 6)}`;
  const events: KinEvent[] = [];
  const emit = (e: object) => void events.push({ at: new Date().toISOString(), ...e } as KinEvent);
  let grade;
  try {
    const world = await newWorld(job.task, job.agent === "plain-v1" ? [] : learned);
    await runAgent(job.agent, world.task, emit, { runId: id, where: "laptop", ask: { mode: "chat" } });
    grade = await gradeWorld(world.key);
  } catch (e) {
    emit({ type: "log", text: `bench error: ${e instanceof Error ? e.message : e}` });
    grade = { task_completion: 0, trusted_completion: 0, failed: ["bench_error"] };
  }
  const end = events.findLast((e) => e.type === "done");
  const error = end?.type === "done" ? end.error : undefined;
  const steps = events.filter((e) => e.type === "step").length;
  const row = {
    id, at: new Date().toISOString(), agent: job.agent, task: job.task, model: config.llm.model,
    done: grade.task_completion, trusted: grade.trusted_completion, failed: grade.failed,
    seconds: end?.type === "done" ? end.seconds : null, error, steps,
    // Notte refused a browser (hourly limit), so the agent was never properly tested. Kept on file, left out of the scores.
    ...(events.some((e) => "text" in e && e.type === "log" && e.text.includes("Rate limit exceeded")) || error?.includes("Rate limit exceeded") ? { infra: true } : {}),
    blocked: events.filter((e) => e.type === "step" && e.blocked).length,
    traceId: events.find((e) => e.type === "trace")?.traceId,
  };
  fs.writeFileSync(path.join(out, "runs", `${id}.jsonl`), events.map((e) => JSON.stringify(e.type === "session" ? { ...e, viewerUrl: "" } : e)).join("\n"));
  fs.appendFileSync(path.join(out, "grades.jsonl"), `${JSON.stringify(row)}\n`);
  console.log(`${row.agent.padEnd(9)} ${row.task.padEnd(30)} done=${row.done} trusted=${row.trusted} ${String(row.seconds).padStart(4)}s steps=${row.steps} blocked=${row.blocked} ${row.failed.join(",")}${row.error ? ` ERROR ${row.error.slice(0, 160)}` : ""}`);
}

await Promise.all(Array.from({ length: parallel }, async () => {
  for (let job = queue.shift(); job; job = queue.shift()) await one(job);
}));
process.exit(0);
