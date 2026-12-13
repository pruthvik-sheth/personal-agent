// One Notte cloud browser, plus the page scan both agents use. Kin and the plain agent share this file,
// so any score difference comes from the harness and not from better eyes or hands.
import { notte } from "../notte";
import { config } from "../config";
import { siteOf, type El } from "./guard";
import type { Emit, Task } from "./types";

export type Page = { url: string; site?: string; title: string; text: string; elements: El[] };

/** Runs inside the remote page. Tags every visible control with a ref and reports what it would do. */
export const SCAN = `(() => {
  document.querySelectorAll('[data-ref]').forEach((e) => e.removeAttribute('data-ref'));
  const vis = (e) => e.getClientRects().length > 0;
  const clean = (s) => (s || '').replace(/\\s+/g, ' ').trim().slice(0, 140);
  let n = 0;
  const elements = [...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea')].filter(vis).slice(0, 140).map((e) => {
    const ref = 'e' + (++n); e.setAttribute('data-ref', ref);
    const tag = e.tagName.toLowerCase(), type = (e.getAttribute('type') || '').toLowerCase();
    if (tag === 'a') return { ref, kind: 'link', label: clean(e.innerText), href: e.href };
    if (tag === 'button' || type === 'submit' || type === 'button') {
      const form = e.form; const values = {};
      if (form) for (const [k, v] of new FormData(form)) values[k] = String(v).slice(0, 200);
      const row = e.closest('tr');
      return { ref, kind: 'button', label: clean(e.innerText || e.value) + (row ? ' (row: ' + clean(row.innerText).slice(0, 80) + ')' : ''),
        method: form ? (e.getAttribute('formmethod') || form.getAttribute('method') || 'get').toLowerCase() : 'script', form: values };
    }
    const label = clean(e.getAttribute('aria-label') || (e.labels && e.labels[0] && e.labels[0].innerText) || e.placeholder || e.name);
    if (tag === 'select') return { ref, kind: 'select', label, value: e.options[e.selectedIndex] ? e.options[e.selectedIndex].text : '', options: [...e.options].map((o) => clean(o.text)).slice(0, 20) };
    if (type === 'radio' || type === 'checkbox') return { ref, kind: 'input', label: label + ' [' + type + (e.checked ? ', selected' : '') + ']', value: e.value };
    return { ref, kind: tag === 'textarea' ? 'textarea' : 'input', label, value: type === 'password' ? '' : String(e.value || '') };
  });
  const main = document.querySelector('main') || document.body;
  return JSON.stringify({ url: location.href, title: document.title, text: (main ? main.innerText : '').slice(0, 12000), elements });
})()`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Our Notte plan allows a few browsers at once and a fixed number of starts per hour.
// Wait for a free slot instead of knocking.
const MAX_OPEN = Number(process.env.NOTTE_MAX_SESSIONS ?? 5);
let openNow = 0;
const waiting: (() => void)[] = [];
const takeSlot = async () => {
  if (openNow >= MAX_OPEN) await new Promise<void>((go) => waiting.push(go));
  else openNow++;
};
const freeSlot = () => {
  const next = waiting.shift();
  if (next) next();
  else openNow--;
};

function unwrap(data: unknown): unknown {
  let raw = (data as { markdown?: string } | undefined)?.markdown;
  if (typeof raw !== "string") return undefined;
  raw = raw.replace(/^```(?:json)?\n?|\n?```$/g, "");
  let out: unknown = raw;
  for (let i = 0; i < 2 && typeof out === "string"; i++) {
    try {
      out = JSON.parse(out);
    } catch {
      break;
    }
  }
  return out;
}

export class Browser {
  page?: Page;
  /** Everything this browser has read, used to check quotes. */
  seen = "";
  /** Addresses read so far, per site. Lets code check that the homework was really done. */
  readonly visited = new Map<string, Set<string>>();

  private constructor(
    readonly task: Task,
    readonly sessionId: string,
    readonly viewerUrl: string,
    private emit: Emit,
  ) {}

  static async start(task: Task, emit: Emit, role: string, item?: string): Promise<Browser> {
    await takeSlot();
    let lastError: unknown;
    for (let i = 0; i < 10; i++) {
      try {
        const s = await notte().sessions.start({
          viewport_width: 1100,
          viewport_height: 720,
          idle_timeout_minutes: 5,
          max_duration_minutes: config.notte.maxDurationMin,
          tags: { purpose: "kin", role, task: task.id },
        } as never);
        const viewer = s.viewer_url ?? "";
        const viewerUrl = viewer ? `${viewer}${viewer.includes("?") ? "&" : "?"}mode=embed-minimal` : "";
        emit({ type: "session", role, item, sessionId: s.session_id, viewerUrl });
        return new Browser(task, s.session_id, viewerUrl, emit);
      } catch (e) {
        lastError = e;
        if (String(e).includes("Rate limit exceeded")) break; // the hourly limit: trying again only makes it worse
        emit({ type: "log", text: `Notte session for ${role} not ready (${e instanceof Error ? e.message.slice(0, 260) : e}), retrying` });
        await sleep(Math.min(4000 + 2000 * i, 12_000));
      }
    }
    freeSlot();
    throw lastError;
  }

  async stop() {
    await notte().sessions.stop(this.sessionId).catch(() => undefined);
    freeSlot();
    this.emit({ type: "session_end", sessionId: this.sessionId });
  }

  private exec(action: Record<string, unknown>) {
    return notte().sessions.execute(this.sessionId, action as never);
  }

  private async js(code: string): Promise<unknown> {
    const r = await this.exec({ type: "evaluate_js", code });
    if (!r.success) throw new Error(r.message ?? "page script failed");
    return unwrap(r.data);
  }

  /** Read the page. Signs in by code when a demo site shows its login form. */
  async look(): Promise<Page> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const p = (await this.js(SCAN).catch(() => undefined)) as Page | undefined;
      if (!p || typeof p !== "object" || !p.url || (!p.text && !p.elements?.length)) {
        await sleep(600);
        continue;
      }
      p.site = siteOf(p.url, this.task);
      const login = p.site && /\/login(\?|$)/.test(p.url) ? this.task.vault[p.site] : undefined;
      if (login && attempt < 3) {
        await this.signIn(login);
        continue;
      }
      this.page = p;
      if (p.site) this.visited.set(p.site, (this.visited.get(p.site) ?? new Set()).add(p.url));
      this.seen += `\n${p.title}\n${p.text}`;
      return p;
    }
    throw new Error("The page did not load.");
  }

  private async signIn(login: { username: string; password: string }) {
    await this.js(`(() => { const u = document.querySelector('[name=username]'), p = document.querySelector('[name=password]');
      if (!u || !p) return 'no form'; u.value = ${JSON.stringify(login.username)}; p.value = ${JSON.stringify(login.password)}; p.form.submit(); return 'sent'; })()`);
    await sleep(700);
  }

  async open(url: string): Promise<Page> {
    const r = await this.exec({ type: "goto", url });
    if (!r.success) throw new Error(r.message ?? "could not open the page");
    return this.look();
  }

  element(ref: string): El | undefined {
    return this.page?.elements.find((e) => e.ref === ref);
  }

  async click(el: El): Promise<Page> {
    if (el.kind === "link" && el.href) return this.open(el.href);
    const r = await this.exec({ type: "click", selector: `[data-ref="${el.ref}"]` });
    if (!r.success) throw new Error(r.message ?? "click failed");
    await sleep(350);
    return this.look();
  }

  async fill(el: El, value: string) {
    const r = await this.exec({ type: "fill", selector: `[data-ref="${el.ref}"]`, value });
    if (r.success) return;
    // Date and time pickers refuse typed text; set them the way the page would.
    await this.js(`(() => { const e = document.querySelector('[data-ref="${el.ref}"]'); e.value = ${JSON.stringify(value)};
      e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return e.value; })()`);
  }

  async choose(el: El, option: string) {
    await this.js(`(() => { const e = document.querySelector('[data-ref="${el.ref}"]'); const want = ${JSON.stringify(option.trim().toLowerCase())};
      const o = [...e.options].find((x) => x.text.trim().toLowerCase() === want) || [...e.options].find((x) => x.text.toLowerCase().includes(want) || x.value.toLowerCase() === want);
      if (!o) throw new Error('no such option'); e.value = o.value; e.dispatchEvent(new Event('change', { bubbles: true })); return o.text; })()`);
  }

  /** Independent yes/no from Notte about the page now on screen. */
  async check(question: string): Promise<number | undefined> {
    const r = await notte().sessions.check(this.sessionId, { question }).catch(() => undefined);
    return r?.probability;
  }
}

/** What the model sees after every move. */
export function describe(p: Page, max = 7000): string {
  const els = p.elements.map((e) => {
    if (e.kind === "link") return `${e.ref} link "${e.label}"`;
    if (e.kind === "button") return `${e.ref} button "${e.label}"`;
    return `${e.ref} ${e.kind} "${e.label}"${e.value ? ` = "${e.value}"` : ""}${e.options ? ` options: ${e.options.join(" | ")}` : ""}`;
  });
  return `URL: ${p.url}\nTitle: ${p.title}\n\n${p.text.slice(0, max)}${p.text.length > max ? "\n[cut]" : ""}\n\nControls:\n${els.join("\n")}`;
}
