import { beforeEach, describe, expect, it, vi } from "vitest";

const evt = (handle?: string) => ({ type: "message.received", data: { object: { content: { text: "yes" }, sentBy: { handle } } } });

describe("who may talk to Kin over iMessage", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.PHOTON_API_KEY = "test";
    delete process.env.PHOTON_MOCK;
  });
  const load = async (family: string) => {
    process.env.PHOTON_FAMILY_NUMBER = family;
    return (await import("@/lib/adapters/photon")).fromFamily;
  };
  it("accepts the family number, however it is written", async () => expect((await load("+1 (415) 555-0123"))(evt("+14155550123"))).toBe(true));
  it("ignores other numbers and missing senders", async () => {
    const ok = await load("+14155550123");
    expect(ok(evt("+14155550199"))).toBe(false);
    expect(ok(evt())).toBe(false);
  });
  it("accepts nobody when no number is set", async () => expect((await load(""))(evt("+14155550123"))).toBe(false));
});
