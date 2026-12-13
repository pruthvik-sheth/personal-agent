import { readEvents } from "@/lib/kin/runs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-z0-9-]{6,60}$/.test(id)) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ events: readEvents(id) });
}
