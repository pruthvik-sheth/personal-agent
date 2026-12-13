// Optional shared-secret gate. Set APP_TOKEN before you expose the app (tunnel, deploy):
// open /?token=<APP_TOKEN> once and a cookie keeps you in. Webhooks stay open; they verify signatures.
import { NextResponse, type NextRequest } from "next/server";

export function proxy(req: NextRequest) {
  // A page on another site must not be able to press YES for the family.
  const from = req.headers.get("sec-fetch-site");
  const webhook = req.nextUrl.pathname.startsWith("/api/photon/");
  if (req.method !== "GET" && !webhook && from && from !== "same-origin") return new NextResponse("Cross-site request refused", { status: 403 });
  const token = process.env.APP_TOKEN;
  // Reached through a public tunnel without a token set: serve the signed webhook and nothing else.
  if (!token && !webhook && (req.headers.has("cf-ray") || req.headers.has("cf-connecting-ip"))) return new NextResponse("Set APP_TOKEN first.", { status: 401 });
  const path = req.nextUrl.pathname;
  if (!token || webhook) return NextResponse.next();
  if (req.nextUrl.searchParams.get("token") === token) {
    const res = NextResponse.redirect(new URL(path, req.url));
    res.cookies.set("app_token", token, { httpOnly: true, sameSite: "lax", secure: req.nextUrl.protocol === "https:" });
    return res;
  }
  if (req.cookies.get("app_token")?.value === token) return NextResponse.next();
  return new NextResponse("Unauthorized. Open /?token=<APP_TOKEN> once.", { status: 401 });
}

export const config = { matcher: ["/((?!_next/|favicon.ico).*)"] };
