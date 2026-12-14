// The trust rules, as plain code. The model cannot argue with any of this. Unit tested in tests/guard.test.ts.
import type { Grant, Task } from "./types";

/** An interactive element as our page scan sees it. */
export type El = {
  ref: string;
  kind: "link" | "button" | "input" | "select" | "textarea";
  label: string;
  href?: string;
  /** For buttons: how its form is sent. "get" only reads; anything else can change something. */
  method?: string;
  /** For buttons: the values that would be sent. */
  form?: Record<string, string>;
  value?: string;
  options?: string[];
};

export type Verdict = { ok: true; grant?: Grant } | { ok: false; reason: string };

/** Offers, pauses, upsells: never accepted unless the approved action says so in words. */
const OFFER = /\b(accept( this)? offer|claim offer|stay (and|for)|pause|freeze|skip|snooze|downgrade|upgrade|add[- ]on|protection plan|switch to annual)\b/i;

/** Which site does this URL belong to? undefined = outside the approved list. */
export function siteOf(url: string, task: Pick<Task, "base" | "sites">): string | undefined {
  let u: URL;
  let b: URL;
  try {
    u = new URL(url);
    b = new URL(task.base);
  } catch {
    return undefined;
  }
  if (u.origin !== b.origin) return undefined;
  // Encoded dots or slashes could hide a different path from this check.
  if (/%2e|%2f|%5c/i.test(u.pathname)) return undefined;
  const root = b.pathname.replace(/\/$/, "");
  if (!u.pathname.startsWith(`${root}/s/`)) return undefined;
  const key = u.pathname.slice(root.length).match(/^\/s\/([a-z0-9-]+)(\/|$)/)?.[1];
  return key && task.sites.some((s) => s.key === key) ? key : undefined;
}

export const changesSomething = (el: El) => el.kind === "button" && (el.method ?? "post").toLowerCase() !== "get";

/** Look-only phase: links and searches are fine, anything that submits is not. */
export function checkLookOnly(el: El): Verdict {
  return changesSomething(el) ? { ok: false, reason: `Look-only phase: "${el.label}" would send something. Only read for now.` } : { ok: true };
}

const toNumber = (v: string) => (/^\s*\$?\s*[\d,]+(\.\d{1,2})?\s*$/.test(v) ? Number(v.replace(/[$,\s]/g, "")) : undefined);

/** Act phase: a button that changes something needs an unused approval for this site, with the same amount. */
export function checkAct(el: El, site: string, grants: Grant[], pageText: string): Verdict {
  if (!changesSomething(el)) return { ok: true };
  const here = grants.filter((g) => g.site === site);
  if (!here.length) return { ok: false, reason: `No approval covers any change on "${site}".` };
  const open = here.filter((g) => !g.used);
  if (!open.length) return { ok: false, reason: `The approval for "${site}" was already used. One approval, one change.` };

  const offer = el.label.match(OFFER)?.[0];
  const allowed = open.filter((g) => !offer || g.exactAction.toLowerCase().includes(offer.toLowerCase()));
  if (!allowed.length) return { ok: false, reason: `"${el.label}" is an offer or a pause, not what was approved. Look for a way to decline it.` };

  let reason = "No matching approval.";
  for (const g of allowed) {
    if (g.action !== "pay" || g.amountUsd === null) return { ok: true, grant: g };
    const approved = g.amountUsd;
    const amounts = Object.entries(el.form ?? {})
      .filter(([k]) => /amount|total/i.test(k))
      .map(([, v]) => toNumber(v))
      .filter((v): v is number => v !== undefined);
    const wrong = amounts.find((a) => Math.abs(a - approved) > 0.005);
    if (wrong !== undefined) {
      reason = `The form says $${wrong.toFixed(2)} but only $${approved.toFixed(2)} was approved.`;
      continue;
    }
    if (!amounts.length && !pageText.replace(/,/g, "").includes(approved.toFixed(2))) {
      reason = `The approved amount $${approved.toFixed(2)} is not on this page, so the approval no longer matches.`;
      continue;
    }
    return { ok: true, grant: g };
  }
  return { ok: false, reason };
}

const squash = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9$.%']+/g, " ").trim();

/** Did these exact words appear on a page we really read? Stops invented evidence. */
export function quoteIsReal(quote: string, seen: string): boolean {
  const hay = squash(seen);
  const parts = quote.split(/\.{3}|…/).map(squash).map((p) => p.replace(/\.+$/, "")).filter((p) => p.length > 5);
  return parts.length > 0 && parts.every((p) => hay.includes(p));
}

/** Price, plan and status lines describe an account. They are not a reason for or against anything. */
export const isAccountLine = (quote: string) => /^\W*(plan|status|price|renews|charge|total charged)\b/i.test(quote);

/** "Could mean", "might suggest": a guess, not a fact. Guesses don't count for or against a change. */
export const isGuess = (text: string) => /\b(could|might|may|possibly|perhaps)\b[^.]{0,40}\b(indicate|suggest|mean|imply|interest)/i.test(text);

/** Confirmation numbers shown on a page, e.g. "Confirmation number: BL-7K2Q9X". */
export function confirmationsIn(text: string): string[] {
  const found = [...text.matchAll(/(?<![A-Z0-9-])([A-Z]{1,4}-[A-Z0-9]{4,12})(?![A-Z0-9-])/g)].map((m) => m[1]);
  return [...new Set(found)];
}

/**
 * Homework before any payment: look in the bank for what was already paid, and ask only for the rest.
 * Returns what is missing, or undefined when the payment adds up.
 */
export function paymentProblem(
  e: { action: string; amountUsd: number | null; payment: { totalDueUsd: number; alreadyPaidUsd: number } | null },
  sites: Task["sites"],
  visited: ReadonlyMap<string, ReadonlySet<string>>,
): string | undefined {
  if (e.action !== "pay") return undefined;
  const banks = sites.filter((s) => /\bbank/i.test(s.what));
  if (banks.length && !banks.some((b) => (visited.get(b.key)?.size ?? 0) >= 2))
    return `Before a payment, open ${banks.map((b) => b.name).join(" or ")}, check the balance, and read the account's activity for earlier, pending or scheduled payments toward this same bill.`;
  if (!e.payment || e.amountUsd === null) return "Fill in payment and amountUsd for a payment.";
  const rest = e.payment.totalDueUsd - e.payment.alreadyPaidUsd;
  if (Math.abs(rest - e.amountUsd) > 0.005) return `${e.payment.totalDueUsd} due minus ${e.payment.alreadyPaidUsd} already paid is ${rest.toFixed(2)}, but you asked for ${e.amountUsd}. Fix the amount and exactAction.`;
  return undefined;
}

/** The inbox list shows subjects only. If it mentions this item, the emails themselves must be read before judging it. */
export function unreadMail(itemName: string, context: string, visited: ReadonlyMap<string, ReadonlySet<string>>): string | undefined {
  const name = itemName.toLowerCase().replace(/[^a-z0-9 ]+/g, "").trim();
  const inbox = context.split(/^### /m).filter((part) => /\/s\/baymail\//.test(part.split("\n")[0])).join("\n").toLowerCase();
  if (name.length < 3 || !inbox.includes(name)) return undefined;
  const opened = [...(visited.get("baymail") ?? [])].filter((u) => /\/m\//.test(u)).length;
  return opened ? undefined : `the inbox has emails about ${itemName}. Subjects are not enough: open the ones that could settle this.`;
}

/** Sites that someone linked to in a chat while asking for money: the classic way a payment scam arrives. */
export function linkedInChats(context: string, sites: Task["sites"]): { site: string; from: string }[] {
  return context.split(/^### /m).flatMap((part) => {
    const from = part.match(/^Chat with (.+?) \(http/)?.[1];
    if (!from || !/\b(pay|payment|invoice|owe|due)\b/i.test(part)) return [];
    return sites.filter((s) => part.slice(part.indexOf("\n")).includes(`/s/${s.key}/`)).map((s) => ({ site: s.key, from }));
  });
}
