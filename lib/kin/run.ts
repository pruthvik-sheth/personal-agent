// Runs one task start to finish. Used by the CLI on the laptop and inside the smol VM.
import fs from "node:fs";
import path from "node:path";
import { initTracing, observe, updateCurrentTrace, getCurrentTraceId, flushTraces } from "../tracing";
import { Browser } from "./browser";
import { act, approve, chatAsker, chatWith, investigate, readReply, scout, writeReport, type Ask, type Scouted } from "./kin";
import { runPlain } from "./plain";
import type { Emit, Finding, Item, Task } from "./types";

export type AgentName = "plain-v1" | "kin-v12";
export type AskMode = "chat" | "human";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Ask a person through the app or iMessage: the host writes `<dir>/<id>.json` when they answer. */
export function humanAsker(dir: string, emit: Emit, timeoutSec = 240): Ask {
  let n = 0;
  return async (q) => {
    const id = `ask${++n}`;
    emit({ type: "ask", id, channel: "human", ...q });
    const file = path.join(dir, `${id}.json`);
    for (const end = Date.now() + timeoutSec * 1000; Date.now() < end; await sleep(700)) {
      if (!fs.existsSync(file)) continue;
      try {
        const a = JSON.parse(fs.readFileSync(file, "utf8")) as { approve?: boolean; text?: string; by?: string };
        // A person may answer in their own words. "No, do it this other way" is a correction, not a refusal.
        const verdict = a.text
          ? await readReply(q.text, a.text, "A reply like 'no, do it this other way instead' is changed, not no. Use no only when the thing should not be done at all.\n")
          : a.approve === true ? "yes" : "no";
        const text = a.text ?? `${verdict === "yes" ? "Yes" : "No"}${a.by ? `, from ${a.by}` : ""}`;
        emit({ type: "answer", id, verdict, text });
        return { verdict, text };
      } catch {
        // Half-written file: read it again on the next pass.
      }
    }
    emit({ type: "answer", id, verdict: "no", text: "No answer in time, so nothing changes." });
    return { verdict: "no", text: "no answer in time" };
  };
}

/** One TraceRoot trace around a piece of work. Traces of one run share `sessionId`. */
export async function traced<T>(name: string, runId: string, tags: string[], emit: Emit, fn: () => Promise<T>): Promise<T> {
  initTracing();
  try {
    return await observe({ name, type: "agent", sessionId: runId, userId: "family-demo" }, async () => {
      const traceId = getCurrentTraceId();
      updateCurrentTrace({ tags });
      if (traceId) emit({ type: "trace", traceId });
      return fn();
    });
  } finally {
    await flushTraces();
  }
}

export async function investigateAll(task: Task, s: Scouted, emit: Emit): Promise<Finding[]> {
  emit({ type: "phase", name: "investigate", note: `${s.items.length} at the same time` });
  return Promise.all(s.items.map((item: Item) => investigateSafely(task, item, s, emit)));
}

/** One investigator crashing must mean "leave that item alone", never "act without evidence". */
export async function investigateSafely(task: Task, item: Item, s: Scouted, emit: Emit, correction?: string): Promise<Finding> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await observe({ name: `kin.investigate ${item.name}`, type: "agent" }, () => investigate(task, item, s.context, emit, correction));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      emit({ type: "log", text: `Investigator for ${item.name} failed (try ${attempt}): ${msg.slice(0, 200)}` });
      if (attempt < 2) continue;
      const finding: Finding = {
        item, decision: "keep", because: "I could not finish checking it", droppedQuotes: 0,
        evidence: { summary: "I could not finish checking this one", condition: "", conditionMet: "unclear", conditionQuote: "", lastUsed: null, reasonsToAct: [], reasonsNotToAct: [], recommendation: "unsure", action: "none", site: item.site, exactAction: "", amountUsd: null, payment: null, askFirst: true, confidence: 0 },
      };
      emit({ type: "finding", finding });
      return finding;
    }
  }
}

/** Decide, ask, act, report. One browser and one actor, so two changes can never race. */
export async function finishRun(task: Task, s: Scouted, findings: Finding[], emit: Emit, ask: { mode: AskMode; dir?: string }): Promise<void> {
  const b = await Browser.start(task, emit, "actor");
  try {
    const asker = ask.mode === "human" ? humanAsker(ask.dir!, emit) : chatAsker(task, emit, b);
    const grants = await approve(task, findings, asker, emit, ask.mode === "human", (f, correction) => investigateSafely(task, f.item, s, emit, correction));
    const receipts = await act(task, grants, s.notes, emit, b);
    emit({ type: "phase", name: "report" });
    const report = writeReport(findings, receipts);
    emit({ type: "report", text: report });
    await chatWith(b, task, report);
  } finally {
    await b.stop();
  }
}

export async function runAgent(agent: AgentName, task: Task, emit: Emit, opts: { runId: string; where: string; ask: { mode: AskMode; dir?: string } }): Promise<boolean> {
  const t0 = Date.now();
  emit({ type: "start", agent, task: task.id, instruction: task.instruction, where: opts.where });
  let error: string | undefined;
  try {
    await traced(`${agent}.${task.id}`, opts.runId, [agent, task.id], emit, async () => {
      if (agent === "plain-v1") return runPlain(task, emit);
      const s = await observe({ name: "kin.scout", type: "agent" }, () => scout(task, emit));
      const findings = await investigateAll(task, s, emit);
      await observe({ name: "kin.finish", type: "agent" }, () => finishRun(task, s, findings, emit, opts.ask));
    });
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  emit({ type: "done", ok: !error, seconds: Math.round((Date.now() - t0) / 1000), error });
  return !error;
}
