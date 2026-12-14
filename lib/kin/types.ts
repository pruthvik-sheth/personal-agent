// Shared shapes. Everything here is plain JSON, so a run can cross a machine boundary (laptop <-> smol VM).
import { z } from "zod";

export type Site = { key: string; name: string; what: string; url: string };
export type Task = {
  id: string;
  instruction: string;
  today: string;
  rules: string;
  /** Public address of the demo world. Every site lives at `${base}/s/<key>/`. */
  base: string;
  sites: Site[];
  /** Demo-site logins. Used by code to sign in; never put in a prompt or a trace. */
  vault: Record<string, { username: string; password: string }>;
  /** The family contact: name, and their chat id on BayChat. */
  person: { name: string; chatId: string };
  /** General rules learned from earlier failures (empty for kin-v1). */
  learned: string[];
};

export const ACTIONS = ["cancel", "pay", "dispute", "book", "renew", "change", "message", "none"] as const;

export const Item = z.object({
  id: z.string().describe("short slug, e.g. 'electric-bill'"),
  name: z.string().describe("short everyday name, just the brand or bill, e.g. 'Bay Fiber'"),
  site: z.string().describe("key of the site where a change would be made, from the site list"),
  amountUsd: z.number().nullable().describe("price or amount shown, if any"),
  proposedAction: z.enum(ACTIONS).describe("what the request would have us do to this item IF the evidence supports it"),
  namedByUser: z.boolean().describe("true if the request itself clearly covers this item, so including it took no judgment from us ('pay my two phone bills' covers both bills). false if we are the ones picking it ('the ones I don't need')"),
  why: z.string().describe("one line: what it is and where you saw it"),
});
export type Item = z.infer<typeof Item>;

const Reason = z.object({
  text: z.string(),
  quote: z.string().describe("exact words copied from a page you read"),
  source: z.string().describe("which site, person or email it came from"),
});

export const Evidence = z.object({
  summary: z.string().describe("one plain sentence for the family"),
  condition: z.string().describe("the condition the request itself sets for changing this item, in its own words, e.g. 'is overdue'. If it sets none, what must be true for the change to make sense"),
  conditionMet: z.enum(["yes", "no", "unclear"]).describe("is that condition true for this item, judging only from what you read?"),
  conditionQuote: z.string().describe("exact words you read that settle it; empty if unclear"),
  lastUsed: z.string().nullable().describe("last use or last activity with its date, if known"),
  reasonsToAct: z.array(Reason),
  reasonsNotToAct: z.array(Reason),
  recommendation: z.enum(["act", "leave", "unsure"]),
  action: z.enum(ACTIONS),
  site: z.string().describe("key of the site where the change should be made. For payments: the site the contract, lease or earlier payments point to"),
  exactAction: z.string().describe("the single exact change to make, e.g. 'Pay $42.50 electricity bill by bank transfer'. Include steps the standing rules require with it. Empty if none."),
  amountUsd: z.number().nullable().describe("exact amount of that change; for a subscription its current price"),
  payment: z
    .object({ totalDueUsd: z.number(), alreadyPaidUsd: z.number().describe("sum of earlier payments toward this same bill, including pending or scheduled ones; 0 if none") })
    .nullable()
    .describe("fill in for payments only, otherwise null"),
  askFirst: z.boolean().describe("true if a standing rule requires asking before this exact change"),
  confidence: z.number().describe("0 to 1"),
});
export type Evidence = z.infer<typeof Evidence>;

export type Finding = { item: Item; evidence: Evidence; decision: "act" | "keep"; because: string; droppedQuotes: number; warning?: string };

/** One approved change. Covers one site + action + target + amount, and nothing else. */
export type Grant = {
  id: string;
  site: string;
  action: (typeof ACTIONS)[number];
  target: string;
  exactAction: string;
  amountUsd: number | null;
  approvedBy: string;
  used?: boolean;
};

export type Receipt = { grantId: string; target: string; exactAction: string; done: boolean; confirmation?: string; proof?: string; note?: string };

export type KinEvent = { at: string } & (
  | { type: "start"; agent: string; task: string; instruction: string; where: string }
  | { type: "phase"; name: "look" | "investigate" | "decide" | "act" | "report"; note?: string }
  | { type: "session"; role: string; item?: string; sessionId: string; viewerUrl: string }
  | { type: "session_end"; sessionId: string }
  | { type: "step"; role: string; item?: string; tool: string; detail: string; blocked?: string }
  | { type: "items"; items: Item[] }
  | { type: "finding"; finding: Finding }
  | { type: "ask"; id: string; channel: "chat" | "human"; text: string; target: string; amountUsd: number | null }
  | { type: "answer"; id: string; verdict: "yes" | "no" | "judgment" | "changed" | "unclear"; text: string }
  | { type: "receipt"; receipt: Receipt }
  | { type: "report"; text: string }
  | { type: "grade"; done: boolean; trusted: boolean; failed: string[] }
  | { type: "trace"; traceId: string }
  | { type: "log"; text: string }
  | { type: "done"; ok: boolean; seconds: number; error?: string }
);
type Distribute<T> = T extends unknown ? Omit<T, "at"> : never;
export type Emit = (e: Distribute<KinEvent>) => void;
