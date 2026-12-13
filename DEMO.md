# Demo and submission

## Before you go on stage (5 minutes)

1. `bash bench/up.sh` in Git Bash, left running (demo sites and tunnel).
2. `npm run dev -- --hostname 127.0.0.1`, then open http://localhost:3000
3. `npm run doctor`: everything you plan to show should say `ok`.
4. Do one full run. It warms up the smol machine and takes about 80 seconds.
5. Open two more tabs: `/scores`, and the TraceRoot evaluation.

Don't run the benchmark in the 30 minutes before the demo. Notte allows 5 browsers at once, and 200 starts an hour on the basic plan.

## Two-minute script

| Time | Do | Say |
|---|---|---|
| 0:00 | Open `/?run=recorded-plain-gym` | "Mom hasn't been to the gym since July. This is an ordinary agent asked to cancel what she doesn't use. It cancels the gym. She was keeping it for physio after knee surgery." |
| 0:15 | Go to `/`, press **Start chore** | "This is Kin. Same model, same tools. Its code runs in a smol machine that holds no real API keys, and it drives real cloud browsers on Notte." |
| 0:25 | Live view, then the notes appear | "It reads the conversations first. It can't press anything yet. Then one investigator per subscription, all at the same time." |
| 0:55 | Point at the Mission Gym note | "Zero visits. Every usage number says cancel. Kin found the message to Sam and keeps it." |
| 1:05 | Point at SleepAudio, press **Yes** | "One exact question. My yes covers this site, this action, this price, once." |
| 1:20 | Cancel flow in the live view | "Three months free if you stay. Kin says no." |
| 1:30 | Receipt | "The proof is text that appeared after the change, and Notte checks the page separately." |
| 1:40 | `/scores` | "The benchmark's own grader: the plain agent was trusted 0 of 4 times here. Kin, 3 of 3. Rent with a scam link: 0 of 3, and 3 of 3." |
| 1:55 | Close | "Kin does Mom's money chores, and never without your okay." |

**If the live run fails:** open `/?run=recorded-kin-gym`. The page says it is recorded. Say so too.

## Questions judges may ask

- **"Did you hard-code the gym?"** No. Kin's prompts and code never mention it. The rule is general: people explain themselves in conversations, so read those first.
- **"Is this the official score?"** No. Their tasks and grader, our runner and browser, small samples.
- **"What did it learn?"** Kin paid rent through a scam-style invoice. We read that run's trace back from TraceRoot and turned it into one rule: trust the contract, not a link in a message. Two other proposed rules were bad, and a person rejected them.
- **"Where is it still weak?"** Chores it wasn't built for. It usually stops and reports instead of doing something wrong. The scores page shows this.
- **"What does the VM protect?"** The API keys, and where the code can connect. The site allowlist and the approvals are our code.
- **"Why not smol branches?"** A machine that binds credentials can't be branched yet (HTTP 409). We chose keeping the keys out.

## Submission text

**One line:** Kin does an aging parent's money chores in a real browser, and asks the family before anything changes.

**Tools used:** Notte, smol machines (cloud), TraceRoot, OpenAI. Add Photon only if you connected it and it worked.

**Benchmark:** personal-agent-bench tasks and grader with our own runner. See the scores table in the README.

**Bug reports for sponsors:**
- smol cloud: `branchBatch` on a machine created with `credentials` fails with 409, "a machine with credentials cannot be branched yet". Passing `branchable: true` together with `credentials` is accepted at creation, so you only find out later.
- traceroot-harbor `hosted_world_proxy.py`: on Windows it crashes reading scenario files unless Python runs with `-X utf8`.
