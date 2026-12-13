// All configuration lives here. Every value comes from the environment (see .env.example).
const num = (v: string | undefined, d: number) => (v && !Number.isNaN(Number(v)) ? Number(v) : d);
const bool = (v: string | undefined) => v === "1" || v === "true";

export const config = {
  notte: {
    apiKey: process.env.NOTTE_API_KEY ?? "",
    // Session length cap in minutes. 15 is the most our current Notte plan allows; raise it after an upgrade.
    maxDurationMin: num(process.env.NOTTE_MAX_DURATION_MIN, 15),
  },
  llm: {
    provider: process.env.LLM_PROVIDER ?? "openai",
    model: process.env.LLM_MODEL ?? "gpt-5.4-mini",
  },
  photon: {
    apiKey: process.env.PHOTON_API_KEY ?? "",
    projectId: process.env.PHOTON_PROJECT_ID ?? "",
    webhookSecret: process.env.PHOTON_WEBHOOK_SECRET ?? "",
    // Space (conversation) the agent reports to. Set after the first inbound message, or by hand.
    spaceId: process.env.PHOTON_SPACE_ID ?? "",
    // Who may start chores and say yes. Phone numbers or Apple Account emails, comma-separated.
    family: (process.env.PHOTON_FAMILY_NUMBER ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    mock: bool(process.env.PHOTON_MOCK) || !process.env.PHOTON_API_KEY,
  },
  traceroot: { enabled: Boolean(process.env.TRACEROOT_API_KEY) && process.env.TRACEROOT_ENABLED !== "false" },
  appUrl: process.env.APP_URL ?? "http://localhost:3000",
  dataDir: process.env.DATA_DIR ?? ".data",
};
