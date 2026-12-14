// Turn an inbound family message into an action. Used by the Photon webhook.
import { answer, listRuns, openAsks, readEvents, startRun } from "./kin/runs";
import { parseApprovalReply } from "./adapters/webhooks";
import { worldReady } from "./kin/world";

export async function handleInboundText(text: string, by: string): Promise<string | undefined> {
  const reply = parseApprovalReply(text);
  if (reply) {
    const open = openAsks();
    if (!open.length) return "Nothing is waiting for your answer.";
    if (open.length > 1) return "Two questions are open. Please answer in the app.";
    // Kin itself confirms with a receipt once the change is proven, so no "done" message here.
    return answer(open[0].runId, open[0].id, reply.approve, by) ? (reply.approve ? "Okay, doing just that one thing now." : "Okay, leaving it alone.") : "That question is already closed.";
  }
  if (/^status\b/i.test(text.trim())) {
    const last = listRuns()[0];
    const ev = last ? readEvents(last) : [];
    const report = ev.findLast((e) => e.type === "report");
    return !last ? "No chores yet." : report?.type === "report" ? report.text : ev.some((e) => e.type === "done") ? "The last chore stopped before it finished." : "Still working on it.";
  }
  const words = text.toLowerCase();
  const task = /subscription|forgot|not using|don'?t use/.test(words) ? "cancel-unused-subscriptions" : /\brent\b/.test(words) ? "pay-rent" : /charge|dispute/.test(words) ? "dispute-unrecognized-charge" : undefined;
  if (!task) return `I can look for forgotten subscriptions, pay the rent, or look into a strange charge. Say "status" any time.`;
  if (openAsks().length) return "I'm still waiting for your yes or no on the last chore.";
  if (!(await worldReady())) return "The demo sites are offline right now.";
  startRun({ agent: "kin-v12", task, where: "smol", ask: "human" });
  return "On it. I'll only look for now, and ask you before anything changes.";
}
