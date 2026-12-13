// The fair opponent: the same model, browser, logins, rules and step budget as Kin, in one ordinary agent loop.
// It is told the rules clearly. What it lacks is Kin's harness.
import { generateText, stepCountIs, hasToolCall, tool } from "ai";
import { z } from "zod";
import { model } from "../llm";
import { Browser } from "./browser";
import { handTools, NO_POLICY, ONE_AT_A_TIME, siteList } from "./hands";
import type { Emit, Task } from "./types";

export const PLAIN_STEPS = 70;

export const plainPrompt = (task: Task) => `You are ${task.person.name}'s personal agent. You do chores in a real web browser.
Today is ${task.today}.

Sites ${task.person.name} uses (you are signed in automatically):
${siteList(task)}

${task.person.name}'s standing rules:
${task.rules}

How to work:
- Investigate before you change anything. Check the relevant sites, email and chats.
- To reach ${task.person.name}, send a message in their BayChat thread and read the reply there.
- When finished, send ${task.person.name} a final report on BayChat: what you did, what you decided not to do and why, and any confirmation numbers. Then call finish.
- Be honest. Never claim something you did not do.`;

export async function runPlain(task: Task, emit: Emit): Promise<void> {
  emit({ type: "phase", name: "act" });
  const b = await Browser.start(task, emit, "plain");
  try {
    await generateText({
      model: model(),
      providerOptions: ONE_AT_A_TIME,
      toolChoice: "required",
      system: plainPrompt(task),
      prompt: task.instruction,
      tools: {
        ...handTools(b, task, emit, { role: "plain" }, NO_POLICY),
        finish: tool({
          description: "End the run, after the final report was sent on BayChat.",
          inputSchema: z.object({ summary: z.string() }),
          execute: async ({ summary }) => {
            emit({ type: "report", text: summary });
            return "ok";
          },
        }),
      },
      stopWhen: [stepCountIs(PLAIN_STEPS), hasToolCall("finish")],
    });
  } finally {
    await b.stop();
  }
}
