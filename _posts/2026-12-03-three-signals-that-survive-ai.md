---
title: "Three Signals That Survive AI: What Twenty Interviews Taught Me"

date: 2026-12-03

permalink: /posts/three-signals-that-survive-ai

topics:
  - leetcode

tags:
  - interviewing
  - hiring
  - coding-interview
  - ai-era
  - career

header:
  teaser: /assets/images/post-covers/cover-three-signals-that-survive-ai.jpg
  cover: mark
---

# Why I Wrote This

About six months into my first job, I started interviewing candidates. A year later, I've sat across from roughly twenty of them.

Somewhere around the tenth candidate, my decisions stopped being gut calls and settled into a pattern. Most of the time I could predict my own verdict about fifteen minutes in.

That pattern is what this post is about. It's also about a problem that kept getting worse over that year: the things that used to separate candidates on paper were disappearing.

> **AI didn't make candidates worse. It made them all look the same.**

So the question became: once the paper stops telling you anything, what still does?

---

# Step 1: Two Signals AI Already Killed

## The Side Project

A few years ago, a full-stack project on a resume meant something. A React frontend, a REST backend, async jobs, deployed and working. That took weeks and proved you could ship.

Today a strong model generates the whole thing in an afternoon. You don't need to understand React, async processing, or multithreading. You only need to describe the requirements clearly.

> **A project is no longer evidence of ability. It's only evidence that something exists.**

Whether the candidate can *explain* the project is a different question, and that's Signal 2.

## The Resume's Wording

Resumes used to be written by people, and people write unevenly. Sometimes the way someone wrote told you how they thought.

Now nearly every resume has passed through a language model. Every bullet opens with a strong verb and carries a metric. They all sound the same, so the wording carries almost no information. The first filter in hiring got much weaker, and nothing replaced it.

The pattern: anything AI produces for free stops carrying information. What survives is whatever still costs the candidate something: years, curiosity, or thinking in real time.

| # | Signal | What it shows | How I test it |
|---|---|---|---|
| 1 | **Background** | Preparation and persistence | Reading the timeline, not the wording |
| 2 | **The closed loop** | Understanding of the business | Asking about one project in depth |
| 3 | **Coding by hand** | How clearly someone thinks | One hard problem, no AI, about 45 minutes |

---

# Step 2: Signal 1 — Background

Company names, dates, titles, and how one role led to the next are the parts of a resume AI can't polish.

Three internships before graduating means someone started early. While classmates were enjoying sophomore year, they were in their first internship. A career that moves steadily between good companies means someone who takes their career seriously and keeps pushing it forward.

They might not *know* more than everyone else, but they've *seen* more. The specific work you get hired into is learnable. The habit of starting early and building steadily is much harder to teach.

A thin background, though, can just mean less access to internships, so I treat it as missing information, not a minus.

---

# Step 3: Signal 2 — Understanding the Business

This is where candidates differ the most.

When someone describes an internship or past project, you can usually tell within a few minutes whether they did the work and understood it, or spent three months somewhere without really knowing why.

I'm listening for a **closed loop**: why the work started, how it was built, and how anyone knew it worked.

```mermaid
flowchart LR
  W["Why<br/>who needs this, and how do we know?"] --> H["How<br/>which trade-offs, and what history?"]
  H --> R["Result<br/>which metric moved, and by how much?"]
  R -.->|"what we learned<br/>shapes the next why"| W
```

**Why.** Every company exists to make money. Why did the company pay you to build this? Who is the customer, how many people use it, and how do you know?

**How.** Why this framework? Why build this part in-house and pull that part from a library? Each choice is a trade-off, or just as often history: a decision someone made years ago under constraints that may no longer apply. You don't need to have made the decision. But if you worked inside it for three months and never asked why, that tells me something.

**Result.** The answer I dread is: *"My manager asked me to build it, I built it, done."* Didn't you want to know whether it worked? Ads: did revenue go up? UX: did feedback improve? Infrastructure: did the cluster fail less? Models: which benchmark moved, and by how much?

## Which Slice Was Yours?

At a large company, you almost never own the whole loop. If the system is a circle, you might own thirty or forty degrees of it.

![The business loop as a circle, with the candidate's slice highlighted between upstream and downstream teams]({{ "/assets/images/posts/three-signals-that-survive-ai/ownership-circle.png" | relative_url }})

So I ask about the rest: Which parts were existing libraries? Which belonged to other teams? Who is upstream and downstream? What exactly is your input and your output?

A surprising number of people can't answer, including some who've worked for years. They know their own code and have no idea where it sits.

> **Knowing your thirty degrees is the job. Knowing where they sit on the circle is what makes you good at it.**

This isn't rehearsed interview material. Being curious about *why* is just doing the work properly.

Rarer still are people who hold the business together: they own the messy layer between teams and get things landed. I don't expect it from candidates, but when I see it, it counts for a lot.

---

# Step 4: Signal 3 — Coding by Hand

I give one hard problem with no AI. What I'm judging isn't only whether the candidate finishes. It's how they get there. Watch someone work through a problem for 45 minutes and you'll know whether their head is clear or muddled. People differ a lot here.

## A Clear Process Looks Like This

Solving a problem should be clean and decisive: understand the problem, propose a workable algorithm, implement it, test it.

Once the algorithm is settled, the idea in your head should turn into code quickly. And the conclusions should stay settled. Some candidates reach a correct inference, I confirm it, and a few minutes later they've forgotten it or overturned it. Others start with BFS and end up with something that's neither BFS nor DFS, and they can't tell you which one they wrote.

Strong thinkers focus and keep going deeper along one line. They peel a hard problem like a cabbage, one layer at a time, until it turns out not to be that hard. Others circle and circle, and nearly pull the interviewer into the circle with them.

## Testing and Debugging Need the Same Clear Head

Testing is part of the thinking, not an afterthought. Before running anything, a clear thinker asks: where is this algorithm most likely to break? Without being handed edge cases, they come up with their own.

When something does go wrong, the same clarity shows. If there's an error message, read it. If there's no output, or the output is wrong, set a breakpoint or add a log and look at the intermediate results. Find the exact point where the program stops matching what you had in mind. That's a method, and it narrows the problem down fast.

Some people just stare at the screen for five minutes. Many have gotten used to asking AI "why is this wrong" and lost the habit of tracing it themselves.

## A Hard Problem Is Hard in Several Places

A good Hard problem can be difficult at every stage: understanding it, finding a correct and optimal algorithm, implementing it quickly, and getting the edge cases right. Think of it as five key points.

```
Candidate A   ● ● ● ● ●    all five in 45 minutes
Candidate B   ● ○ ○ ○ ○    one in 45 minutes
```

In the same 45 minutes, one candidate handles all of them. Another handles one.

That gap is the speed of thinking, and it carries straight into work. Given the same requirement, one person spends the afternoon understanding it. Another has already finished it.

> **Solving a hard problem live doesn't measure all of someone's intelligence. But it measures a real part of it, directly, with nowhere to hide.**

## Why I Don't Allow AI in the Coding Round

AI flattens exactly the differences I'm trying to see. Writing code by hand shows speed, syntax recall, naming, types, comments, abstraction, and how someone splits code into reusable pieces. With AI in the room, all of that is hidden, and only part of the reasoning is still visible.

> **With AI, you only see how someone thinks. Without it, you see how they think and how they build.**

---

# Step 5: How I Combine the Three

> **If one signal is excellent and the other two clear the bar, it's a yes.**

People are uneven, and teams need different kinds of strength.

- **Excellent background:** someone who started early and kept going. They'll ramp up on almost anything.
- **Excellent closed loop:** someone who understands why the work exists and how it's judged. They do well inside any organization.
- **Excellent coding:** someone who thinks fast and builds cleanly. Point that in the right direction and they can go very far.

One excellent signal doesn't excuse a failing one. A brilliant coder who can't explain anything they built is a no. So is a great storyteller who can't write a loop.

If I could only bet on one, I'd pick coding. Background and business understanding accumulate with time and the right team. Clear thinking is much harder to build later.

---

# Final Thought

The polished resume and the impressive repo are free now. What isn't free is what happens in a person's head, in real time: the years they put in before anyone was watching, the questions they asked about work they didn't design, and how clearly they think with nothing to look up.

Twenty interviews in, those are still the three signals I trust.
