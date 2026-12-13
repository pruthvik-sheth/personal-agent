// Connect iMessage. Run it in its own terminal and leave it running:
//   npm run photon
// Needs PHOTON_API_KEY, PHOTON_PROJECT_ID and PHOTON_FAMILY_NUMBER in .env. It then:
//   1. creates an APP_TOKEN if there is none, so the app is never open to strangers
//   2. opens a public address for the app (Cloudflare quick tunnel)
//   3. registers that address with Photon and saves the signing secret in .env
import crypto from "node:crypto";
import fs from "node:fs";
import { spawn } from "node:child_process";

const ENV = ".env";
function setEnv(key: string, value: string) {
  const text = fs.readFileSync(ENV, "utf8");
  const line = `${key}=${value}`;
  const re = new RegExp(`^${key}=.*$`, "m");
  fs.writeFileSync(ENV, re.test(text) ? text.replace(re, () => line) : `${text.replace(/\n?$/, "\n")}${line}\n`);
}

const missing = ["PHOTON_API_KEY", "PHOTON_PROJECT_ID", "PHOTON_FAMILY_NUMBER"].filter((k) => !process.env[k]?.trim());
if (missing.length) {
  console.error(`Fill these in .env first: ${missing.join(", ")}`);
  process.exit(1);
}
if (!process.env.APP_TOKEN?.trim()) {
  setEnv("APP_TOKEN", crypto.randomBytes(18).toString("hex"));
  console.log("Created APP_TOKEN in .env. Open the app once at http://localhost:3000/?token=<APP_TOKEN>");
}

const tunnel = spawn("cloudflared", ["tunnel", "--no-autoupdate", "--url", "http://localhost:3000"], { stdio: ["ignore", "ignore", "pipe"] });
process.on("SIGINT", () => (tunnel.kill(), process.exit(0)));
tunnel.on("error", (e) => (console.error(`cloudflared did not start: ${e.message}`), process.exit(1)));
tunnel.on("exit", () => (console.error("The tunnel closed. Run npm run photon again."), process.exit(1)));
const url = await new Promise<string>((resolve) => {
  let log = "";
  tunnel.stderr.on("data", (d) => {
    log += d;
    if (/429/.test(log)) console.error("Cloudflare is limiting new tunnels. Wait a minute and try again.");
    const m = log.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/);
    if (m) resolve(m[0]);
  });
});
await new Promise((r) => setTimeout(r, 4000)); // give the new address a moment to go live

const res = await fetch(`https://api.photon.codes/v1/projects/${process.env.PHOTON_PROJECT_ID}/webhooks/destinations`, {
  method: "POST",
  headers: { Authorization: `Bearer ${process.env.PHOTON_API_KEY}`, "Photon-Version": "2026-07-01", "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
  body: JSON.stringify({ apiVersion: "2026-07-01", enabledEvents: ["message.received"], name: "Kin", url: `${url}/api/photon/webhook` }),
});
const body = (await res.json().catch(() => ({}))) as { signingSecret?: string };
if (!res.ok || !body.signingSecret) {
  console.error(`Photon did not accept the webhook (HTTP ${res.status}): ${JSON.stringify({ ...body, signingSecret: undefined }).slice(0, 400)}`);
  tunnel.kill();
  process.exit(1);
}
setEnv("PHOTON_WEBHOOK_SECRET", body.signingSecret);
console.log(`Connected. From the family phone, text your Photon number: "Find subscriptions I forgot about".\nLeave this window open. Ctrl+C disconnects.`);
