// Messages in and out, in a small JSON file. Runs live in .data/kin (see lib/kin/runs.ts).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { config } from "./config";

export type Message = { id: string; channel: "photon" | "email"; direction: "in" | "out"; text: string; from?: string; at: string; mocked?: boolean };
type DB = {
  messages: Message[];
  /** Where to send Photon updates. Captured from the first message the family sends. */
  photonSpace?: { spaceId: string; senderId?: string };
};
const file = () => path.resolve(config.dataDir, "messages.json");

export function read(): DB {
  try {
    return { messages: [], ...JSON.parse(fs.readFileSync(file(), "utf8")) };
  } catch {
    return { messages: [] };
  }
}

/** Read-modify-write. Atomic rename so a crash never leaves half a file. */
export function update<T>(fn: (db: DB) => T): T {
  const db = read();
  const out = fn(db);
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  const tmp = `${file()}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, file());
  return out;
}

export const id = (prefix: string) => `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
export const now = () => new Date().toISOString();
