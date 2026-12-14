import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

describe("answering Kin by text", () => {
  let dir: string;
  beforeEach(() => {
    vi.resetModules();
    process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "kin-"));
    dir = path.join(process.env.DATA_DIR, "kin", "run-one");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "events.jsonl"), `${JSON.stringify({ at: "", type: "ask", id: "ask1", channel: "human", text: "Pay?", target: "Water", amountUsd: 5 })}\n`);
  });
  const send = async (text: string) => (await import("@/lib/inbound")).handleInboundText(text, "phone");
  const saved = () => JSON.parse(fs.readFileSync(path.join(dir, "ask1.json"), "utf8"));

  it("takes a bare yes or no", async () => {
    await send("Yes!");
    expect(saved()).toEqual({ approve: true, by: "phone" });
  });
  it("passes a correction on word for word, even when it starts with no or yes", async () => {
    for (const text of ["No, use the usual site", "Yes but only $3"]) {
      fs.rmSync(path.join(dir, "ask1.json"), { force: true });
      await send(text);
      expect(saved()).toEqual({ text, by: "phone" });
    }
  });
  it("does not count 'status' as an answer, and takes only one answer", async () => {
    await send("status");
    expect(fs.existsSync(path.join(dir, "ask1.json"))).toBe(false);
    await send("no");
    expect(await send("yes")).toContain("Nothing is waiting");
    expect(saved().approve).toBe(false);
  });
});
