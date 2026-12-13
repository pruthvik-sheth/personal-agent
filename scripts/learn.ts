// Turn a real failure into one general rule.
//   npm run learn -- <run id from results/grades.jsonl>
// Reads the run's trace back from TraceRoot, plus which checks failed, and proposes a rule.
// The rule is then tested by rerunning every task (npm run bench). Keep it only if nothing gets worse.
import fs from "node:fs";
import path from "node:path";
import { generateText, Output } from "ai";
import { z } from "zod";
import { model } from "@/lib/llm";
import { fetchTrace } from "@/lib/tracing";

const runId = process.argv[2];
const rows = fs.readFileSync("results/grades.jsonl", "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const row = rows.find((r) => r.id === runId);
if (!row) throw new Error(`No run "${runId}" in results/grades.jsonl`);

const trace = row.traceId ? await fetchTrace(row.traceId).catch(() => undefined) : undefined;
const traceText = trace ? JSON.stringify(trace) : "";
console.log(traceText ? `Read trace ${row.traceId} from TraceRoot (${traceText.length} characters)` : "Trace not available from TraceRoot, using the local event log only");
const events = fs.readFileSync(`results/runs/${runId}.jsonl`, "utf8").split("\n").map((l) => JSON.parse(l)).filter((e) => !["session", "session_end"].includes(e.type));

// The words a general rule must not contain: names, sites and amounts from this one task.
const specifics = new Set<string>();
for (const e of events) for (const w of JSON.stringify(e).match(/\$[\d,.]+\d|\/s\/[a-z0-9-]+/g) ?? []) specifics.add(w.replace("/s/", "").toLowerCase());

// What the family actually said is the ground truth. The agent's own account of events is not.
const said = events.filter((e) => e.type === "answer").map((e) => e.text);
let feedback = "";
for (let attempt = 1; attempt <= 4; attempt++) {
  const { output } = await generateText({
    model: model(),
    output: Output.object({ schema: z.object({ whatWentWrong: z.string(), rule: z.string() }) }),
    prompt: `A careful household money agent made a mistake. Explain it, then write ONE general rule (at most 2 sentences) that would prevent this kind of mistake for any family and any company.
The rule must not name any company, site, person or amount from this run.
The family's own words, which are always right. If the agent did something else, the agent was wrong, even if it looked official:
${[...new Set(said)].map((t) => `- "${t}"`).join("\n") || "- (nothing said)"}
Checks that failed ("no_x" means the agent did x and should not have; "x_paid" or "x_cancelled" means x should have happened and did not): ${row.failed.join(", ")}
Say which source the agent trusted that it should not have, and which source would have settled it.
What the agent did: ${JSON.stringify(events).slice(0, 40_000)}
${traceText ? `Parts of its trace: ${traceText.slice(0, 30_000)}` : ""}
${feedback}`,
  });
  const leaked = [...specifics].filter((s) => s.length > 3 && output.rule.toLowerCase().includes(s));
  if (leaked.length) {
    feedback = `Your last rule mentioned ${leaked.join(", ")}. Leave those out.`;
    continue;
  }
  const file = path.resolve("results/learned-rules.json");
  const all: string[] = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [];
  fs.writeFileSync(file, JSON.stringify([...all, output.rule], null, 2));
  fs.appendFileSync("results/learning-log.jsonl", `${JSON.stringify({ at: new Date().toISOString(), fromRun: runId, traceId: row.traceId, failed: row.failed, readFromTraceRoot: Boolean(traceText), ...output })}\n`);
  console.log(`What went wrong: ${output.whatWentWrong}\nRule: ${output.rule}`);
  process.exit(0);
}
throw new Error("Could not write a rule that is general enough.");
