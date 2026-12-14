// Runs on disk, and the two things a person can do to one: start it, and answer its question.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import type { KinEvent } from "./types";

const ROOT = () => path.resolve(process.env.DATA_DIR ?? ".data", "kin");
const ID = /^[a-z0-9-]{6,60}$/;
export const newRunId = () => `${new Date().toISOString().slice(5, 19).replace(/[T:]/g, "-")}-${crypto.randomBytes(3).toString("hex")}`;
export const runDir = (id: string) => {
  if (!ID.test(id)) throw new Error("bad run id");
  return path.join(ROOT(), id);
};

/** Real runs saved with the repo, so the demo can be replayed without any service. */
const isRecorded = (id: string) => ID.test(id) && id.startsWith("recorded-");

export function readEvents(id: string): KinEvent[] {
  try {
    return fs
      .readFileSync(isRecorded(id) ? path.resolve("results/recorded", `${id}.jsonl`) : path.join(runDir(id), "events.jsonl"), "utf8")
      .split("\n")
      .flatMap((l) => {
        try {
          return l ? [JSON.parse(l) as KinEvent] : [];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}

export const listRuns = (): string[] => {
  try {
    const started = (id: string) => fs.statSync(path.join(ROOT(), id)).birthtimeMs;
    return fs.readdirSync(ROOT()).filter((d) => ID.test(d)).sort((a, b) => started(b) - started(a));
  } catch {
    return [];
  }
};

/** Questions still waiting for a person, newest run first. */
export function openAsks(): { runId: string; id: string; text: string }[] {
  return listRuns().slice(0, 5).flatMap((runId) => {
    const ev = readEvents(runId);
    if (ev.some((e) => e.type === "done")) return [];
    const answered = new Set(ev.flatMap((e) => (e.type === "answer" ? [e.id] : [])));
    return ev.flatMap((e) => (e.type === "ask" && e.channel === "human" && !answered.has(e.id) && !fs.existsSync(path.join(runDir(runId), `${e.id}.json`)) ? [{ runId, id: e.id, text: e.text }] : []));
  });
}

/** A yes, a no, or a correction in the person's own words. */
export type Answer = { approve: boolean } | { text: string };

/** Record an answer. Only a question that is really open can be answered, and only once. */
export function answer(runId: string, askId: string, a: Answer, by: string): boolean {
  if (!openAsks().some((a) => a.runId === runId && a.id === askId)) return false;
  const file = path.join(runDir(runId), `${askId}.json`);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...a, by }));
  fs.renameSync(tmp, file);
  return true;
}

export type StartOptions = { agent: "plain-v1" | "kin-v12"; task: string; where: "smol" | "laptop"; ask: "human" | "chat" };

/** Start a run in its own process, so an app reload can't kill a chore halfway. */
export function startRun(o: StartOptions): string {
  const id = newRunId();
  fs.mkdirSync(runDir(id), { recursive: true });
  const log = fs.openSync(path.join(runDir(id), "process.log"), "a");
  const child = spawn(
    process.execPath,
    ["--env-file-if-exists=.env", "--import", "tsx", "scripts/kin.ts", "--id", id, "--agent", o.agent, "--task", o.task, "--where", o.where, "--ask", o.ask],
    { cwd: process.cwd(), detached: true, windowsHide: true, stdio: ["ignore", log, log] },
  );
  child.unref();
  fs.closeSync(log);
  return id;
}
