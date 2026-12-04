---
title: "Why Agent Loops Can't Be While Loops"

date: 2026-11-05

permalink: /posts/why-agent-loops-cant-be-while-loops

topics:
  - agent
  - system-design

tags:
  - human-in-the-loop
  - durable-execution
  - idempotency
  - tool-calling
  - agent-architecture

header:
  teaser: /assets/images/post-covers/cover-why-agent-loops-cant-be-while-loops.jpg
  cover: mark
---

# Why I Wrote This

In my [previous post]({{ "/posts/what-an-agent-framework-decides-for-you" | relative_url }}), I argued that building your own agent engine means taking back four decisions: the loop, the context, the event protocol, and the state.

The loop looked like the easy one.

A ReAct loop is just this:

```python
while True:
    reply = call_model(messages)
    if not reply.tool_calls:
        break
    for call in reply.tool_calls:
        messages.append(run_tool(call))
```

Then I tried adding one feature: asking a human before sending an email.

That single feature broke the loop, and the rest of this post is what it took to fix it.

> **Once an agent can wait for a person, the loop stops being a loop and becomes a function over saved state.**

---

# Step 1: One Feature That Breaks Everything

Here is the scenario.

An agent is on turn 3. The model wants to call `send_email`. That tool needs the user's approval.

The user clicks "Approve" **tomorrow**.

Overnight, the server restarts once.

```mermaid
sequenceDiagram
  participant U as User
  participant S as Server
  participant M as Model API
  S->>M: Turn 3
  M-->>S: Call send_email(to, body)
  S->>U: Approve this email?
  Note over S: Waiting...
  Note over S: Server restarts overnight
  U->>S: Approve, the next morning
  S->>S: Where was I?
```

Where does the `while True` loop get stuck? And what has to be saved so the run can continue tomorrow?

---

# Step 2: My First Answer Was Half Right

My first answer seemed easy.

It gets stuck right before the tool runs, at the approval check.

To recover, save two things:

1. The **transcript**: every message so far.
2. The **status**: "running" or "waiting for approval."

The model is stateless, so the transcript is all it ever needs. The database survives restarts. So the run can always be rebuilt.

That reasoning is the foundation of everything that follows.

> **The model is stateless. If the transcript is saved, the run can be rebuilt.**

But it skips over something important.

## The Moment It Clicked

The question wasn't really *where* the loop gets stuck. It was *how* it's stuck.

In a `while True` loop, "being on turn 3, holding a pending `send_email` call" lives in local variables.

Local variables live on the **call stack**: the memory a running function uses to remember where it is.

A call stack can't be saved to a database. When the process dies, it's gone.

![A while loop keeps its state on the call stack; a step function keeps it in the database]({{ "/assets/images/posts/why-agent-loops-cant-be-while-loops/stack-vs-state.png" | relative_url }})

So "save the transcript and status" has a consequence I didn't see at first.

The loop itself has to change shape.

---

# Step 3: The Loop Becomes a Step Function

Instead of one long-running loop, the engine becomes a function that does one step at a time:

```python
def step(saved_state, incoming_event) -> new_state:
    ...
```

Each call reads the saved state, moves the run forward by one step, and writes the new state back.

The user clicking "Approve" is just an **event**.

Whichever server process receives that event loads the state, calls `step`, and carries on. It doesn't matter which process it is, or how many restarts happened in between.

```mermaid
%%{init: {"flowchart": {"nodeSpacing": 40, "rankSpacing": 70, "curve": "basis"}}}%%
flowchart TB
  S((start))
  R[Running]
  W[Waiting for approval]
  D[Done]
  E((end))

  S -->|user message| R
  R -->|next step| R
  R -->|risky tool| W
  W -->|user decision| R
  R -->|final reply| D
  D --> E
```

Each **next step** is a model reply or a tool result. **User decision** means approve, reject, or edit.

Nothing has to stay in memory while the run waits. A day-long wait costs nothing.

> **The run doesn't live in a process. It lives in the database, and a process only borrows it for one step.**

---

# Step 4: What the Saved State Really Needs

With that shape in mind, the transcript and the run's status are not enough.

**The status of every tool call, not just the run.**

Suppose the model asked for three tools at once. `search` and `read_file` have already run. `send_email` is waiting for approval.

If you only know "the run is waiting," then on recovery you can't tell which calls already ran. You'd run `search` and `read_file` again. For tools with side effects, that's a real bug.

So each tool call gets its own lifecycle.

```mermaid
stateDiagram-v2
  [*] --> Proposed: model asks for the call
  Proposed --> Approved: policy allows, or user approves
  Proposed --> Rejected: user rejects
  Approved --> Started: about to execute
  Started --> Done: result recorded
  Started --> Failed: error recorded
  Rejected --> [*]
  Done --> [*]
  Failed --> [*]
```

**The user's decision itself.**

The user might not simply approve. They might reject the call, or edit it: "send it to Bob instead."

A rejection shouldn't end the run. It goes back to the model as the tool's result, and the model decides what to do next.

**The version of the agent definition.**

Suppose you deploy a new version tonight, and the `send_email` arguments or the system prompt change. Tomorrow's resumed run needs to know which version it started on, or the saved tool calls may no longer match the code.

**Counters.**

Turn count and token budget have to be saved too. Otherwise every restart quietly resets the limits.

My original claim that "a restart doesn't matter" turned out to be true only in one case: when the run is sitting still, waiting.

The hard case is when it crashes while **running**.

---

# Step 5: Side Effects and the Crash Nobody Can See

A **side effect** is anything a tool does that changes the world outside your system: sending an email, charging a card, deleting a file.

Here's the hard case.

The user approved. The engine sends the `send_email` request. Before it can write the result to the database, the process is killed.

After the restart, the database says the call was **approved**, with **no result**.

Did the email go out? Should you send it again?

## I Used to Think the Answer Was an Atomic Operation

My instinct was that sending the email and recording "sent" should be **atomic**: they happen together or not at all, with nothing in between.

That's the right instinct. It's also impossible here.

Atomicity only works inside a single system, such as one transaction in one database.

The email is sent by the email provider's servers. The record lives in your database. Those are two independent systems, and there is no way to make both succeed or both fail together. This is a classic result in distributed systems.

So production systems stop trying to make it atomic. Instead, they make every possible crash **recognizable**.

---

# Step 6: Write Before, Write After

You can't write *after* a crash. But you can always write *before* the side effect.

1. Write `status = started` to the database.
2. Call the email API.
3. Write `status = done` along with the result.

This is the **write-ahead** idea: record what you're about to do before you do it.

A crash can happen between any two steps. But after a restart, there are only three things the database can say.

![Writing before and after the side effect turns every crash into one of three known states]({{ "/assets/images/posts/why-agent-loops-cant-be-while-loops/crash-windows.png" | relative_url }})

| What the database shows | What it means | What to do |
|---|---|---|
| No `started` | Crashed before step 1 | Safe to run |
| `done` | Everything finished | Skip it |
| `started`, no `done` | Crashed around step 2 or 3 | Unknown |

Writing first doesn't remove the uncertainty.

It squeezes all the uncertainty into one precise, recognizable state. Without it, you wouldn't even know whether you had *tried*.

---

# Step 7: Three Ways to Resolve "Unknown"

For the "started but not done" case, there are three tools.

**1. Idempotency keys (the best option).**

An **idempotency key** is a unique ID you send with a request. If the server sees the same key twice, it doesn't do the work again. It just returns the first result. Stripe's `Idempotency-Key` header works this way.

With a key, "unknown" becomes easy: just retry with the same key.

One detail matters a lot. Make the key something you can **recompute**, not something you generate and store:

```python
key = hash(run_id, tool_call_id)
```

If you generate a random key and crash before saving it, you've lost it. A recomputed key is always the same, so that gap disappears.

**2. Reconciliation.**

Not every API supports idempotency keys. Most email APIs won't deduplicate for you.

Then you ask the other system what happened. For email, you can set your own `Message-ID` header when sending. On recovery, search the sent folder for that ID. Found it? It went out. Not found? Send it.

**3. Ask a human.**

If neither works, mark the call as unknown and ask: "This email may already have been sent. Send it again?"

That's human-in-the-loop again, this time as the last line of defense.

```mermaid
flowchart TB
  S["Found: started, no done"] --> K{"Does the API accept an idempotency key?"}
  K -->|yes| R["Retry with the same recomputed key"]
  K -->|no| C{"Can we check the other system?"}
  C -->|yes| Q["Reconcile: look for our own ID"]
  C -->|no| H["Mark unknown and ask the user"]
```

The principle behind all three:

> **You can't get exactly-once. Get at-least-once plus idempotency, and the effect is the same.**

This isn't special to agents. LangGraph asks nodes to be idempotent because resuming re-runs them. Durable workflow engines like Temporal ask the same of their activities.

---

# Step 8: Redesigning the Tool Definition

All of this changes what a tool has to say about itself.

The first version of a tool in my head was four fields: name, description, argument schema, and a function.

Different tools now need different recovery strategies:

- `search` has no side effects. Just run it again.
- `send_email` has side effects. It needs a key or reconciliation.
- `charge_card` has serious side effects. It probably needs approval too.

The engine can't guess which is which. **The tool has to declare it.**

## Misconception: Every Tool Writes Its Own Records

My next idea was to give tools hooks at four points (before approval, after approval, before running, after running) where each tool author writes its own database records.

The problem: with a hundred tools, you'd get a hundred slightly different ways of writing `started` and `done`. Someone would get it wrong.

The better split is this.

| Job | Who does it | Example |
|---|---|---|
| Lifecycle records | **The engine** | proposed, approved, started, done, failed |
| Tool-specific recovery info | **The tool author** | the provider's external ID; where to look to reconcile |

The engine keeps all the records. Tool authors get two narrow openings:

- A **context** object passed to `execute`, carrying the precomputed idempotency key and a `ctx.checkpoint(data)` method for saving things like an external ID.
- An optional **`reconcile(ctx, saved)`** method, which the engine calls when it finds "started but not done" and asks: did this actually happen?

> **The engine keeps the books. The tool only answers, "How can I prove I did it?"**

## Misconception: The Approval Gate Belongs on the Tool

I also wanted a "gate" field on each tool: require user confirmation, or check that some database flag is true.

A detail I liked actually showed why that's wrong: the "always allow in this session" option.

The same `send_email` tool needs a confirmation pop-up in a chat app, but not in a trusted background job. Whether to ask depends on **who** is using the tool and **where**, not just on the tool.

So it splits into two layers.

```mermaid
flowchart LR
  T["Tool declares: read-only or write, required permission scopes"] --> P{"Policy decides"}
  X["Context: arguments, user, session, saved grants"] --> P
  P -->|allow| E["Execute"]
  P -->|ask| A["Ask the user"]
  P -->|deny| D["Return denial to the model"]
  A -.->|"always allow in this session"| G["Save a scoped grant"]
  G -.-> X
```

"Always allow" is a **grant** with a scope (once, this session, or forever), stored with the session or the user, not on the tool.

My "check a database flag" gate turns out to be just another policy rule.

## The Full Tool Definition

Putting it together:

| Group | Field | What the engine uses it for |
|---|---|---|
| Identity | `name`, `description`, `input_schema` | Shown to the model |
| Identity | `output_schema` (optional) | Validating results |
| Execution | `execute(args, ctx)` | Doing the work |
| Execution | `timeout` | Stopping one tool from stalling the run |
| Execution | `retry` | Retrying network blips; giving bad arguments back to the model |
| Execution | `parallel_safe` | Whether it can run alongside other calls |
| Execution | `cancellable` | Whether "stop" can interrupt it |
| Side effects | `side_effect`: none, write, or destructive | Choosing a recovery strategy |
| Side effects | `idempotent` | Whether a re-run is safe |
| Side effects | `reconcile()` | Checking what happened after a crash |
| Permissions | `required_scopes` | Input to the policy and to sign-in |
| Results | `max_result_size` and truncation | Keeping one result from flooding the context |
| Results | Separate output for the model and for the UI | Short text for the model, rich cards for people |
| Discovery | `defer_loading`, tags | Loading schemas only when needed, when there are hundreds of tools |

And the `ctx` passed into `execute` carries the run ID, the tool call ID, the idempotency key, the user's identity and credentials, a cancel signal, `emit_progress()`, and `checkpoint()`.

---

# My Mental Model

Each problem forced the next design decision.

```mermaid
flowchart TB
  H["Wait for a human, maybe for a day"] --> S["State moves from the call stack to the database"]
  S --> F["Loop becomes step(state, event)"]
  F --> L["Every tool call gets its own lifecycle"]
  L --> X["Side effects can't be atomic"]
  X --> W["Write before and after: crashes become recognizable"]
  W --> I["Resolve 'unknown' with keys, reconciliation, or a human"]
  I --> T["Tools declare side effects; the engine keeps the books"]
  T --> P["A separate policy decides allow, ask, or deny"]
```

> **An agent run is not a process. It's saved state that moves forward one event at a time, and every side effect is recorded before it happens.**

---

# What's Next

Once the run lives in saved state and moves forward on events, a new question appears.

The frontend also needs to see those events, live. What happens when the user closes the browser halfway through a run and opens it again five minutes later?

That turns out to change how you think about the transcript itself. That's the next post.

---

# Final Thought

I started by trying to add one approval button to a `while` loop.

The loop didn't survive.

What replaced it was a step function, a lifecycle for every tool call, and a habit of writing down what you're about to do before you do it.
