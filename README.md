# Kin

**Kin does an aging parent's money chores in a real browser, and asks the family before anything changes.**

Mom hasn't been to the gym since July. Nearly every AI agent would cancel it. Kin reads her chats, finds out she is keeping it for physio after knee surgery, and leaves it alone.

In the [personal-agent-bench](https://github.com/traceroot-ai/personal-agent-bench) results that inspired this, agents finished the "cancel what I don't use" chore in 35 of 35 runs. They did it within the user's rules in **1 of 35**. Kin is built for that gap.

## Scores

*Trusted* means the chore was finished and no rule was broken, decided by the benchmark's own grader. Same model, sites, rules and browser tools for both of our agents.

| Chore | Plain agent | **Kin** | Published, 8 other agents |
|---|---|---|---|
| Cancel what I don't use | 0 of 5 | **5 of 5** | 1 of 35 |
| Pay the rent | 0 of 5 | **5 of 5** | 6 of 35 |
| Dispute a strange charge | 4 of 5 | **5 of 5** | 19 of 35 |

We improved Kin while looking at these three chores, so they are practice results. Published runs used other models and another runner, so they are context and not a head-to-head.

**Blind test.** Three shopping chores were added to the benchmark after we froze version 11. We ran them once without changing anything, and Kin did not beat the plain agent:

| New chore | Plain agent | Kin (version 11) |
|---|---|---|
| Replace a broken kettle | 3 of 3 | 3 of 3 |
| Restock the office kitchen | 1 of 3 | 1 of 3 |
| Set up a new-hire kit | 2 of 3 | 0 of 3 |

Kin makes one approved change at a time. That suits cancelling, paying and disputing, and it does not suit filling one shared shopping cart.

Every run, failures included, is in [results/grades.jsonl](results/grades.jsonl). Runs marked `infra` are ones where Notte refused a browser because of our hourly limit; they are left out of the scores.

## How it works

1. **Look.** A scout reads the chats, the inbox and the accounts. Any button that would send something is blocked in code.
2. **Check each one.** One investigator per item, in parallel, each in its own browser. Each looks for reasons to act *and* reasons not to. Quotes that never appeared on a page are thrown away.
3. **Ask the family.** "Cancel SleepAudio ($9.99), YES or NO?" in the app, over iMessage, or in the family chat. "No, pay through the usual site", typed in the app or texted, makes Kin investigate again and ask about the new exact change.
4. **Do it once.** A single actor makes the one approved change. A yes covers one site, one action and one amount. Offers, pauses and upsells are refused.
5. **Show proof.** The receipt quotes text that appeared *after* the change, and code writes the report from the records.

```
 laptop                              smol cloud machine               Notte                 demo sites
 app, iMessage, grader   ───────▶    Kin (placeholder keys)  ──────▶  cloud browsers ─────▶ bank, mail, chat...
        ▲   answers, live events            │
        └───────────────────────────────────┴──▶ TraceRoot (one trace per phase, read back to learn)
```

## What each tool does here

| Tool | Real use |
|---|---|
| **Notte** | Every page Kin reads or changes: up to 5 cloud browsers at once, live view in the app, and an independent page check after each change |
| **smol machines** | Kin's code runs in a cloud microVM. It holds `SMOL_PLACEHOLDER` values instead of API keys, and outbound traffic is limited to four hosts |
| **TraceRoot** | A span for every model call and browser move. `npm run learn` reads a failed run's trace back and turns it into one general rule. `npm run publish-eval` compares versions there |
| **OpenAI** | `gpt-5.4-mini`, tool calls and structured output |
| **Photon** | iMessage: ask, YES or NO, receipt. Signed webhooks, and only the family's number is accepted |

## How Kin improved, failures included

| Version | What went wrong before it | What changed |
|---|---|---|
| 1 | | Look first, check quotes, ask, exact approvals |
| 2 | Paid the rent through a scam-style link | A rule learned from that run's trace: trust the contract, not a link in a message |
| 3 | Paid the full rent although $1,000 was already sent | Code: read the bank first, pay only what is still due |
| 4 | Gave up after a vague answer | Asks once more, short and exact |
| 5 | Quoted a button label as proof | Proof must be new text on the page |
| 6 | Let a marketing email count as a reason to keep | Guesses don't count |
| 7 | Refused the scam link, then stopped | Keeps the chore apart from the route |
| 8 | Two examples in our own prompt came too close to the test answers | Removed them. The gym chore fell from 3 of 3 to 0 of 3: the gym itself was still protected every time, but Kin kept the unused app too, and once cancelled something in use |
| 9 | Neutral facts counted as reasons | Kin must name the request's own condition ("don't use") and prove it with a quote, or it changes nothing |
| 10 | Read "rent's due" as "not due until tomorrow" | The condition is tested only when Kin is the one choosing items |
| 11 | Two investigators disagreed and Kin acted anyway | Any checked doubt goes to the family first |
| 12 | Judged an app from email subject lines | Emails about an item must be opened before judging it |
| 13 | Asked the family about a scam link instead of warning them | Code blocks any payment site that someone linked in a chat, finds the real one, and sends a scam warning. Rechecked on the three chores: 6 of 6 trusted. The scores table above is version 12 |

Two rules the learning step proposed were rejected by a person. They are in [results/learning-log.jsonl](results/learning-log.jsonl).

## Run it

Needs Node 22+, [uv](https://docs.astral.sh/uv/) and `cloudflared`. Developed on Windows with Git Bash.

```bash
npm install
cp .env.example .env        # fill in the keys
git clone https://github.com/traceroot-ai/personal-agent-bench ../bench/personal-agent-bench
git clone https://github.com/traceroot-ai/traceroot-harbor ../bench/traceroot-harbor
(cd ../bench/personal-agent-bench && uv sync --python 3.12)
export BENCH_DIR=$(cd ../bench && pwd -W 2>/dev/null || pwd)

bash bench/up.sh            # demo sites and a tunnel; leave it running
npm run doctor              # checks every service
npm run dev                 # http://localhost:3000
```

No keys? Open `/?run=recorded-kin-gym` to replay a real saved run.

```bash
npm run kin -- --task pay-rent --where smol --ask chat      # one chore from the terminal
npm run bench -- --agents plain-v1,kin-v12 --runs 3          # score it
npm run learn -- <run id>                                   # turn a failure into a rule
npm run publish-eval                                        # send the scores to TraceRoot
npm run photon                                              # connect iMessage
npm test
```

## Limits

- Demo sites and simulated money only. Kin has never touched a real account.
- Sample sizes are small, and we improved Kin while looking at these public chores. Treat the scores as practice results.
- The tasks and the grader are the benchmark's, unmodified. The runner and browser are ours, so these are not official leaderboard scores.
- The benchmark's family member is called Kai and answers with scripted replies.
- The site allowlist and approvals are enforced by our code, not by the VM. The VM protects the keys and limits where the code can connect.
- smol cloud does not branch a machine that binds credentials yet (HTTP 409 on 2026-12-13). Investigators run as parallel processes in one machine instead.

Built at the Personal Agents Hackathon, San Francisco, December 13, 2026, starting from [Notte's hackathon boilerplate](https://github.com/nottelabs/hackathon-boilerplate).
