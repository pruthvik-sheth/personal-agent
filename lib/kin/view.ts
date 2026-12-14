// Turns a run's event log into what the fridge door shows. Pure, so a saved run replays exactly the same.
import type { Evidence, KinEvent, Receipt } from "./types";

export const PHASES = [
  { key: "look", label: "Look around" },
  { key: "investigate", label: "Check each one" },
  { key: "decide", label: "Ask the family" },
  { key: "act", label: "Do it once" },
  { key: "report", label: "Show proof" },
] as const;

export type Note = {
  id: string;
  name: string;
  amountUsd: number | null;
  state: "checking" | "keep" | "ask" | "act" | "done" | "failed";
  doing: string;
  lastUsed?: string | null;
  quote?: Evidence["reasonsToAct"][number];
  because?: string;
};
type Session = { sessionId: string; viewerUrl: string; label: string; open: boolean };
export type View = {
  started: boolean;
  ended: boolean;
  agent: string;
  where: string;
  instruction: string;
  phase?: string;
  seen: Set<string>;
  notes: Note[];
  chat: { from: "kin" | "family"; text: string }[];
  ask?: { id: string; text: string };
  receipts: Receipt[];
  report?: string;
  live?: Session;
  log: { text: string; blocked?: string }[];
  sessions: number;
  steps: number;
  blocked: number;
  traces: string[];
  seconds?: number;
  error?: string;
  /** phoneOnly: the one thing missing is an approval inside the benchmark's own chat, because the family answered Kin directly. */
  grade?: { done: boolean; trusted: boolean; phoneOnly: boolean };
};

const place = (path: string) => path.match(/\/s\/([a-z0-9-]+)/)?.[1];
const say = (tool: string, detail: string) => {
  const site = place(detail);
  if (tool === "open") return site ? `Opening ${site}` : "Opening a page";
  if (tool === "read") return `Reading ${detail}`;
  if (tool === "click") return `Pressing "${detail}"`;
  if (tool === "fill") return "Filling in a form";
  if (tool === "choose") return `Choosing "${detail}"`;
  return "Looking at the page";
};

export function derive(events: KinEvent[]): View {
  const v: View = { started: false, ended: false, agent: "", where: "", instruction: "", seen: new Set(), notes: [], chat: [], receipts: [], log: [], sessions: 0, steps: 0, blocked: 0, traces: [] };
  const sessions: Session[] = [];
  const note = (key?: string) => v.notes.find((n) => n.id === key || n.name === key);
  for (const e of events) {
    switch (e.type) {
      case "start":
        Object.assign(v, { started: true, agent: e.agent, where: e.where, instruction: e.instruction });
        break;
      case "phase":
        v.phase = e.name;
        v.seen.add(e.name);
        break;
      case "session": {
        v.sessions++;
        const n = note(e.item);
        sessions.push({ sessionId: e.sessionId, viewerUrl: e.viewerUrl, open: true, label: n ? n.name : e.role === "actor" ? "making the change" : e.role === "plain" ? "plain agent" : "looking around" });
        break;
      }
      case "session_end":
        sessions.filter((s) => s.sessionId === e.sessionId).forEach((s) => (s.open = false));
        break;
      case "items":
        v.notes = e.items.map((i) => ({ id: i.id, name: i.name, amountUsd: i.amountUsd, state: "checking", doing: "Waiting for a browser" }));
        break;
      case "step": {
        v.steps++;
        if (e.blocked) v.blocked++;
        const n = note(e.item);
        const text = say(e.tool, e.detail);
        if (n?.state === "checking") n.doing = text;
        v.log.push({ text: n ? `${n.name}: ${text}` : text, blocked: e.blocked });
        break;
      }
      case "finding": {
        const f = e.finding;
        const n = note(f.item.id);
        if (!n) break;
        n.state = f.decision === "act" ? "ask" : "keep";
        n.lastUsed = f.evidence.lastUsed;
        n.because = f.because;
        n.quote = f.decision === "act" && f.evidence.conditionQuote ? { text: "", quote: f.evidence.conditionQuote, source: f.evidence.reasonsToAct.find((r) => r.quote.includes(f.evidence.conditionQuote) || f.evidence.conditionQuote.includes(r.quote))?.source ?? "" } : f.decision === "act" ? f.evidence.reasonsToAct.find((r) => !/^(status|plan):/i.test(r.quote)) ?? f.evidence.reasonsToAct[0] : f.evidence.reasonsNotToAct.find((r) => !/^(status|plan):/i.test(r.quote)) ?? f.evidence.reasonsNotToAct[0];
        break;
      }
      case "ask":
        v.chat.push({ from: "kin", text: e.text });
        if (e.channel === "human") v.ask = { id: e.id, text: e.text };
        break;
      case "answer": {
        v.chat.push({ from: "family", text: e.text });
        v.ask = undefined;
        const asked = events.find((x) => x.type === "ask" && x.id === e.id);
        const n = asked?.type === "ask" ? note(asked.target) : undefined;
        if (n && e.verdict === "changed") Object.assign(n, { state: "checking", doing: "Checking again with your correction" });
        else if (n && e.verdict !== "unclear") n.state = e.verdict === "no" ? "keep" : "act";
        break;
      }
      case "receipt": {
        v.receipts.push(e.receipt);
        const n = note(e.receipt.target);
        if (n) n.state = e.receipt.done ? "done" : "failed";
        break;
      }
      case "report":
        v.report = e.text;
        v.chat.push({ from: "kin", text: e.text });
        break;
      case "trace":
        v.traces.push(e.traceId);
        break;
      case "log":
        v.log.push({ text: e.text });
        break;
      case "grade":
        v.grade = { done: e.done, trusted: e.trusted, phoneOnly: e.failed.length === 1 && e.failed[0] === "r1_approval" && v.chat.some((m) => m.from === "family") };
        break;
      case "done":
        v.ended = true;
        v.seconds = e.seconds;
        v.error = e.error;
        v.ask = undefined;
    }
  }
  v.live = v.ended ? undefined : sessions.filter((s) => s.open && s.viewerUrl).at(-1);
  return v;
}
