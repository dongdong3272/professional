---
title: "A2A Questions Worth Asking"

date: 2026-12-13

permalink: /posts/a2a-question-asking

topics:
  - agent

tags:
  - a2a
  - mcp
  - multi-agent
  - agent-protocol
  - agent-card

header:
  teaser: /assets/images/post-covers/cover-a2a-question-asking.jpg
  cover: mark
---

# Why I Wrote This

I finished learning the Agent2Agent protocol, A2A, and then interviewed myself.

I wanted the questions I would actually ask a candidate: the ones I needed answered before the protocol would stay in my head.

I already had a picture of a single agent, in [From Single-Agent to Agent Infrastructure]({{ "/posts/from-single-agent-to-agent-infrastructure" | relative_url }}). A2A starts where that picture stops.

> **A2A is how two agents collaborate when they do not share a runtime, a harness, or an organization.**

---

# When Do We Actually Need A2A?

[A2A](https://a2a-protocol.org/latest/topics/what-is-a2a/) is an open way for one agent to talk to another, even when they were not built together.

I reach for it when there is a boundary, and the work still has to cross it.

**A technological boundary.** The other agent has its own runtime and its own harness. I cannot import its loop. I can only send it a request.

**An organizational boundary.** It belongs to another team or company. I collaborate with what it declares. I do not see its prompt, its memory, or its tools.

The trip on the [What is A2A?](https://a2a-protocol.org/latest/topics/what-is-a2a/) page is the clean case. One assistant books a flight, a hotel, and a tour, and each of those is someone else's agent. Without a shared protocol, every new agent is another custom integration.

```mermaid
flowchart LR
  subgraph mine [My side]
    Client[Client agent]
  end
  subgraph theirs [Their side]
    Remote[Remote agent]
  end
  Client -->|A2A| Remote
```

---

# Why "Agent as a Tool" Is Not Enough

The shortcut is to wrap the remote agent as a tool. Call it, wait, take the return value.

I now think of that as a degenerate version of the agent.

> **Wrapping an agent as a tool is a degenerate version of that agent. It cannot carry the agent's full capabilities.**

That sentence is my compression of [Agents Are Not Tools](https://discuss.google.dev/t/agents-are-not-tools/192812). [What is A2A?](https://a2a-protocol.org/latest/topics/what-is-a2a/) says the same thing more quietly: a tool is typically stateless and does one predefined job.

A tool is one call. Arguments in, result out, and nothing remains for the next call. Two agents collaborating need more than that. The remote side may ask a question, wait for a credential, report progress, or run for an hour. Without a stateful task, there is nowhere to put that life.

The rest is my own reading. A tool also wants structured input and structured output, and the client has to parse that structure before the workflow can continue. Talk between agents should be freer than that. The remote agent should be able to negotiate, clarify, and hand work back.

```mermaid
flowchart TB
  subgraph toolPath [Wrapped as a tool]
    Caller[Client] --> Call[One stateless call]
    Call --> Result[A structured result]
  end
  subgraph agentPath [Left as an agent]
    Client2[Client] --> Talk[Messages back and forth]
    Talk --> LiveTask[A task with a life]
  end
```

---

# How A2A and MCP Differ, and What They Share

I used to file both under "ways to give an agent more power." That hides the direction.

**MCP goes down, into one agent.** Its center of gravity is context: tools, resources, and data, so one agent can do more. It is still one agent.

**A2A goes sideways.** It finds another agent and works with it across the boundary.

[A2A and MCP](https://a2a-protocol.org/latest/topics/a2a-and-mcp/) draws the same line, and a real system uses both. The remote agent still reaches its own tools through MCP. The conversation between the agents is A2A.

> **MCP deepens one agent. A2A finds the next one.**

What they share is the instinct. Both discover a capability the agent does not already have. MCP discovers a tool. A2A discovers another agent, and the capability is borrowed through collaboration.

```mermaid
flowchart TB
  subgraph inside [Inside one agent]
    Model[Model] --> Mcp[MCP]
    Mcp --> Tools[Tools and data]
  end
  subgraph across [Across agents]
    AgentA[Agent A] -->|A2A| AgentB[Agent B]
  end
```

---

# What Are the Five Entities?

Five objects hold the rest. The wording is mine. The list is [Key Concepts](https://a2a-protocol.org/latest/topics/key-concepts/).

| Entity | What I remember it as | Why it is there |
| --- | --- | --- |
| Agent Card | A JSON document the agent publishes: identity, skills, endpoint, and how to authenticate. | So a client can find it and know how to call it. |
| Task | A piece of work with an id and a life. It runs, it can pause, and it ends. | So long-running work can be tracked. |
| Message | One turn, with content and a role, user or agent. | So instructions, questions, and status can move as conversation. |
| Part | The content inside a message or an artifact: text, a file, bytes, or structured data. | So agents can exchange more than a string. |
| Artifact | A concrete result of a task: a document, an image, structured data. | So the output is something you can keep. |

A message carries parts. A task yields artifacts. The card is how you learn where to send the first message. Auth lives on the card, which is why it belongs with discovery.

---

# How Do You Discover an Agent?

Discovery means getting that card. [Agent discovery](https://a2a-protocol.org/latest/topics/agent-discovery/) describes three ways. I remember them from the brittle one outward.

**Direct configuration.** The client already has the card, in a file, an environment variable, or code. Fine for a private pair or local development. The client has to change whenever the card changes, and an agent that was never written down cannot be found.

**A well-known URI.** The server hosts its own card at `https://{domain}/.well-known/agent-card.json`. The client fetches the copy the agent currently publishes. The spec recommends this for public agents. If the card is sensitive, that endpoint needs auth of its own.

**A curated registry.** Agents publish cards to a catalog, and clients search by skill or provider. This is the marketplace shape. The spec does not define a registry API, so you also take on a service you have to run.

---

# What Is the Life of a Task?

[Life of a Task](https://a2a-protocol.org/latest/topics/life-of-a-task/) is the page I keep next to me. [Demystifying Tasks vs Messages](https://discuss.google.dev/t/a2a-protocol-demystifying-tasks-vs-messages/255879) is the longer argument for which object to pick.

When an agent receives a message, it has two honest replies.

**Answer with a Message.** The exchange is finished. A greeting, a clarification, an agreement about scope.

**Open a Task.** The work has a life. It can pause for input (`input-required`) or for auth (`auth-required`), and it ends in a terminal state: `completed`, `canceled`, `rejected`, or `failed`.

```mermaid
stateDiagram-v2
  [*] --> Working
  Working --> InputRequired: needs input
  Working --> AuthRequired: needs auth
  InputRequired --> Working: client answers
  AuthRequired --> Working: client authenticates
  Working --> Completed
  Working --> Canceled
  Working --> Rejected
  Working --> Failed
```

Agents fall into three habits.

**Message-only.** Always a Message, tied together with a `contextId`. A thin wrapper around a model call.

**Task-generating.** Always a Task, even when the answer is already `completed`. After a task exists, later replies are tasks, and a finished task takes no more messages. The cost is a completed task for every small exchange.

**Hybrid.** Messages settle the scope, then a Task tracks the work. This is the one I would build. Once the task exists, the rule matches a task-generating agent.

A `contextId` is the thread. Later messages reuse it. To continue one specific task, the client can also attach that `taskId`.

A follow-up is a new interaction in the same `contextId`, pointing at the earlier task with `referenceTaskIds`. A terminal task does not start over.

> **A terminal task stays terminal. A follow-up is a new task in the same context.**

A client can point at a task and trust that its state, artifacts, and messages will stay put.

The same rule allows parallel work. Each follow-up in one context can be its own task, and a later task can start as soon as the one it depends on is done.

```mermaid
flowchart TB
  T1["Task 1: book the flight to Helsinki"]
  T2["Task 2: book the hotel"]
  T3["Task 3: book the snowmobile"]
  T4["Task 4: add a spa to the hotel"]
  T1 --> T2
  T1 --> T3
  T2 --> T4
```

The hotel and the snowmobile both wait on the flight. The spa waits on the hotel. Four tasks, one context.

---

# How Do the Two Sides Stay in Sync?

A task can finish in a second or in a day. [Streaming and asynchronous operations](https://a2a-protocol.org/latest/topics/streaming-and-async/) give three ways to hear about it. The Agent Card says which ones the server supports.

| Pattern | Who stays connected | When I would use it |
| --- | --- | --- |
| Polling | The client asks again later | A periodic check is enough |
| SSE stream | The client holds the HTTP connection open | Progress and results should arrive live |
| Push | The server calls a webhook the client registered | The task finishes, needs input, or needs auth, and the client may already be gone |

---

# My Mental Model of A2A

```mermaid
sequenceDiagram
  participant C as Client
  participant R as Remote agent
  C->>R: Fetch the Agent Card
  C->>R: Messages to agree on the work
  R-->>C: A Task, once the work is committed
  R-->>C: Progress, by poll or stream or push
  Note over C,R: A terminal task stays as it is
  C->>R: A new task in the same context
```

Discover the card. Negotiate with messages. Commit a task. Watch it until it ends. If the work continues, start a new task in the same context.

MCP can still sit inside either agent. A2A is the conversation between them.
