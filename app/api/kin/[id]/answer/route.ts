import { answer } from "@/lib/kin/runs";

export const runtime = "nodejs";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { askId, approve } = (await req.json()) as { askId?: string; approve?: boolean };
  if (typeof askId !== "string" || typeof approve !== "boolean") return Response.json({ error: "bad request" }, { status: 400 });
  return answer(id, askId, approve, "the family app") ? Response.json({ ok: true }) : Response.json({ error: "That question is no longer open." }, { status: 409 });
}
