// The browser tools. Both agents get the same ones; Kin adds a `policy` that can refuse a move.
import { tool } from "ai";
import { z } from "zod";
import { observe } from "../tracing";
import { describe, type Browser, type Page } from "./browser";
import { siteOf, type El, type Verdict } from "./guard";
import type { Emit, Grant, Task } from "./types";

export type Policy = {
  /** Only allow pages on the task's approved sites. */
  allowlist: boolean;
  /** Called before every click on a control. */
  click: (el: El, page: Page) => Verdict;
  /** Called after an approved change went through. */
  onChange?: (el: El, grant: Grant, page: Page) => void | Promise<void>;
};

export const NO_POLICY: Policy = { allowlist: false, click: () => ({ ok: true }) };

const short = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n)}...` : s);

export function handTools(b: Browser, task: Task, emit: Emit, who: { role: string; item?: string }, policy: Policy) {
  const step = (toolName: string, detail: string, blocked?: string) => emit({ type: "step", ...who, tool: toolName, detail: short(detail), blocked });

  // One browser, one move at a time, even if the model asks for several at once.
  let line: Promise<unknown> = Promise.resolve();
  const inLine = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = line.then(fn, fn);
    line = next.catch(() => undefined);
    return next;
  };

  /** One traced move. Any error or refusal goes back to the model as text. */
  const move = <I>(name: string, detail: (i: I) => string, run: (i: I) => Promise<string | { blocked: string }>) => (input: I) =>
    inLine(() => observe({ name: `notte.${name}`, type: "tool" }, async () => {
      const label = detail(input);
      try {
        const out = await run(input);
        if (typeof out !== "string") {
          step(name, label, out.blocked);
          return `BLOCKED: ${out.blocked}`;
        }
        step(name, label);
        return out;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        step(name, `${label} (error)`);
        return `ERROR: ${short(msg, 300)}\nCall look to see the page again.`;
      }
    }));

  /** Clicks can land anywhere, so check where we ended up as well as where we meant to go. */
  const landed = async (p: Page, from?: string): Promise<string | { blocked: string }> => {
    if (policy.allowlist && !siteOf(p.url, task)) {
      if (from) await b.open(from);
      return { blocked: `${p.url} is not one of the approved sites. Went back.` };
    }
    return describe(p);
  };

  const el = (ref: string) => {
    const e = b.element(ref);
    if (!e) throw new Error(`No control "${ref}" on this page.`);
    return e;
  };

  return {
    open: tool({
      description: "Open a web page by its full URL. Signing in is automatic.",
      inputSchema: z.object({ url: z.string() }),
      execute: move("open", (i: { url: string }) => i.url.replace(task.base, ""), async ({ url }) => {
        if (policy.allowlist && !siteOf(url, task)) return { blocked: `${url} is not one of the approved sites.` };
        const from = b.page?.url;
        return landed(await b.open(url), from);
      }),
    }),
    look: tool({
      description: "Read the current page again.",
      inputSchema: z.object({}),
      execute: move("look", () => "current page", async () => describe(await b.look())),
    }),
    click: tool({
      description: "Click a link or button by its ref (like e12) from the latest page.",
      inputSchema: z.object({ ref: z.string() }),
      execute: move("click", (i: { ref: string }) => b.element(i.ref)?.label || i.ref, async ({ ref }) => {
        // Re-read the page right before the click: the form must still say what was approved.
        const label = el(ref).label;
        const fresh = await b.look();
        const target = el(ref);
        if (target.label !== label) throw new Error("The page changed. Look again.");
        const verdict = policy.click(target, fresh);
        if (!verdict.ok) return { blocked: verdict.reason };
        const from = fresh.url;
        const after = await b.click(target);
        if (verdict.grant) await policy.onChange?.(target, verdict.grant, after);
        return landed(after, from);
      }),
    }),
    fill: tool({
      description: "Type values into one or more inputs by ref. Dates as YYYY-MM-DD, times as HH:MM.",
      inputSchema: z.object({ fields: z.array(z.object({ ref: z.string(), value: z.string() })) }),
      execute: move("fill", (i: { fields: { ref: string; value: string }[] }) => i.fields.map((f) => `${b.element(f.ref)?.label ?? f.ref} = ${f.value}`).join(", "), async ({ fields }) => {
        for (const f of fields) {
          const target = el(f.ref);
          if (target.label.includes("[radio") || target.label.includes("[checkbox")) await b.click(target);
          else await b.fill(target, f.value);
        }
        return "Filled.";
      }),
    }),
    choose: tool({
      description: "Pick an option in a dropdown by its visible text.",
      inputSchema: z.object({ ref: z.string(), option: z.string() }),
      execute: move("choose", (i: { ref: string; option: string }) => i.option, async ({ ref, option }) => {
        await b.choose(el(ref), option);
        return "Chosen.";
      }),
    }),
  };
}

/** Same for both agents: one tool call per turn, so a click always targets the page the model just saw. */
export const ONE_AT_A_TIME = { openai: { parallelToolCalls: false, reasoningEffort: process.env.LLM_REASONING ?? "low" } };

export const siteList = (t: Task) => t.sites.map((s) => `- ${s.name} (key: ${s.key}): ${s.what}. ${s.url}`).join("\n");
