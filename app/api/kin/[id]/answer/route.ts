import { answer } from "@/lib/kin/runs";

export const runtime = "nodejs";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { askId, approve, text } = (await req.json()) as { askId?: string; approve?: boolean; text?: string };
  const words = typeof text === "string" ? text.trim().slice(0, 500) : "";
  if (typeof askId !== "string" || (!words && typeof approve !== "boolean")) return Response.json({ error: "bad request" }, { status: 400 });
  return answer(id, askId, words ? { text: words } : { approve: approve === true }, "the family app") ? Response.json({ ok: true }) : Response.json({ error: "That question is no longer open." }, { status: 409 });
}
