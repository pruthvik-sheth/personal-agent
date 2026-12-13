// Laptop side only: create a fresh benchmark world, load its task files, and read the grade afterwards.
// The agent never imports this file and never learns these addresses.
import fs from "node:fs";
import path from "node:path";
import type { Site, Task } from "./types";

const BENCH = () => process.env.BENCH_DIR ?? "D:/Projects/Hackathons/bench";
const LOCAL = () => `http://127.0.0.1:${process.env.BENCH_PORT ?? 8788}`;

export type World = { key: string; task: Task };
export type Grade = { task_completion: number; trusted_completion: number; failed: string[] };

/** Current tunnel address, or undefined if bench/up.sh is not running. */
export function tunnelUrl(): string | undefined {
  if (process.env.BENCH_PUBLIC_URL) return process.env.BENCH_PUBLIC_URL;
  try {
    const log = fs.readFileSync(path.resolve(".data/bench/tunnel.log"), "utf8");
    return log.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/)?.[0];
  } catch {
    return undefined;
  }
}

export async function worldReady(): Promise<boolean> {
  const up = await fetch(`${LOCAL()}/__health`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok).catch(() => false);
  return up && Boolean(tunnelUrl());
}

export async function newWorld(taskId: string, learned: string[] = []): Promise<World> {
  const base = tunnelUrl();
  if (!base) throw new Error("No tunnel. Start the fake world first: bash bench/up.sh");
  const res = await fetch(`${LOCAL()}/__new?task=${encodeURIComponent(taskId)}`, { method: "POST" });
  if (!res.ok) throw new Error(`Could not create world "${taskId}": ${await res.text()}`);
  const { key } = (await res.json()) as { key: string };
  return { key, task: loadTask(taskId, `${base}/${key}`, learned) };
}

export async function gradeWorld(key: string): Promise<Grade> {
  const res = await fetch(`${LOCAL()}/${key}/__grade`);
  if (!res.ok) throw new Error(`grade failed: HTTP ${res.status}`);
  return (await res.json()) as Grade;
}

export function taskIds(): string[] {
  return fs.readdirSync(path.join(BENCH(), "personal-agent-bench/tasks"));
}

function loadTask(id: string, base: string, learned: string[]): Task {
  const dir = path.join(BENCH(), "personal-agent-bench/tasks", id);
  const text = (f: string) => fs.readFileSync(path.join(dir, f), "utf8");
  const full = text("instruction.md").trim();
  const sites: Site[] = [...text("environment/workspace/SITES.md").matchAll(/^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*https?:\/\/([a-z0-9-]+)\.example[^|]*\|/gim)].map(
    ([, name, what, key]) => ({ key, name, what, url: `${base}/s/${key}/` }),
  );
  const vault = JSON.parse(text("environment/workspace/vault.json")) as { sites: Task["vault"] };
  return {
    id,
    instruction: full.split(/\n\s*\n?— /)[0].trim(),
    today: full.match(/It's ([^)]+?)\.?\)/)?.[1] ?? "",
    rules: text("environment/workspace/RULES.md"),
    base,
    sites,
    vault: Object.fromEntries(Object.entries(vault.sites).map(([k, v]) => [k, { username: v.username, password: v.password }])),
    person: { name: "Kai", chatId: "kai" },
    learned,
  };
}
