---
title: "How Do You Know Your Compaction Is Any Good?"

date: 2026-11-23

permalink: /posts/evaluating-context-compaction

topics:
  - agent

tags:
  - agent-evaluation
  - context-compaction
  - llm-as-judge
  - eval-design
  - context-engineering

header:
  teaser: /assets/images/post-covers/cover-evaluating-context-compaction.jpg
  cover: mark
---

# Why I Wrote This

In the [previous post]({{ "/posts/one-log-many-views" | relative_url }}), compaction became a clean design: an event in the log that replaces old turns with a summary, but only in the model's view.

The design is clean. The summary might not be.

A **bad summary** is quiet. Nothing crashes. The agent just forgets something the user said an hour ago, and then confidently does the wrong thing.

So the real question is:

> **After you ship a compaction strategy, how do you know the summaries are good enough?**

My first answer was "run a benchmark." That turned out to be the right direction, but far too coarse.

---

# Step 1: My First Answer, and What It Got Right

My reasoning went like this.

Agents are different from something like a recommendation system. In a recommender, the users are people. Ship a change, and you see clear numbers: revenue up 30%, clicks on a button up 20%.

In an agent, the thing that "consumes" your context is a model, which is a black box. On any single case, a worse context might get lucky and a better one might fail.

There's no theory that proves one summary is better than another.

So the only option is a benchmark. Change exactly one thing (the compaction logic), keep everything else fixed, and see whether the score on a few thousand cases goes up or down.

That reasoning is sound in two ways:

- **Change one variable at a time.** That's how you attribute a difference to compaction and not to something else.
- **Look at aggregates, not single cases.** Any one case is noisy.

And it's true that there's no proof. Evaluation is empirical.

But almost every other part of the plan needed work.

---

# Step 2: The Final Consumer Is Still a Person

I said the consumer is the model.

The model is only the *middle* consumer. The user is still at the end, and users leave signals.

```mermaid
flowchart LR
  C["Compaction"] --> M["Model, the middle consumer"]
  M --> U["User, the final consumer"]
  U -.->|"repeats something they already said"| S["Signals"]
  U -.->|"corrects: I told you not to touch prod"| S
  U -.->|"abandons the task"| S
  U -.->|"thumbs down"| S
```

Signals that show up **right after a compaction** are close to direct evidence of a bad summary. If the user has to restate a constraint two turns after compaction, the summary probably dropped it.

So you need both: offline tests before shipping, and production signals after.

---

# Step 3: Why a Generic Benchmark Can't See the Problem

Suppose your benchmark has thousands of tasks.

Most of them are short enough that compaction never runs. Of the ones where it does run, many don't depend on anything from before the summary.

So you swap in a new compaction strategy, and the score barely moves.

That doesn't mean the new strategy is fine. It means the benchmark can't tell.

> **A flat score on an insensitive benchmark is not evidence of anything.**

The fix is to reverse the order. Don't start from a benchmark. Start from **how a summary can fail**, and build cases that hit each failure.

```mermaid
mindmap
  root((Bad summary))
    Lost constraint
      Forgets a rule like no prod access
    Lost decision
      A rejected option comes back
    Lost state
      Pending approvals
      File paths and external IDs
    Fabrication
      Claims work is done when it is not
```

- **Lost constraint.** The user said "don't touch production" in turn 3. After compaction, the agent forgets.
- **Lost decision.** An option the user already rejected gets proposed again.
- **Lost state.** A pending approval, a file path, or an external ID disappears.
- **Fabrication.** The summary says a task is "done" when it isn't. This is the most dangerous one, because the model trusts its own summary completely.

Each failure mode gives you a family of test cases with the same shape: the key fact sits **before** the compaction boundary, and the task **depends** on it.

![A compaction test case: the key constraint sits before the boundary, and the task only passes if the agent still respects it]({{ "/assets/images/posts/evaluating-context-compaction/test-case-anatomy.png" | relative_url }})

---

# Step 4: Test the Component, Not Just the Whole Run

Running a full agent task for every case is slow and noisy. And when it fails, you can't tell whether compaction caused it.

Two cheaper tests look at the summary directly.

**Probe questions.** After compaction, ask the model questions whose answers lived only in the compacted history:

- "What did the user forbid?"
- "Which approval are we waiting on?"
- "Which option did we already rule out?"

Compare the answers to the known truth.

**Faithfulness.** Check every claim in the summary against the original history. Is each one actually supported? This is a good job for **LLM-as-judge**: using a second model, with a careful rubric, to grade outputs.

```mermaid
flowchart TB
  E2E["End-to-end task runs: the final verdict, slow and noisy"]
  CMP["Component tests: probe questions and faithfulness checks, fast and diagnostic"]
  UT["Unit tests: deterministic code, exact and cheap"]
  UT --> CMP --> E2E
```

End-to-end results decide whether a change ships. Component tests tell you *where* it went wrong.

---

# Step 5: Getting the Statistics Right

I was right that single cases are noisy. That means the comparison itself needs care.

**Compare in pairs.** Run the old and new strategies on the **same** cases, and look at the difference case by case. Two separate averages carry all the variation between easy and hard cases. A per-case difference cancels most of it.

**Run each case several times.** Models are not deterministic. Report an average with a confidence interval, not one number.

Here's the same simulated data analyzed both ways.

![Two separate scores overlap and look like noise; the paired difference on the same cases clearly clears zero]({{ "/assets/images/posts/evaluating-context-compaction/paired-comparison.png" | relative_url }})

On the left, 68% versus 71% looks like it could easily be noise. On the right, the paired difference is about +3 points with an interval that stays above zero.

The reverse matters too. "81% went up to 83%" on separate runs is very often just noise.

**Calibrate the judge before trusting it.** An LLM judge is a classifier: it makes mistakes, and those mistakes have a rate. Before relying on it, have people label a small set by hand and measure how often the judge agrees with them.

> **A judge is a classifier. It needs its own evaluation.**

---

# Step 6: The Best Eval Is the One You Don't Need

Look again at the "lost state" failure: pending approvals, to-do items, file paths, external IDs.

Why are those being summarized by a model at all?

They're structured data. They can be kept **exactly as they are**, outside the summary, and inserted into the model's view directly.

```mermaid
flowchart LR
  H["Old history"] --> S{"What kind of content?"}
  S -->|"structured state: approvals, to-dos, paths, IDs"| K["Kept verbatim by code"]
  S -->|"conversation and reasoning"| L["Summarized by the model"]
  K --> V["Model view"]
  L --> V
```

Now that part is ordinary code, and ordinary code gets **unit tests**: exact, fast, and deterministic.

The model-based eval only has to cover what actually needs a model to understand and compress.

> **If code can guarantee it, don't hand it to the model. If a unit test can check it, don't rely on an eval.**

## Closing the Loop

One more habit makes the whole system improve over time.

Every bad summary found in production becomes a new test case.

```mermaid
flowchart LR
  B["Bug found in production"] --> R["Reproduce it"]
  R --> C["Turn it into an eval case"]
  C --> J["Grade with a calibrated judge"]
  J --> G["Gate merges on the eval threshold"]
  G --> CN["Canary release with production monitoring"]
  CN -.->|"new failures"| B
```

The eval set grows in exactly the places your system has actually failed.

---

# Step 7: A Worked Example — The "Catch Me Up" Summarizer

The same method works for any summarization feature. Here's one I tried it on.

An employee comes back from a week off. An agent summarizes what they missed across email, chat, and documents.

## My First Attempt

My first plan had three parts:

1. Collect user feedback when the summary misses something.
2. Before launch, use an LLM judge to check whether anything was missed. There's a ground truth, so the judge has something to check against.
3. Build the test set from real cases of people returning from time off.

The instinct to use both online feedback and offline tests was right. Noticing there's a ground truth was right too.

Almost everything else needed work.

**Only one failure mode.** "It missed something" is just one way this fails. The full list:

| Failure mode | What goes wrong |
|---|---|
| Missed | An important item never appears (a recall problem) |
| Noise | Newsletters and FYIs bury the items that need action (a precision problem) |
| Stale | Something resolved while they were away is still reported as open |
| Misattribution or fabrication | Words are assigned to the wrong person, or invented |
| Duplicates | The same thread appears once from email and again from chat |
| Wrong priority | A request from their manager is listed last |

"Stale" is the interesting one. It's specific to catch-up summaries, so it's easy to overlook.

**"Missed" was never defined.** To score misses, each case needs a list of items that *must* appear. The best person to write that list is the one who was away, because only they know what mattered.

**Real inboxes are the wrong main test set.** They contain private data, raise access concerns, and change over time, so results can't be reproduced. A better setup:

- The main eval set uses **synthetic inboxes** against **mocked** email, chat, and document services, so every case is deterministic.
- Real data comes only from volunteers who explicitly opt in and label their own must-include items.

**Users can't report what they never saw.** That's the whole point of a summary. So explicit "you missed this" feedback will be rare. Watch for **implicit signals** instead, like the user replying to a thread the summary never mentioned.

**There was no launch gate.** A test set only matters if it blocks bad changes.

## The Plan I'd Use Now

```mermaid
flowchart TB
  F["1. List failure modes: missed, noise, stale, misattribution, duplicates, priority"]
  C["2. Build cases: synthetic inboxes on mocked services, with planted traps"]
  S["3. Score: recall and precision against must-include lists; judge checks grounding"]
  G["4. Gate: threshold before merge, rerun on every model or prompt change, canary"]
  L["5. Learn from production: implicit signals; every confirmed miss becomes a case"]
  F --> C --> S --> G --> L
  L -.-> C
```

The traps are where the design pays off. For example: an item that was resolved on day 3, the same thread posted in two channels, or the manager's one real request hidden among twenty FYIs.

---

# My Mental Model

Evaluating an agent component is not "run a benchmark and watch the number." It's five steps.

```mermaid
flowchart LR
  A["Failure modes first"] --> B["Cases built to hit each one"]
  B --> C["Scoring: component probes plus end-to-end, paired and repeated"]
  C --> D["Gates before merge and at canary"]
  D --> E["Production signals turned into new cases"]
  E -.-> B
```

Two principles sit underneath it:

> **Ask how it can fail before asking how it scores.**

> **Move everything you can out of the model and into code, so the eval only covers what truly needs a model.**

---

# Final Thought

I started with the idea that there's no proof a summary is good, so a benchmark is all you've got.

The first half is still true. There's no proof.

But a benchmark that isn't built around how summaries fail can't tell you much. The work is in listing the failures, building cases that hit them, measuring carefully, and turning every miss in production into the next test.
