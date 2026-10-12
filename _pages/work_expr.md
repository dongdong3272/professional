---
layout: archive
title: "Work Experience"
permalink: /work_expr/
author_profile: true
classes: wide
---

#### 1. **WeRide.ai** _(May. 2025 – Present)_

##### _(Position: Software Engineer | Technologies and skills: Python, C++, TypeScript, K8s)_

- **Production triage agent**: Owned an end-to-end triage agent that root-causes autonomous driving incidents and moved triagers from manual labeling to review. Production accuracy is **72.4%**, against a human baseline of about **70%**. Perception and Planning both use it.

- **Single-agent runtime**: Raised benchmark accuracy from **73.2%** to **81.6%** on 1,000 incidents by folding an orchestrator–worker setup into one runtime: an in-house ReAct loop that owns context assembly, tool-failure semantics, and step-level instrumentation.

- **Skill registry**: Built a registry of expert-authored code and structured metadata, retrieved at each node of the decision tree the agent walks to a verdict. ChromaDB embeddings and BM25 are merged with reciprocal rank fusion, at **88.9%** recall@5.

- **Context engineering**: Cut inference cost by **97%**, from $3–4 to **$0.09** per incident, with sliding-window compaction, summarization and rehydration of task-critical state, just-in-time skill loading, and prompt caching.

- **Trajectory telemetry**: Recorded trajectory-level telemetry for reasoning steps, tool calls, and retrieval fallbacks, so a failure can be pinned to a layer and an agent path can be diffed against an expert workflow. Trajectory completion is **98.7%**.

#### 2. **WeRide.ai** _(Jun. 2024 – Sep. 2024, Jan. 2025 – Mar. 2025)_

##### _(Position: Software Engineer Intern | Technologies and skills: React, TypeScript, C++, Python, OpenGL)_

- **Dual-log playback**: Built a synchronized dual video player over mbag recordings so perception engineers can hold a simulation and the original drive on the same timestamp and compare them in one view.

- **Point-cloud renderer**: Implemented a C++ point-cloud renderer in OpenGL, with intensity coloring so small differences in LiDAR returns stay visible during perception evaluation.

- **3D inspection**: Added hover contours, per-object context menus, and separate click paths for markers, so a shape can be inspected in the 3D scene without a mode switch.

- **Permission tree**: Designed a hierarchical permission model for the visualization platform, with access defined as a tree rather than scattered checks.

- **Client state**: Rebuilt global state in TypeScript and MobX, replaced broken library calls, and split store responsibilities across the player, the point cloud, and the 3D view.

#### 3. **Smart Twigs Consultancy Group** _(Jan. 2024 – Mar. 2024)_

##### _(Position: Software Engineer Intern | Technologies and skills: React, TypeScript, Python, Docker)_

- Engineered a scalable browser automation framework supporting **40+** e-commerce platforms, reducing regression testing effort by over **90%**.
