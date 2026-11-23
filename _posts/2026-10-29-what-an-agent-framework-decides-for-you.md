---
title: "What an Agent Framework Decides for You"

date: 2026-10-29

permalink: /posts/what-an-agent-framework-decides-for-you

topics:
  - agent
  - ai-infra

tags:
  - langchain
  - langgraph
  - agent-framework
  - react-agent
  - human-in-the-loop
  - prompt-caching

header:
  teaser: /assets/images/post-covers/cover-what-an-agent-framework-decides-for-you.jpg
  cover: mark
---

# Why I Wrote This

Our first agent was built on LangChain and LangGraph.

It worked. We shipped with it.

Later we moved to an in-house engine. Now we maintain the core pieces ourselves: the agent loop, human approval, and streaming.

Whenever that comes up, people ask the same question. I kept asking it too.

> **What does building your own actually buy you? Where does the "flexibility" come from?**

"Flexibility" is a vague word. I wanted a concrete answer.

Here is the one I ended up with.

> **A framework makes decisions for you, and those decisions land exactly where an agent needs the most control.**

Building your own engine is mostly about taking those decisions back.

To see why, we first need a clear picture of what an agent is.

---

# Step 1: What an Agent Actually Is

A language model API is **stateless**.

Every call is a brand new conversation. You send a list of messages, and you get one reply back. The model remembers nothing between calls.

An **agent** is the program wrapped around that API that lets it do multi-step work.

Two ideas make this possible.

**Tool calling.** You describe some functions to the model: a name, a short description, and a JSON schema for the arguments. Instead of answering directly, the model can reply with "call `search` with these arguments." Your code runs the function and sends the result back.

**The ReAct loop.** ReAct stands for *reason + act*. The model thinks, picks a tool, looks at the result, and repeats until it has an answer.

```mermaid
sequenceDiagram
  participant U as User
  participant A as Agent loop
  participant M as Model API
  participant T as Tools
  U->>A: Question
  loop Until the reply has no tool calls
    A->>M: All messages so far
    M-->>A: Reply, maybe with tool calls
    A->>T: Run the tool calls
    T-->>A: Tool results
    A->>A: Append results to the messages
  end
  A-->>U: Final answer
```

On every call, the model knows only what is in that message list.

That list is called the **context**.

The surprising part is how small this is. The core loop fits in a few hundred lines of code.

So what does a framework add on top?

---

# Step 2: Where a Framework Sits

A framework like LangChain sits between your code and the model API.

It gives you its own message types, prompt templates, converters for each model provider, and a prebuilt agent loop. LangGraph adds a graph runtime that saves state between steps.

```mermaid
flowchart TB
  subgraph App["Your application"]
    Biz["Business logic and UI"]
  end
  subgraph FW["Framework layer"]
    Loop["Prebuilt agent loop and hooks"]
    Graph["Graph runtime, checkpoints, stream modes"]
    Msg["Message types and provider converters"]
  end
  subgraph API["Model provider"]
    M["Model API"]
  end
  Biz --> Loop
  Loop --> Graph
  Loop --> Msg
  Msg --> M
```

That layer saves real work.

But every abstraction is a set of decisions someone else made for you.

What matters is *where* those decisions land. For agents, four of them matter most.

![Four decisions a framework makes for you: the loop, the context, the event protocol, and the state]({{ "/assets/images/posts/what-an-agent-framework-decides-for-you/four-decisions.png" | relative_url }})

Let's go through them one at a time.

---

# Step 3: Decision #1 — What the Model Sees

How well an agent performs depends heavily on exactly what goes into the context on each turn.

With a framework, you don't write that list yourself. You build the framework's message objects, and a converter turns them into the provider's format.

That causes three problems.

**Provider features arrive late, or in a shape you didn't pick.**

Model providers keep adding features at the message level. Anthropic's API, for example, has `cache_control` breakpoints, thinking blocks whose signatures must be sent back unchanged, and tools that run on the provider's servers.

Each of these has to be supported by the framework before you can use it. The shape the framework chooses may not be the one you want.

**Prompt caching needs byte-level stability.**

**Prompt caching** lets the provider reuse the work it already did for the start of your input. If the first 50,000 tokens are the same as last time, you pay less and get answers faster.

There's a catch. The reused part, the **prefix**, has to be identical byte for byte.

![A reordered tool list breaks the cache for everything after it]({{ "/assets/images/posts/what-an-agent-framework-decides-for-you/prefix-cache.png" | relative_url }})

If a converter serializes a field in a different order, or emits the tool list in a different order, the cache quietly misses. Everything after that point is recomputed.

When that happens, you end up debugging someone else's serializer.

**Context engineering is just rewriting the message list.**

**Context engineering** is the work of deciding what the model sees on each turn. That includes summarizing old turns, trimming a huge tool result, and inserting retrieved documents right when they're needed.

Every one of those is an edit to the message list.

When the list is your own data structure, you can make any edit you want. When it belongs to the framework, you can make the edits its hooks allow.

> **Whoever owns the message list owns the agent's behavior.**

---

# Step 4: Decision #2 — The Loop

I used to think the loop was the hard part, the thing a framework saves you from writing.

It isn't. The loop is a `while` statement and a function that dispatches tool calls.

The hard part is everything you want to change *inside* the loop:

- The model asks for three tools at once. Run them in parallel? What if one fails?
- A tool throws an error. Retry it, give the error back to the model, or stop the run?
- You have hundreds of tools. Load each schema only when a stage needs it.
- You need limits: maximum turns, a token budget, a forced moment to reflect, an early exit.
- A tool returns something messy. Clean it up before it enters the context.

With a prebuilt agent, such as LangGraph's `create_react_agent` or LangChain 1.0's `create_agent` with middleware, most of your time goes into finding a place to plug in.

## The Moment It Clicked

Middleware does cover a lot of these cases.

But a hook exists only where the framework's authors thought to put one.

In your own loop, every line is a place you can change.

> **Writing a loop is easy. Getting inside a loop you don't own is the hard part.**

---

# Step 5: Decision #3 — Pausing for a Human

**Human-in-the-loop (HITL)** means the agent stops and waits for a person. That might be a confirmation ("send this email?") or an answer to a question.

LangGraph does this with `interrupt()`. It's built on the **checkpointer**, which saves the graph's state after each step so a run can resume later.

In practice, three things feel awkward.

**Resuming re-runs the node from the beginning.**

When you resume, the node that called `interrupt()` starts again from its first line. Any side effect that happened before the interrupt happens again.

```mermaid
sequenceDiagram
  participant N as Graph node
  participant X as External API
  participant H as Human
  N->>X: Side effect, e.g. create a draft
  N->>H: interrupt(): approve?
  Note over N: Run paused, state checkpointed
  H-->>N: Approved, resume
  N->>X: Same side effect again, node restarted
  N->>N: Continue after the interrupt
```

So every node has to be **idempotent**, meaning safe to run twice, or split into very small pieces.

**The pause happens at the level of a graph node.**

What a product usually needs is approval for one specific tool call: allow it, reject it, or change its arguments and then run it.

**The saved state uses the checkpointer's format.**

An approval might wait for hours or even days. You want to store the smallest state your product needs, in a format your UI and approval system can read directly.

With your own engine, pausing and resuming can work exactly the way the product needs. You decide which tools need approval, what the reviewer sees, what they can edit, and what happens on a timeout.

---

# Step 6: Decision #4 — The Stream

Model APIs stream their output using **Server-Sent Events (SSE)**: one long HTTP response that delivers small chunks as they're generated.

LangGraph gives you stream modes (`values`, `updates`, `messages`, `custom`) that follow the structure of the graph. Token-by-token output goes through callbacks.

A real frontend, though, usually wants its own **event protocol**:

- Tool arguments as they stream in, as partial JSON
- Tool progress, like "searching page 3…"
- Events from sub-agents, tagged with where they sit in the hierarchy
- The model's thinking shown separately from its answer
- A "waiting for your approval" event

So teams write a translator on top of the framework's stream.

Now there are two protocols to keep in sync.

```mermaid
flowchart LR
  subgraph FWS["With a framework"]
    A1["Model SSE"] --> B1["Framework stream modes"] --> C1["Your translator"] --> D1["Frontend"]
  end
  subgraph OWN["With your own engine"]
    A2["Model SSE"] --> B2["Engine events, which are the frontend protocol"] --> D2["Frontend"]
  end
```

When the engine's internal events *are* the frontend protocol, things like reconnecting after a dropped connection or replaying past events get much simpler.

---

# Step 7: The Smaller Costs That Add Up

Beyond those four decisions, a few everyday costs pile up.

- **Deep call stacks.** To find the request that actually went out, you dig through Runnables, callback managers, and wrappers.
- **Version churn.** LangChain went from 0.1 to 0.2 to 0.3 to 1.0, each step with deprecations and migrations, plus a heavy dependency tree.
- **Observability that pulls you toward LangSmith.** With your own engine, you can send traces to OpenTelemetry or your own system and shape them around your domain, for example "which facts did this decision rely on?"
- **Static graphs for dynamic work.** Suppose you decide at runtime how many sub-agents to start and which tools each one gets. Expressing that with a `StateGraph` and reducers is awkward. The `Send` API can do it, but it doesn't read naturally.

---

# Step 8: What the Framework Genuinely Gives You

To be fair, a framework gives you a lot.

| | Framework (LangGraph) | Your own engine |
|---|---|---|
| Durable execution, checkpoints, time travel | Built in | You build it and harden it |
| Speed of the first prototype | Fast | Slow start |
| Integrations | Large ecosystem | You write what you need |
| Onboarding new engineers | Public docs | Internal docs only |
| Risk if one person leaves | Low | Real |
| Control over loop, context, stream, state | Through hooks | Complete |

**Durable execution** means a run survives crashes and restarts and picks up where it stopped. Getting that right yourself is not cheap.

And an in-house engine that only one person fully understands is a real risk.

So here's the honest conclusion.

> **Build your own when the agent is the core product, the team is stable, and your needs have clearly outgrown the framework's abstractions.**

A sensible path is to start on a framework, learn what you actually need, and then take back the specific pieces you need to control.

That is roughly the path we took.

---

# Step 9: The Three Layers I Wish I'd Started With

When I first sketched my own engine, the configuration for an agent looked like this:

- Model base URL and API key
- System prompt
- Tools
- An "agent type": ReAct, Chain-of-Thought, Tree-of-Thoughts, and so on
- Human approval on or off, on by default
- Temperature

Two of those were wrong, and a third deserved a second look.

**"Agent type" was a misconception.**

I imagined that different agents would use different reasoning styles, picked from an enum.

It turns out that **Chain-of-Thought** (writing out reasoning step by step) now mostly happens inside the model itself, since reasoning models think before they answer.

**Tree-of-Thoughts** (exploring several reasoning branches and picking the best) is a search strategy built from many model calls. It sits *on top of* the loop. It isn't a setting on an agent.

What's common in practice is simpler: one loop, with behavior shaped by the prompt and the tools. If you want the agent to plan first, give it a to-do tool. You don't need a "planning mode."

**The base URL and API key don't belong to the agent.**

They belong to the model client. A good agent definition should run unchanged on a different model.

That gives three layers.

```mermaid
flowchart TB
  R["Run config: max turns, budget, cancel signal, session"]
  D["Agent definition: system prompt, tools, approval policy, output schema"]
  C["Model client: base URL, API key, model name, temperature"]
  R -->|runs| D
  D -->|calls| C
```

**"Approval on by default" also needed a second look.** For an agent with no risky tools, approval prompts accomplish nothing. The better question is *which* tools need approval. That turns out to be one of the deepest topics in agent design.

---

# My Mental Model

Today I think about building an agent engine like this.

```mermaid
mindmap
  root((Own the engine))
    Own the loop
      Parallel tools and errors
      Budgets and early exits
      Tools loaded on demand
    Own the context
      New provider features
      Byte-stable cache prefix
      Summaries and retrieval
    Own the event protocol
      One protocol to the frontend
      Reconnect and replay
    Own the state
      Approval per tool call
      Small, readable saved state
```

> **Own the loop, own the context, own the event protocol, own the state.**

These four are where a framework's abstraction is thickest.

They're also where an agent needs the most control.

---

# What's Next

Owning the state raises the hardest question of all.

What happens if an agent waits a full day for approval, and the server restarts in the meantime? How does the run continue? And how do you make sure an email isn't sent twice?

That's the next post.

---

# Final Thought

So where does the flexibility of an in-house engine come from?

Not from writing less code. The loop is small either way.

It comes from owning the four decisions that a framework would otherwise make for you.
