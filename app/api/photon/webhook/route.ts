// Photon inbound: "find subscriptions I don't use", "yes", "no", "status". Signed by Photon, accepted from the family only.
import { config } from "@/lib/config";
import { verifyStandardWebhook } from "@/lib/adapters/webhooks";
import { fromFamily, recordPhotonInbound, sendPhoton, type PhotonEvent } from "@/lib/adapters/photon";
import { handleInboundText } from "@/lib/inbound";

export const runtime = "nodejs";
const handled = new Set<string>();

export async function POST(req: Request) {
  const raw = await req.text();
  // Without a Photon key there is no signature to check, so this route stays closed unless PHOTON_MOCK=1 says otherwise.
  if (!config.photon.apiKey && process.env.PHOTON_MOCK !== "1") return new Response("Photon is not set up", { status: 404 });
  if (!config.photon.mock && !verifyStandardWebhook(config.photon.webhookSecret, req.headers, raw)) return new Response("bad signature", { status: 400 });
  const delivery = req.headers.get("webhook-id");
  if (delivery && handled.has(delivery)) return Response.json({ ok: true, duplicate: true });
  if (delivery) handled.add(delivery);
  const evt = JSON.parse(raw) as PhotonEvent;
  if (!fromFamily(evt)) return Response.json({ ok: true, ignored: "not from the family" });
  const text = recordPhotonInbound(evt);
  const reply = text ? await handleInboundText(text, "iMessage") : undefined;
  if (reply) await sendPhoton(reply);
  return Response.json({ ok: true });
}
