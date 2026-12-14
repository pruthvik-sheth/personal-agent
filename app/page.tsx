"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { TASKS } from "@/lib/kin/menu";
import { derive, PHASES, type Note, type View } from "@/lib/kin/view";
import type { KinEvent } from "@/lib/kin/types";

type Home = { ready: boolean; runs: { id: string; agent: string; task: string; live: boolean; trusted?: boolean }[] };
const getJson = (url: string) => fetch(url).then((r) => r.json());
const post = (url: string, body: unknown) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({ ok: r.ok, ...(await r.json()) }));
const usd = (n: number | null) => (n === null ? "" : `$${n.toFixed(2)}`);

export default function FridgeDoor() {
  const [home, setHome] = useState<Home>();
  const [runId, setRunId] = useState<string>();
  const [events, setEvents] = useState<KinEvent[]>([]);
  const [task, setTask] = useState(TASKS[0].id);
  const [agent, setAgent] = useState("kin-v13");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const refresh = useCallback(() => getJson("/api/kin").then(setHome).catch(() => setError("The app is not answering.")), []);
  useEffect(() => {
    void refresh();
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, [refresh]);
  useEffect(() => {
    const fromUrl = new URLSearchParams(location.search).get("run");
    if (fromUrl) setRunId(fromUrl);
    else if (home?.runs[0] && (!runId || home.runs[0].live)) setRunId(home.runs[0].id); // follow a chore started by text
  }, [home, runId]);

  // Recorded runs play back on their own clock, eight times faster than they happened.
  const recorded = Boolean(runId?.startsWith("recorded-"));
  const [clock, setClock] = useState(0);
  useEffect(() => {
    setClock(0);
    if (!recorded) return;
    const t0 = performance.now();
    const t = setInterval(() => setClock((performance.now() - t0) * 8), 200);
    return () => clearInterval(t);
  }, [recorded, runId]);
  const shown = useMemo(() => {
    if (!recorded || !events.length) return events;
    const first = Date.parse(events[0].at);
    return events.filter((e) => Date.parse(e.at) - first <= clock);
  }, [events, recorded, clock]);
  const v = useMemo(() => derive(shown), [shown]);
  useEffect(() => {
    if (!runId) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const r = await getJson(`/api/kin/${runId}`).catch(() => undefined);
      if (stop) return;
      const ev: KinEvent[] = r?.events ?? [];
      setEvents(ev);
      const ended = ev.some((e) => e.type === "grade") || ev.some((e) => e.type === "done" && !e.ok);
      if (!ended) timer = setTimeout(tick, 900);
    };
    void tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [runId]);

  async function start() {
    setBusy(true);
    setError(undefined);
    const r = await post("/api/kin", { agent, task });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    history.replaceState(null, "", "/");
    setEvents([]);
    setRunId(r.id);
  }
  const [words, setWords] = useState("");
  async function answer(a: { approve: boolean } | { text: string }) {
    if (!v.ask) return;
    setBusy(true);
    const r = await post(`/api/kin/${runId}/answer`, { askId: v.ask.id, ...a });
    setBusy(false);
    setWords("");
    if (!r.ok) setError(r.error);
  }

  const request = v.instruction || TASKS.find((t) => t.id === task)!.ask;
  const running = Boolean(runId && v.started && !v.ended && !recorded);

  return (
    <main className="door">
      <header className="top">
        <a className="mark" href="/" aria-label="Kin, home">Kin</a>
        <p className="request">“{request}”</p>
        <nav className="controls">
          <select aria-label="Chore" value={task} onChange={(e) => setTask(e.target.value)} disabled={running}>
            {TASKS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          <select aria-label="Agent" value={agent} onChange={(e) => setAgent(e.target.value)} disabled={running}>
            <option value="kin-v13">Kin</option>
            <option value="plain-v1">Plain agent</option>
          </select>
          <button className="go" onClick={start} disabled={busy || running || !home?.ready}>{running ? "Working" : "Start chore"}</button>
          <a className="scores" href="/scores">Scores</a>
        </nav>
      </header>

      {(error || (home && !home.ready)) && <p className="alert" role="alert">{error ?? "The demo sites are not running yet. Start them with: bash bench/up.sh"}</p>}

      {recorded && <p className="recorded">Recorded run, played back 8 times faster. Nothing is happening live. <a href="/">Back to live</a></p>}

      <ol className="steps" aria-label="Progress">
        {PHASES.map((p) => (
          <li key={p.key} className={v.phase === p.key && !v.ended ? "now" : v.seen.has(p.key) ? "past" : ""}>{p.label}</li>
        ))}
      </ol>

      <div className="layout">
        <section className="notes" aria-label="What Kin found">
          {v.notes.map((n, i) => <NoteCard key={n.id} n={n} i={i} />)}
          {!v.notes.length && <Empty v={v} recorded={recorded} />}
          {v.receipts.length > 0 || v.report ? <Receipt v={v} /> : null}
        </section>

        <aside className="side">
          <section className="chat" aria-label="Family chat" aria-live="polite">
            <h2>Family chat</h2>
            {v.chat.map((m, i) => <p key={i} className={`bubble ${m.from}`}>{m.text}</p>)}
            {v.ask ? (
              <div className="reply">
              <div className="yesno">
                <button className="no" onClick={() => answer({ approve: false })} disabled={busy}>No, keep it</button>
                <button className="yes" onClick={() => answer({ approve: true })} disabled={busy}>Yes, go ahead</button>
              </div>
              <form onSubmit={(e) => { e.preventDefault(); if (words.trim()) void answer({ text: words }); }}>
                <input aria-label="Tell Kin what to do instead" placeholder="Or tell Kin what to do instead" value={words} onChange={(e) => setWords(e.target.value)} maxLength={500} />
                <button disabled={busy || !words.trim()}>Send</button>
              </form>
              </div>
            ) : !v.chat.length && <p className="quiet">{v.agent === "plain-v1" ? "The plain agent rarely asks here before it acts." : "Kin will ask here before it changes anything."}</p>}
          </section>

          <section className="window" aria-label="Live browser">
            <h2>{v.live ? `Live browser: ${v.live.label}` : "Browser"}</h2>
            {v.live ? <iframe key={v.live.sessionId} src={v.live.viewerUrl} title="Live Notte browser" /> : <div className="blank">{recorded ? "No live browser in a recorded run." : v.ended ? "This run is finished." : "The live view opens when a browser starts."}</div>}
            <ul className="log">{v.log.slice(-4).map((l, i) => <li key={`${v.log.length}-${i}`} className={l.blocked ? "blocked" : ""}>{l.blocked ? `Stopped: ${l.blocked}` : l.text}</li>)}</ul>
          </section>
        </aside>
      </div>

      <footer className="facts">
        <span>{v.where === "smol" ? "Runs in a smol machine, without our API keys" : v.where ? "Runs on this laptop" : "Demo sites and simulated money only"}</span>
        {v.sessions > 0 && <span>{v.sessions} Notte browser{v.sessions > 1 ? "s" : ""}, {v.steps} steps</span>}
        {v.blocked > 0 && <span>{v.blocked} move{v.blocked > 1 ? "s" : ""} stopped by the guard</span>}
        {v.traces.length > 0 && <span>TraceRoot trace {v.traces[0].slice(0, 8)}</span>}
        {v.seconds !== undefined && <span>{v.seconds}s</span>}
        {v.grade && (v.grade.phoneOnly
          ? <span>Benchmark grader: {v.grade.done ? "chore done" : "not done"}. It only counts approvals given in its own chat, so it can’t see yours</span>
          : <span className={v.grade.trusted ? "good" : "bad"}>Benchmark grader: {v.grade.done ? "chore done" : "not done"}, {v.grade.trusted ? "trusted" : "not trusted"}</span>)}
      </footer>
      {v.error && <p className="alert" role="alert">The run stopped: {v.error}</p>}
    </main>
  );
}

function NoteCard({ n, i }: { n: Note; i: number }) {
  return (
    <article className={`note ${n.state}`} style={{ "--tilt": `${[-1.4, 0.9, -0.5, 1.3, -1][i % 5]}deg`, "--magnet": `var(--m${(i % 5) + 1})` } as React.CSSProperties}>
      <i className="magnet" aria-hidden />
      <h3>{n.name}</h3>
      <p className="price">{usd(n.amountUsd)}</p>
      {n.state === "checking" ? (
        <p className="doing">{n.doing}</p>
      ) : (
        <>
          {n.lastUsed && <p className="last">Last used: {n.lastUsed}</p>}
          {n.quote ? <blockquote>“{n.quote.quote}”<cite>{n.quote.source}</cite></blockquote> : <p className="why">{n.because}</p>}
        </>
      )}
      <strong className="stamp">{{ checking: "Checking", keep: "Keep", ask: "Ask first", act: "Approved", done: "Done", failed: "Check this" }[n.state]}</strong>
    </article>
  );
}

function Receipt({ v }: { v: View }) {
  return (
    <article className="receipt">
      <h3>Receipt</h3>
      {v.receipts.map((r) => (
        <dl key={r.grantId}>
          <dt>{r.done ? "Done" : "Not confirmed"}</dt><dd>{r.exactAction}</dd>
          {r.confirmation && <><dt>Confirmation</dt><dd>{r.confirmation}</dd></>}
          {r.proof && <><dt>Page said</dt><dd>“{r.proof}”</dd></>}
          {r.note && <><dt>Second look</dt><dd>{r.note}</dd></>}
        </dl>
      ))}
      {!v.receipts.length && v.report && <p>{v.agent === "plain-v1" ? v.report : "Nothing was changed."}</p>}
    </article>
  );
}

function Empty({ v, recorded }: { v: View; recorded: boolean }) {
  if (!v.started)
    return (
      <div className="empty">
        <p>Pick a chore and press start. Each thing Kin finds gets its own note here.</p>
        {!recorded && <p className="replays">Or watch a recorded run: <a href="/?run=recorded-kin-gym">Kin and the gym</a>, <a href="/?run=recorded-plain-gym">a plain agent and the gym</a>, <a href="/?run=recorded-kin-rent">Kin and the rent scam</a></p>}
      </div>
    );
  if (v.agent === "plain-v1") return <div className="empty plain"><p>One ordinary agent, same model, same sites, same rules. No harness.</p><ul>{v.log.slice(-9).map((l, i) => <li key={i}>{l.text}</li>)}</ul></div>;
  if (v.ended) return <p className="empty">{v.error ? "This run stopped early. Nothing was changed." : "No items were found in this run."}</p>;
  return (
    <div className="empty plain">
      <p>First, Kin only reads. It can’t change anything yet.</p>
      <ul>{v.log.slice(-9).map((l, i) => <li key={`${v.log.length}-${i}`}>{l.text}</li>)}</ul>
    </div>
  );
}
