// Signature checks for inbound webhooks. Small and dependency-free so they are easy to test.
import crypto from "node:crypto";

const safeEqual = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Standard Webhooks (used by Photon): base64 HMAC-SHA256 over `${id}.${timestamp}.${body}`, secret "whsec_<base64>". */
export function verifyStandardWebhook(secret: string, headers: Headers, rawBody: string, toleranceSec = 300): boolean {
  const msgId = headers.get("webhook-id");
  const ts = headers.get("webhook-timestamp");
  const sigs = headers.get("webhook-signature");
  if (!secret || !msgId || !ts || !sigs) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > toleranceSec) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = crypto.createHmac("sha256", key).update(`${msgId}.${ts}.${rawBody}`).digest("base64");
  return sigs.split(" ").some((s) => safeEqual(s.split(",")[1] ?? "", expected));
}

/** "yes 3fa9c1" / "no 3fa9c1" / "approve" → decision. Used for replies over iMessage. */
export function parseApprovalReply(text: string): { approve: boolean; id?: string } | undefined {
  const m = text.trim().match(/^(yes|y|approve|ok|no|n|deny|reject)\b\s*([a-z0-9_]+)?/i);
  if (!m) return undefined;
  return { approve: /^(yes|y|approve|ok)$/i.test(m[1]), id: m[2] };
}
