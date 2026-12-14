import { listRuns, openAsks, readEvents, startRun } from "@/lib/kin/runs";
import { worldReady } from "@/lib/kin/world";
import { TASKS } from "@/lib/kin/menu";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const runs = listRuns().slice(0, 12).map((id) => {
    const ev = readEvents(id);
    const start = ev.find((e) => e.type === "start");
    const grade = ev.find((e) => e.type === "grade");
    return {
      id,
      agent: start?.type === "start" ? start.agent : "",
      task: start?.type === "start" ? start.task : "",
      live: !ev.some((e) => e.type === "done"),
      trusted: grade?.type === "grade" ? grade.trusted : undefined,
    };
  });
  return Response.json({ ready: await worldReady(), runs });
}

export async function POST(req: Request) {
  const b = (await req.json()) as { agent?: string; task?: string; where?: string };
  if (!TASKS.some((t) => t.id === b.task)) return Response.json({ error: "Unknown chore." }, { status: 400 });
  if (!(await worldReady())) return Response.json({ error: "The demo sites are not running. Start them with: bash bench/up.sh" }, { status: 503 });
  if (openAsks().length) return Response.json({ error: "Kin is waiting for your answer on another chore." }, { status: 409 });
  const agent = b.agent === "plain-v1" ? "plain-v1" : "kin-v12";
  const id = startRun({ agent, task: b.task!, where: b.where === "laptop" ? "laptop" : "smol", ask: "human" });
  return Response.json({ id });
}
