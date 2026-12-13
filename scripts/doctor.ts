// Check your setup in 5 seconds: which keys are set, and whether Notte answers.
//   npm run doctor
import { config } from "@/lib/config";

const line = (ok: boolean | "mock", name: string, note = "") =>
  console.log(`${ok === "mock" ? "mock" : ok ? " ok " : "MISS"}  ${name}${note ? `  ${note}` : ""}`);

let notteOk = false;
if (config.notte.apiKey) {
  const r = await fetch("https://api.notte.cc/profiles?page_size=1", { headers: { Authorization: `Bearer ${config.notte.apiKey}` } }).catch(() => undefined);
  notteOk = r?.ok ?? false;
}
line(notteOk, "Notte", notteOk ? "" : "set NOTTE_API_KEY (https://console.notte.cc/apikeys)");

const base = process.env.LLM_BASE_URL;
const llmKey =
  config.llm.provider === "anthropic"
    ? process.env.ANTHROPIC_API_KEY
    : base
      ? process.env.LLM_API_KEY || process.env.OPENAI_API_KEY
      : process.env.OPENAI_API_KEY;
line(Boolean(llmKey), `LLM (${config.llm.provider}${base ? ` via ${new URL(base).host}` : ""}, ${config.llm.model})`, llmKey ? "" : "set OPENAI_API_KEY");
line(config.traceroot.enabled, "traceroot", config.traceroot.enabled ? "" : "optional: TRACEROOT_API_KEY (runs still keep a local step log)");
line(config.photon.mock ? "mock" : true, "Photon", config.photon.mock ? "messages are logged, not sent" : config.photon.family.length ? "" : "set PHOTON_FAMILY_NUMBER or every message is ignored");
line(Boolean(process.env.SMOL_CLOUD_TOKEN), "smol cloud", process.env.SMOL_CLOUD_TOKEN ? "" : "set SMOL_CLOUD_TOKEN, or run with --where laptop");
const { worldReady } = await import("@/lib/kin/world");
line(await worldReady(), "demo sites", (await worldReady()) ? "" : "start them with: bash bench/up.sh");
process.exit(notteOk && llmKey ? 0 : 1);
