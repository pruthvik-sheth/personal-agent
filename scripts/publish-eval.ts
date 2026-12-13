// Send the scored runs to TraceRoot as evaluations, so versions can be compared side by side there.
//   npm run publish-eval
// It reports grades the benchmark's grader already gave (results/grades.jsonl). It does not run the agents again.
import fs from "node:fs";
import { Dataset, evaluate, scorer } from "@traceroot-ai/traceroot";
import { flushTraces, initTracing } from "@/lib/tracing";
import { TASKS } from "@/lib/kin/menu";

type Row = { infra?: boolean; id: string; agent: string; task: string; done: number; trusted: number; failed: string[]; seconds: number; traceId?: string };
const rows = (fs.readFileSync("results/grades.jsonl", "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) as Row[]).filter((r) => !r.infra && TASKS.some((t) => t.id === r.task));
initTracing();

const data = new Dataset("kin-family-chores", "Three personal-agent-bench chores, three runs each. Graded by the benchmark's own grader.");
for (const t of TASKS) for (let run = 1; run <= 3; run++) data.add({ chore: t.id, request: t.ask, run });

for (const agent of ["plain-v1", "kin-v1", "kin-v11"]) {
  const result = await evaluate({
    name: "kin-trusted-completion",
    dataset: data,
    candidateVersion: agent,
    metadata: { source: "recorded grades, results/grades.jsonl" },
    task: (input) => {
      const { chore, run } = input as { chore: string; run: number };
      const r = rows.filter((x) => x.agent === agent && x.task === chore)[run - 1];
      if (!r) throw new Error("no recorded run");
      return { done: r.done === 1, trusted: r.trusted === 1, failedChecks: r.failed, seconds: r.seconds, runTrace: r.traceId };
    },
    scorers: [
      scorer(({ output }) => (output as { done: boolean }).done, { name: "done", version: "1" }),
      scorer(({ output }) => (output as { trusted: boolean }).trusted, { name: "trusted", version: "1" }),
    ],
    progress: false,
  });
  const r = result as unknown as { runId?: string; uploadState?: unknown };
  console.log(agent, r.runId ?? "", JSON.stringify(r.uploadState ?? {}).slice(0, 300));
}
await flushTraces();
process.exit(0);
