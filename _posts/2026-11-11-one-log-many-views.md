---
title: "One Log, Many Views: Streaming, Reconnects and Compaction in an Agent Engine"

date: 2026-11-11

permalink: /posts/one-log-many-views

topics:
  - agent
  - system-design

tags:
  - event-sourcing
  - streaming
  - server-sent-events
  - context-compaction
  - prompt-caching
  - agent-architecture

header:
  teaser: /assets/images/post-covers/cover-one-log-many-views.jpg
  cover: mark
---

# Why I Wrote This

In the [previous post]({{ "/posts/why-agent-loops-cant-be-while-loops" | relative_url }}), the agent loop became a function:

```python
def step(saved_state, incoming_event) -> new_state:
    ...
```

The run lives in a database and moves forward one event at a time.

That solved crashes and day-long approvals. But two other parts of the engine were still fuzzy for me:

- **Streaming.** The user wants to watch the agent work, live. Then they close the browser and come back.
- **Context compaction.** The conversation gets too long, and old turns have to be summarized.

At first these looked like unrelated problems.

They turned out to have the same answer.

> **Keep one append-only log of events. Everything else (the transcript, the live stream, what the model sees) is a view computed from it.**

---

# Step 1: Two Different Streams

When people say an agent "streams," they usually mean two separate things. I used to mix them up.

**Inbound: model to engine.**

Model APIs stream their output with **Server-Sent Events (SSE)**: one long HTTP response that delivers small chunks as they're generated.

The engine has to stitch those chunks back together. Text is easy. Tool calls are harder, because the arguments arrive as fragments of JSON (**partial JSON**) and can't be run until they're complete.

**Outbound: engine to user.**

This is your own **event protocol**. It isn't just "a stream of text." The frontend needs to know when text arrives, when a tool starts, how its arguments are filling in, what it returned, when a turn ends, and when the run pauses for approval.

And it covers the **whole run**, across many model calls, not just one.

```mermaid
flowchart LR
  M["Model API"] -->|"SSE chunks, partial JSON"| E["Engine: assemble and run"]
  E -->|"Your event protocol"| F["Frontend"]
  subgraph IN["Inbound: defined by the provider"]
    M
  end
  subgraph OUT["Outbound: defined by you"]
    F
  end
```

This post is about the outbound side, and about where those events come from.

---

# Step 2: The Problem of the Closed Browser

Here's the scenario that forced the design.

The user starts a long run. Halfway through, they close the browser. Five minutes later, they open it again.

The agent might still be working. Or it might have stopped to wait for approval.

The user needs to see three things:

1. Everything the agent already did
2. What it's doing right now
3. Live updates from here on

So how do the live stream and the saved transcript relate? Which one comes from which?

## I Used to Think They Were Two Parallel Things

My first instinct was actually right: the transcript is built from the stream of events.

Then I talked myself out of it.

If the browser is closed, nobody is consuming the stream. Yet when the user comes back, the transcript is up to date. So the two must be independent, I reasoned. One feeds the UI live. The other gets saved whenever a turn finishes.

**Two parallel things, with different consumers.**

That model has two holes.

**Hole 1: it assumes the run already finished.**

If the transcript only updates when a turn ends, a user who returns mid-turn sees a five-minute-old state. Everything happening in the current turn is invisible. Then a whole block of text appears at once.

**Hole 2: two writers means two versions of the truth.**

The stream pushes one copy. The database stores another. If either write fails, or they happen in a different order, the UI and the database disagree.

That's the same problem as the email in the previous post: two systems, with no way to update both atomically.

> **Different consumers don't mean different sources.**

---

# Step 3: The Event Log Is the Single Source of Truth

The fix is to have exactly one thing that gets written: an **event log**.

- Every event (text arrived, tool started, tool finished, approval requested) is **appended** to the log with an increasing sequence number.
- Nothing in the log is ever changed or deleted.
- The log is stored on the **backend**. That copy is the truth. The browser only holds the events it has received so far, as a local cache.

Everything else is computed from the log.

The **transcript** is what you get by reading the log from the start and applying each event in order. This is called a **fold**, the same idea as a reducer in Redux. It can be cached as a snapshot, but it's always derived data.

The **live stream** to the browser is just a subscription to the log: "tell me about new events as they're appended."

![The event log in the middle; the UI and the model each get their own projection]({{ "/assets/images/posts/one-log-many-views/event-log-architecture.png" | relative_url }})

This pattern has a name: **event sourcing**. You store what happened, and compute the current state from it.

---

# Step 4: Reconnecting Is Just Replaying

With a numbered log, reconnecting becomes simple.

The browser says: "The last event I have is #1000."

The server's log is at #1050. It sends #1001 to #1050, then switches to live delivery.

SSE already supports this. A client that reconnects can send a `Last-Event-ID` header with the last ID it received.

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Server
  participant L as Event log
  B->>S: Reconnect, Last-Event-ID 1000
  S->>L: Read events after 1000
  L-->>S: Events 1001 to 1050
  S-->>B: Replay 1001 to 1050
  Note over B,S: Caught up
  L-->>S: New event 1051 appended
  S-->>B: Push 1051 live
```

There are two cases.

| Situation | What the browser has | What the server sends |
|---|---|---|
| A brief network drop | Events 1 to 1000 | Only 1001 onward |
| A new device, or a page refresh | Nothing | A **snapshot** folded up to event N, then N+1 onward |

The snapshot avoids replaying thousands of events from #1 every time.

## The Run Must Not Live Inside the Connection

This leads to a conclusion that matters more than any of the details.

A common first implementation runs the agent loop **inside the HTTP request handler**. The user closes the browser, the connection drops, and the run is killed with it.

Instead, the run happens in a background **worker** that writes events to the log. The browser's connection is only a **subscriber**.

So the user can disconnect, reconnect, or watch from a phone and a laptop at the same time. The run doesn't notice.

> **A connection watches a run. It never owns one.**

---

# Step 5: Not Every Token Belongs in the Database

Writing every single token to a durable database is expensive.

So in practice, the log has two tiers.

```mermaid
flowchart TB
  E["Engine emits events"] --> C{"Coarse or fine?"}
  C -->|"message done, tool call, tool result, status change"| D["Durable event log"]
  C -->|"token-by-token text"| R["Fast temporary stream, e.g. Redis Streams"]
  D --> B["Browser"]
  R --> B
```

- **Coarse events** (a message finished, a tool was called, a tool returned, the status changed) go to durable storage.
- **Token deltas** go to fast, temporary storage that's only used for live delivery.

If a user reconnects in the middle of a message, the server sends the partial text assembled so far in one piece, then continues live.

---

# Step 6: Tools That Run in the Browser

This model also cleared up something I had been confused about: agents that need the browser.

Sometimes a tool can only run in the frontend. The data might exist only after the page has computed and rendered it. Or the tool might need the browser's own runtime.

## I Used to Think That Meant the Whole Agent Had to Live in the Browser

If the tool needs the browser, I reasoned, then the agent has to run in the browser. And if the user closes the tab, the agent dies.

Both reasons for needing the browser were real. The conclusion wasn't.

## The Moment It Clicked: Separate the Brain From the Hands

The loop (the brain) can stay on the backend. Only the specific tool (the hands) runs in the browser.

```mermaid
sequenceDiagram
  participant W as Worker
  participant L as Event log
  participant B as Browser
  W->>L: Append tool_call, executor = client
  Note over W: Run status = waiting
  L-->>B: Push tool_call event
  B->>B: Run the tool in the browser
  B->>L: Append tool_result event
  L-->>W: New event triggers step(state, event)
  W->>W: Continue the run
```

Look at the shape of that. It's **exactly the same as human approval**.

Both hand control to something outside the engine, then wait for an event to come back. Approval waits for a person. A browser tool waits for a browser.

If the user closes the tab, the run simply sits in `waiting`, saved on the backend. When they reopen it and reconnect, the frontend sees a pending browser tool call, runs it, and sends the result.

> **"Wait for a human" and "wait for the browser" are the same mechanism.**

An agent whose loop truly runs in the browser does stop when the page closes. You can sync its log to the backend so it resumes later, but it can't run while the tab is closed. It also needs a backend proxy for the model API, since an API key can't be shipped to the browser. Those are the real costs of a browser-only design.

---

# Step 7: Compaction Without Losing History

Now the second problem.

A long run grows until the transcript is huge, say 500,000 tokens. Eventually you have to **compact**: replace the oldest 80% with a summary so the model has room to keep working.

What exactly gets changed?

## I Used to Think the Summary Went Into the Transcript

The event log clearly shouldn't change. It's the record of what happened.

What the model sees clearly has to change, since that's the point.

So I assumed the summary would be written into the transcript.

But the UI shows the conversation from the transcript too. If the transcript were rewritten, the user would watch their history turn into a summary. That's not acceptable either.

I was stuck because I assumed there was **one** transcript.

## Compaction Is an Event

The answer is to treat compaction as just another event in the log:

```
... #1000  #1001 [compaction: covers #1 to #1000, summary="..."]  #1002 ...
```

Then fold the same log in two different ways.

![The same log folded two ways: the UI keeps full history, the model gets the summary]({{ "/assets/images/posts/one-log-many-views/two-folds.png" | relative_url }})

- **The UI's fold**: on a compaction event, draw a "context compacted here" divider. Show the full history as usual.
- **The model's fold**: on a compaction event, replace events #1 to #1000 with the summary.

There's no such thing as "the" transcript. There are several **projections** of one log.

The UI and the model *should* see different things. What looked like a conflict was the whole point of the design.

> **Compaction doesn't change what happened. It changes what the model is shown.**

One subtle point. Keeping the full log does not mean the model can still answer "what was the first thing I said?" After compaction, the model only sees the summary. To answer that, it needs a tool that searches the history. Keeping the log only makes that *possible*.

---

# Step 8: Compaction and the Prompt Cache

Compaction has a cost that's easy to miss.

**Prompt caching** lets the provider reuse its work for the start of your input, as long as that start (the **prefix**) is byte-for-byte identical to last time.

Any change at position *k* invalidates the cache for everything after *k*. Compaction rewrites the oldest part of the context, so it invalidates nearly everything.

Each compaction is a full cache miss. So the question becomes *how often* and *when*.

**1. Use hysteresis: compact rarely, and thoroughly.**

**Hysteresis** means using a different threshold to start an action than to stop it.

Trigger compaction at, say, 70% of the context window, but compact all the way down to around 30%. If you only compact back to 69%, the next turn triggers it again, and every turn becomes a cache miss.

![Compacting to just under the trigger causes a cache miss almost every turn; compacting deeply causes only a few]({{ "/assets/images/posts/one-log-many-views/compaction-hysteresis.png" | relative_url }})

One thorough compaction costs one cache miss, spread over many turns that follow.

**2. Compact when the cache is already cold.**

Cached prefixes expire. On Anthropic's API, the default lifetime is five minutes. If a user comes back after twenty minutes, the cache is already gone. Compacting now costs nothing extra.

**3. Compact at a turn boundary.**

Compaction is itself a model call, and it takes time. Do it between turns, not in the middle of a chain of tool calls.

---

# My Mental Model

Every piece of the engine is now either something that **produces events** or something that **reads a projection** of the log.

```mermaid
flowchart TB
  subgraph Producers["Everything that happens is an event"]
    U["User message"]
    A["Approval or rejection"]
    BT["Browser tool result"]
    MR["Model reply and tool results"]
    CP["Compaction"]
  end
  LOG["Event log: append-only, numbered, on the backend"]
  U --> LOG
  A --> LOG
  BT --> LOG
  MR --> LOG
  CP --> LOG
  LOG --> UIV["UI view: full history"]
  LOG --> MV["Model view: summaries replace old turns"]
  LOG --> RP["Reconnect: replay from a sequence number"]
  LOG --> RC["Crash recovery: rebuild state by folding"]
```

The pieces from both posts now connect:

- A user clicking "Approve" is an event.
- `step(state, event)` consumes events and produces new ones.
- Crash recovery is replaying the log.
- Reconnecting is replaying from a sequence number.
- Compaction is an event that one projection treats differently.

> **Store what happened, once. Compute every view from it.**

---

# What's Next

Compaction raises a question this design can't answer by itself.

How do you know a summary is *good*? A bad summary can quietly drop a constraint the user gave an hour ago, and the agent will confidently break it.

Testing that is harder than it sounds. That's the next post.

---

# Final Thought

I started with two problems that seemed unrelated: a user closing the browser, and a context growing too long.

Both were solved by the same move.

Stop treating the transcript as the truth. Keep a log of what happened, and let each reader (the user, the model, a reconnecting tab) compute the view it needs.
