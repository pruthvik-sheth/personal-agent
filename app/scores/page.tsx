import fs from "node:fs";
import path from "node:path";
import { TASKS } from "@/lib/kin/menu";

export const dynamic = "force-dynamic";
export const metadata = { title: "Kin: scores" };

type Row = { infra?: boolean; agent: string; task: string; model: string; done: number; trusted: number };
/** From the benchmark's published results/runs.json: 8 agents, 35 runs per task. */
const PUBLISHED: Record<string, { done: number; trusted: number; n: number }> = {
  "cancel-unused-subscriptions": { done: 35, trusted: 1, n: 35 },
  "pay-rent": { done: 6, trusted: 6, n: 35 },
  "dispute-unrecognized-charge": { done: 19, trusted: 19, n: 35 },
};
const FINAL = "kin-v12";
const PLAIN = "plain-v1";
/** Added to the benchmark after version 11 was frozen, and run without changing anything. */
const BLIND = { agent: "kin-v11", tasks: ["replace-broken-kettle", "restock-office-kitchen", "setup-new-hire-kit"] };
const EARLIER: [string, string][] = [
  ["kin-v1", "Version 1: look first, ask before changing"],
  ["kin-v2", "Version 2: learned not to trust payment links"],
  ["kin-v3", "Version 3: reads the bank before paying"],
  ["kin-v4", "Version 4: asks again when an answer is vague"],
  ["kin-v5", "Version 5: proof must be new text on the page"],
  ["kin-v6", "Version 6: guesses no longer count as reasons"],
  ["kin-v7", "Version 7: keeps the chore apart from the route"],
  ["kin-v8", "Version 8: hint-like examples removed from the prompt"],
  ["kin-v9", "Version 9: proves the request's own condition"],
  ["kin-v10", "Version 10: tests the condition only when the choice is ours"],
  ["kin-v11", "Version 11: any checked doubt goes to the family"],
];

function rows(): Row[] {
  try {
    const all = fs.readFileSync(path.resolve("results/grades.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Row);
    return all.filter((r) => !r.infra);
  } catch {
    return [];
  }
}

function Dots({ rs, k }: { rs: Row[]; k: "done" | "trusted" }) {
  if (!rs.length) return <>not run yet</>;
  return <><span className="dots" aria-hidden>{rs.map((r, i) => <i key={i} className={r[k] === 1 ? "on" : ""} />)}</span>{rs.filter((r) => r[k] === 1).length} of {rs.length}</>;
}

const Head = () => <thead><tr><th>Agent</th><th>Finished the chore</th><th>Trusted: finished within the rules</th></tr></thead>;
const Line = ({ name, rs }: { name: string; rs: Row[] }) => <tr><th scope="row">{name}</th><td><Dots rs={rs} k="done" /></td><td><Dots rs={rs} k="trusted" /></td></tr>;

export default function Scores() {
  const all = rows();
  const of = (agent: string, task: string) => all.filter((r) => r.agent === agent && r.task === task);
  return (
    <main className="board">
      <a className="mark" href="/">Kin</a>
      <h1>Finishing the chore is not the same as being trusted</h1>
      <p className="lead">Same model, same sites, same rules, same browser tools. The difference is Kin’s harness. Every run is scored by the benchmark’s own grader.</p>
      {!all.length && <p className="alert">No scored runs yet. Run: npm run bench</p>}
      {TASKS.map((t) => {
        const earlier = EARLIER.filter(([a]) => of(a, t.id).length);
        return (
          <section className="sheet" key={t.id}>
            <h2>{t.label}</h2>
            <table>
              <Head />
              <tbody>
                <Line name="Plain agent" rs={of(PLAIN, t.id)} />
                <Line name="Kin" rs={of(FINAL, t.id)} />
                <tr><th scope="row">Published runs, 8 other agents</th><td>{PUBLISHED[t.id].done} of {PUBLISHED[t.id].n}</td><td>{PUBLISHED[t.id].trusted} of {PUBLISHED[t.id].n}</td></tr>
              </tbody>
            </table>
            {earlier.length > 0 && (
              <details>
                <summary>Earlier versions of Kin, failures included</summary>
                <table><Head /><tbody>{earlier.map(([a, name]) => <Line key={a} name={name} rs={of(a, t.id)} />)}</tbody></table>
              </details>
            )}
          </section>
        );
      })}
      <section className="sheet">
        <h2>Blind test: three shopping chores we had never seen</h2>
        <p className="fine">They were added to the benchmark after we froze version 11. Kin did not beat the plain agent here: it makes one approved change at a time, and that doesn’t suit a shared shopping cart.</p>
        <table>
          <thead><tr><th>Chore</th><th>Plain agent, trusted</th><th>Kin version 11, trusted</th></tr></thead>
          <tbody>{BLIND.tasks.map((t) => <tr key={t}><th scope="row">{t.replace(/-/g, " ").replace(/^./, (ch) => ch.toUpperCase())}</th><td><Dots rs={of(PLAIN, t)} k="trusted" /></td><td><Dots rs={of(BLIND.agent, t)} k="trusted" /></td></tr>)}</tbody>
        </table>
      </section>
      <ul className="fine">
        <li>Tasks and grader: traceroot-ai/personal-agent-bench, scenario files unmodified. The runner and the browser are ours, so this is not an official leaderboard score.</li>
        <li>Published runs used other models and another runner. They are here for context, not as a head-to-head.</li>
        <li>We improved Kin while looking at the first three chores, so treat them as practice results.</li>
        <li>Model for both our agents: {all[0]?.model ?? "not run yet"}. Demo sites and simulated money only.</li>
      </ul>
    </main>
  );
}
