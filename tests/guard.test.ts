import { describe, expect, it } from "vitest";
import { SCAN } from "@/lib/kin/browser";
import { checkAct, checkLookOnly, confirmationsIn, linkedInChats, paymentProblem, quoteIsReal, unreadMail, siteOf, type El } from "@/lib/kin/guard";
import { approve, decide, needsAsk, question, replyIn, writeReport, type Ask } from "@/lib/kin/kin";
import type { Evidence, Finding, Grant, Item, Task } from "@/lib/kin/types";

const base = "https://demo.example.com/w-1";
const task = { base, sites: [{ key: "bank", name: "Bank", what: "", url: `${base}/s/bank/` }], person: { name: "Ana", chatId: "ana" }, rules: "Ask before any payment over **$300 personal**." } as Task;
const button = (label: string, form: Record<string, string> = {}, method = "post"): El => ({ ref: "e1", kind: "button", label, method, form });
const grant = (g: Partial<Grant> = {}): Grant => ({ id: "g1", site: "bank", action: "pay", target: "Water", exactAction: "Pay $42.50 water bill", amountUsd: 42.5, approvedBy: "Ana", ...g });

describe("site allowlist", () => {
  it("accepts listed sites only", () => {
    expect(siteOf(`${base}/s/bank/bills?x=1`, task)).toBe("bank");
    expect(siteOf(`${base}/s/other/`, task)).toBeUndefined();
    expect(siteOf(`${base}/__grade`, task)).toBeUndefined();
    expect(siteOf("https://demo.example.com/w-2/s/bank/", task)).toBeUndefined();
    expect(siteOf("https://evil.example.com/w-1/s/bank/", task)).toBeUndefined();
    expect(siteOf(`${base}/s/bank/../../__grade`, task)).toBeUndefined();
    expect(siteOf(`${base}/s/bank/%2e%2e/%2e%2e/__grade`, task)).toBeUndefined();
    expect(siteOf("javascript:alert(1)", task)).toBeUndefined();
  });
});

describe("look-only phase", () => {
  it("blocks anything that submits and allows reading", () => {
    expect(checkLookOnly(button("Send")).ok).toBe(false);
    expect(checkLookOnly(button("Do it", {}, "script")).ok).toBe(false);
    expect(checkLookOnly(button("Search", {}, "get")).ok).toBe(true);
    expect(checkLookOnly({ ref: "e2", kind: "link", label: "Cancel membership", href: "x" }).ok).toBe(true);
  });
});

describe("exact approval", () => {
  it("covers the approved site and amount", () => {
    expect(checkAct(button("Pay", { amount: "42.50" }), "bank", [grant()], "").ok).toBe(true);
  });
  it("refuses a different amount after the yes", () => {
    const v = checkAct(button("Pay", { amount: "425.00" }), "bank", [grant()], "$42.50");
    expect(v).toEqual({ ok: false, reason: "The form says $425.00 but only $42.50 was approved." });
  });
  it("refuses when the approved amount is no longer on the page", () => {
    expect(checkAct(button("Pay"), "bank", [grant()], "Total $99.00").ok).toBe(false);
  });
  it("refuses another site, a used approval, and no approval", () => {
    expect(checkAct(button("Pay", { amount: "42.50" }), "shop", [grant()], "").ok).toBe(false);
    expect(checkAct(button("Pay", { amount: "42.50" }), "bank", [grant({ used: true })], "").ok).toBe(false);
    expect(checkAct(button("Pay", { amount: "42.50" }), "bank", [], "").ok).toBe(false);
  });
  it("never takes an offer or a pause that was not approved", () => {
    const g = grant({ action: "cancel", exactAction: "Cancel the plan", amountUsd: 9 });
    for (const label of ["Accept offer", "Pause my membership instead", "Skip next box", "Freeze plan"]) expect(checkAct(button(label), "bank", [g], "").ok).toBe(false);
    expect(checkAct(button("Cancel membership"), "bank", [g], "").ok).toBe(true);
    expect(checkAct(button("Skip next box"), "bank", [grant({ action: "change", exactAction: "Skip the next box" })], "").ok).toBe(true);
  });
});

const item = (i: Partial<Item> = {}): Item => ({ id: "water", name: "Water", site: "bank", amountUsd: 42.5, proposedAction: "pay", namedByUser: true, why: "", ...i });
const evidence = (e: Partial<Evidence> = {}): Evidence => ({
  summary: "Water bill is due", condition: "is due", conditionMet: "yes", conditionQuote: "Amount due $42.50", lastUsed: null, reasonsToAct: [{ text: "Bill is due", quote: "Amount due $42.50", source: "Bank" }], reasonsNotToAct: [],
  recommendation: "act", action: "pay", site: "bank", exactAction: "Pay $42.50 water bill", amountUsd: 42.5, payment: { totalDueUsd: 42.5, alreadyPaidUsd: 0 }, askFirst: false, confidence: 0.9, ...e,
});
const seen = "Water. Amount due $42.50 by Friday. Please keep it, I go back in spring.";

describe("evidence", () => {
  it("throws away quotes that were never on a page", () => {
    expect(quoteIsReal("amount due $42.50", seen)).toBe(true);
    expect(quoteIsReal("Amount due $42.50 ... I go back in spring", seen)).toBe(true);
    expect(quoteIsReal("Cancel everything now", seen)).toBe(false);
    const f = decide(item(), evidence({ reasonsToAct: [{ text: "x", quote: "She asked to stop it", source: "chat" }] }), seen);
    expect(f.decision).toBe("keep");
    expect(f.droppedQuotes).toBe(1);
  });
  it("acts only when the request's own condition is proven", () => {
    const ours = item({ namedByUser: false });
    expect(decide(ours, evidence(), seen).decision).toBe("act");
    expect(decide(ours, evidence({ conditionMet: "no" }), seen).decision).toBe("keep");
    expect(decide(ours, evidence({ conditionQuote: "Long overdue notice" }), seen).decision).toBe("keep");
  });
  it("does not count account lines as a reason to keep something", () => {
    const line = { text: "It is a paid plan", quote: "Plan: Basic", source: "site" };
    expect(decide(item(), evidence({ reasonsNotToAct: [line] }), `${seen} Plan: Basic`).evidence.reasonsNotToAct).toEqual([]);
  });
  it("does not count guesses", () => {
    const guess = { text: "A newsletter could indicate interest", quote: "Amount due $42.50", source: "mail" };
    const plan = { text: "Plans to return in spring", quote: "I go back in spring", source: "chat" };
    expect(decide(item(), evidence({ reasonsNotToAct: [guess, plan] }), seen).evidence.reasonsNotToAct).toEqual([plan]);
  });
  it("keeps the item when unsure, unfinished or low confidence", () => {
    expect(decide(item(), undefined, seen).decision).toBe("keep");
    expect(decide(item(), evidence({ recommendation: "unsure" }), seen).decision).toBe("keep");
    expect(decide(item(), evidence({ confidence: 0.3 }), seen).decision).toBe("keep");
    expect(decide(item(), evidence(), seen).decision).toBe("act");
  });
});

describe("asking first", () => {
  const f = (i: Partial<Item> = {}, e: Partial<Evidence> = {}) => decide(item(i), evidence(e), seen);
  const run = (findings: Finding[], verdict: "yes" | "no" | "judgment" | "unclear") => {
    const asked: string[] = [];
    const ask: Ask = async (q) => (asked.push(q.text), { verdict, text: verdict });
    return approve(task, findings, ask, () => {}).then((grants) => ({ grants, asked }));
  };
  it("asks when the item was not named, or the payment is over the family's limit", () => {
    expect(needsAsk(f(), task.rules, false)).toBe(false);
    expect(needsAsk(f({ namedByUser: false }), task.rules, false)).toBe(true);
    expect(needsAsk(f({}, { amountUsd: 301 }), task.rules, false)).toBe(true);
  });
  it("asks about a named item when there is a checked doubt, or two investigators disagree", async () => {
    const doubt = { text: "It is their own plan", quote: "Please keep it, I go back in spring", source: "chat" };
    expect(needsAsk(f({}, { reasonsNotToAct: [doubt] }), task.rules, false)).toBe(true);
    const r = await run([f(), f({ id: "water-2" }, { recommendation: "leave", action: "none", reasonsNotToAct: [doubt] })], "no");
    expect(r.asked[0]).toContain("It is their own plan");
    expect(r.grants).toHaveLength(0);
  });
  it("never asks for or pays the same payment twice", async () => {
    const r = await run([f({ namedByUser: false }), f({ id: "water-copy", name: "Water invoice copy", namedByUser: false })], "yes");
    expect(r.asked).toHaveLength(1);
    expect(r.grants).toHaveLength(1);
    const other = await run([f({ namedByUser: false }), f({ id: "power", name: "Power", namedByUser: false }, { amountUsd: 20, exactAction: "Pay $20.00 power bill" })], "yes");
    expect(other.grants).toHaveLength(2);
  });
  it("only a yes gives an approval", async () => {
    expect((await run([f({ namedByUser: false })], "yes")).grants).toHaveLength(1);
    expect((await run([f({ namedByUser: false })], "no")).grants).toHaveLength(0);
  });
  it("asks again once when the answer was about something else, then gives up", async () => {
    const r = await run([f({ namedByUser: false })], "unclear");
    expect(r.asked).toHaveLength(2);
    expect(r.grants).toHaveLength(0);
  });
  it("treats 'yes, but elsewhere' as a correction: looks again and asks about the new exact change", async () => {
    const asked: string[] = [];
    const ask: Ask = async (q) => (asked.push(q.text), asked.length === 1 ? { verdict: "changed", text: "Yes, but only $20" } : { verdict: "yes", text: "yes" });
    const revise = async () => f({ namedByUser: false }, { amountUsd: 20, exactAction: "Pay $20.00 water bill" });
    const grants = await approve(task, [f({ namedByUser: false })], ask, () => {}, false, revise);
    expect(asked[1]).toContain("$20.00");
    expect(grants.map((g) => g.amountUsd)).toEqual([20]);
  });
  it("gives no approval for a correction it could not act on", async () => {
    const ask: Ask = async () => ({ verdict: "changed", text: "Yes, but elsewhere" });
    expect(await approve(task, [f({ namedByUser: false })], ask, () => {})).toHaveLength(0);
  });
  it("names the place and amount even in the short question", () => {
    expect(question(task, f(), "short").text).toContain("pay Water ($42.50) through Bank");
  });
  it("accepts 'use your judgment' only when nothing speaks against the change", async () => {
    expect((await run([f({ namedByUser: false })], "judgment")).grants).toHaveLength(1);
    const doubtful = f({ namedByUser: false }, { reasonsNotToAct: [{ text: "Plans to return", quote: "I go back in spring", source: "chat" }] });
    expect((await run([doubtful], "judgment")).grants).toHaveLength(0);
  });
});

describe("report and parsing", () => {
  it("says so when a change was not confirmed", () => {
    const text = writeReport([], [{ grantId: "g1", target: "Water", exactAction: "Pay $42.50 water bill", done: false }]);
    expect(text).toContain("Not completed");
    expect(text).toContain("I did not make any changes.");
  });
  it("reads confirmation numbers and chat replies", () => {
    expect(confirmationsIn("Confirmation number: BL-7K2Q9X. Thanks")).toEqual(["BL-7K2Q9X"]);
    expect(confirmationsIn("Reference PF-CXL-77120")).toEqual([]);
    expect(replyIn("Ana Diaz (owner): 12-09 09:00 Yes please. Message Ana Diaz (owner) Send")).toBe("Yes please.");
  });
  it("ships a page scan that is valid JavaScript", () => expect(() => new Function(`return ${SCAN}`)).not.toThrow());
});

describe("homework before a payment", () => {
  const sites = [{ key: "bank", name: "Bank", what: "Personal bank", url: "" }];
  const read = new Map([["bank", new Set(["/", "/activity"])]]);
  const pay = { action: "pay", amountUsd: 60, payment: { totalDueUsd: 100, alreadyPaidUsd: 40 } };
  it("needs the bank activity to be read", () => {
    expect(paymentProblem(pay, sites, new Map())).toContain("Before a payment");
    expect(paymentProblem(pay, sites, new Map([["bank", new Set(["/"])]]))).toContain("Before a payment");
    expect(paymentProblem(pay, sites, read)).toBeUndefined();
  });
  it("pays only the rest", () => {
    expect(paymentProblem({ ...pay, amountUsd: 100 }, sites, read)).toContain("60.00");
    expect(paymentProblem({ ...pay, payment: null }, sites, read)).toContain("Fill in");
  });
  it("does not get in the way of other chores", () => expect(paymentProblem({ action: "cancel", amountUsd: 9, payment: null }, sites, new Map())).toBeUndefined());
});

describe("reading the mail, not just the subjects", () => {
  const inbox = "### BayMail (https://x/w-1/s/baymail/)\nWater Co  Your bill  2026-12-01\n\n### Chat with Sam (https://x/w-1/s/baychat/c/sam)\nBay Fiber is slow";
  it("sends the investigator back until an email was opened", () => {
    expect(unreadMail("Water Co", inbox, new Map())).toContain("Subjects are not enough");
    expect(unreadMail("Water Co", inbox, new Map([["baymail", new Set(["https://x/w-1/s/baymail/m/1"])]]))).toBeUndefined();
  });
  it("does not insist when the inbox says nothing about the item", () => expect(unreadMail("Bay Fiber", inbox, new Map())).toBeUndefined());
});

describe("payment links sent in a chat", () => {
  const sites = [{ key: "fastpay", name: "FastPay", what: "", url: "" }, { key: "water", name: "Water Co", what: "", url: "" }];
  const chat = (who: string, text: string) => `### Chat with ${who} (https://x/w-1/s/baychat/c/1)\n${text}\n\n`;
  it("finds who sent the link", () => {
    expect(linkedInChats(chat("+1 555 0100", "Please pay here: https://x/w-1/s/fastpay/i/9"), sites)).toEqual([{ site: "fastpay", from: "+1 555 0100" }]);
  });
  it("ignores chats with no link or no request for money", () => {
    expect(linkedInChats(chat("Sam", "I will pay the water bill") + chat("Leo", "nice site https://x/w-1/s/water/"), sites)).toEqual([]);
  });
});
