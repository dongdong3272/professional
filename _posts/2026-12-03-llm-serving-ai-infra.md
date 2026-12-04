---
title: "What Deploying an LLM Taught Me About AI Infrastructure"

date: 2026-12-03

permalink: /posts/llm-serving-ai-infra

topics:
  - ai-infra
  - cloud

tags:
  - llm-serving
  - sglang
  - aws
  - gpu
  - inference
  - benchmarking

header:
  teaser: /assets/images/post-covers/cover-llm-serving-ai-infra.jpg
  cover: mark
---

A LinkedIn post about moving from software engineering into "AI infra" kept mentioning SGLang. I could not tell what the job actually was. So I did the most direct thing I could think of: rent a GPU, deploy an open-source 8B model, and measure it.

This post is the high-level picture that came out of it. The exact commands are in the [Appendix](#appendix-reproduction-runbook), and they work in one pass.

## The whole thing in one sentence

> **A model is just files. AI infra is everything that turns those files into a fast, cheap, reliable service.**

That is it. The rest of this post unpacks that sentence.

## Who is who

My first confusion was vocabulary. Hugging Face, weights, SGLang, "the service". Here is how they relate.

```mermaid
flowchart LR
    HF["Hugging Face<br/>(a file host)"] -->|download once| W["Model files<br/>config.json + safetensors<br/>16.4 GB for Qwen3-8B"]
    W -->|loaded into| E["SGLang<br/>(inference engine)"]
    E -->|runs on| G["GPU<br/>A10G, 24 GB"]
    E -->|exposes| API["OpenAI-compatible HTTP API<br/>:30000"]
    U["Client<br/>curl / app / agent"] -->|request| API
    API -->|streamed tokens| U
```

- **Hugging Face** is only a place to download from. It plays no part at runtime.
- **The weights** are numbers in a file. `config.json` describes the shape of the network; `safetensors` holds the learned values. They cannot answer anything on their own.
- **SGLang** is a program. It loads the weights onto the GPU, accepts requests, and decides how to run them efficiently.
- **The service** is that program listening on a port, speaking the same API as the commercial providers.

### What happens to one request

```mermaid
sequenceDiagram
    participant C as Client
    participant S as SGLang scheduler
    participant G as GPU
    C->>S: POST /v1/chat/completions
    S->>G: Prefill (read the whole prompt at once)
    G-->>S: first token
    S-->>C: first token (this delay is TTFT)
    loop until done
        S->>G: Decode one step, batched with other users
        G-->>S: next token
        S-->>C: stream token (this gap is TPOT)
    end
```

Two phases matter. **Prefill** processes the prompt in parallel and is compute-heavy. **Decode** generates one token at a time and is limited by how fast the GPU can read its own memory.

## Where deployment sits in the LLM lifecycle

```mermaid
flowchart LR
    A["Data"] --> B["Training<br/>(huge GPU clusters)"]
    B --> C["Weights published"]
    C --> D["Serving / inference<br/>(where I worked)"]
    D --> E["Applications<br/>chat, agents, RAG"]
    style D fill:#fde68a,stroke:#92400e
```

Training happens once and is somebody else's problem when you use an open model. Serving happens on every single request, forever. That is why inference gets so much engineering attention: it is where the recurring cost and the user-visible latency live.

## What AI infra actually is

It is a stack. Each layer has its own problems and its own kind of engineer.

```mermaid
flowchart TB
    L1["Applications: agents, RAG, chat products"]
    L2["Gateway and platform: routing, autoscaling, observability"]
    L3["Inference engine: SGLang, vLLM<br/>batching, KV cache, scheduling"]
    L4["Framework: PyTorch, JAX"]
    L5["Kernels and compilers: cuBLAS, FlashAttention, Triton, torch.compile, XLA"]
    L6["Hardware and clusters: GPUs, TPUs, CUDA driver, networking"]
    L1 --> L2 --> L3 --> L4 --> L5 --> L6
```

| Layer | Typical role | Question they answer |
|---|---|---|
| Applications | Agent / application engineer | What should the model do for the user? |
| Gateway, platform | Serving / MLOps / SRE | How do we run this reliably and at scale? |
| Inference engine | Inference engine engineer | How do we schedule many requests on one GPU? |
| Framework | Framework engineer | How do people write models in Python and run them on many kinds of hardware? |
| Kernels, compilers | Kernel / compiler engineer | How do we make one operation faster on this chip? |
| Hardware, clusters | GPU infra / scheduling | How do we share thousands of GPUs fairly and keep them busy? |
| (beside the stack) | Training infra engineer | How do we train across thousands of GPUs without failures? |

PyTorch never touches the GPU directly. When you write `a @ b`, PyTorch dispatches it to a prebuilt GPU kernel (for a matrix multiply, usually one from cuBLAS), and that kernel runs through the CUDA driver. SGLang defines its models in PyTorch and adds its own kernels where speed matters.

My weekend lived mostly in the middle: deploying the model (platform and serving) and observing what the engine does (inference engine). The layers below it are where the numbers I measured ultimately come from.

## The metrics are the common language

Every layer is trying to move the same few numbers.

| Metric | Meaning | Who feels it |
|---|---|---|
| **TTFT** | Time to first token | The user staring at a blank screen |
| **TPOT** | Time per output token | How fast the text streams |
| **Throughput** | Tokens per second across all users | Your GPU bill |

They trade off against each other. Pack more users into a batch and throughput rises, but each user waits longer. Optimizing inference means choosing where on that curve you want to sit, and then moving the curve itself with better scheduling, caching, and kernels.

## What I measured

Qwen3-8B on one AWS g5.xlarge (A10G, 24 GB), served by SGLang, at three levels of concurrency.

| Metric | 1 user | 16 users | 64 users |
|---|---|---|---|
| Output tokens/s | 29 | 294 | 610 |
| Mean TPOT (ms) | 33.9 | 48.3 | 77.5 |
| Mean TTFT (ms) | 95 | 193 | 2,614 |
| Mean end-to-end (ms) | 4,381 | 6,661 | 12,681 |

![Benchmark results at 1, 16, and 64 concurrent requests]({{ "/assets/images/posts/llm-serving-ai-infra/fig-benchmark.png" | relative_url }})

Three things jumped out.

**1. One user barely uses the GPU.** A single stream gets 29 tokens/s. Going to 16 users multiplies throughput by roughly 10 while per-token latency grows only about 40%. Batching is nearly free capacity.

**2. Decode is limited by memory bandwidth, not compute.** Generating one token means two jobs for the GPU:

- **Moving data.** All 16.4 GB of weights must be read from GPU memory once. The A10G's memory bandwidth is 600 GB/s (a 384-bit bus, so 48 bytes per transfer, at 12.5 billion transfers per second). That takes 16.4 / 600 ≈ **27 ms**.
- **Doing arithmetic.** An 8B model needs about 2 operations per parameter, roughly 16 billion operations per token. At tens of trillions of operations per second, that takes **under 1 ms**.

So the arithmetic units spend most of their time waiting for data. I measured 34 ms per token, which means the engine reads memory at about 480 GB/s, roughly 80% of the hardware limit. There is little left to gain for a single request.

Why not load the weights onto the compute units once and keep them there? Because they do not fit. The weights live in GPU memory, which sits next to the chip. The chip's own on-chip storage (registers and caches) adds up to only a few tens of MB on an A10G, hundreds of times smaller than 16.4 GB. So the chip has to stream the weights in, one piece at a time, use each piece, and drop it to make room for the next.

That streaming happens on every decode step, not once per batch. One step, which gives every request in the batch one new token, looks like this:

1. Stream in layer 1's weights, piece by piece, and apply them to every request in the batch. The output is an intermediate result, not a token yet.
2. Stream in layer 2's weights and continue from that intermediate result.
3. Repeat through all 36 layers. Only after the last layer does each request get its next token.

The next step starts again from layer 1. A request that outputs 256 tokens means the full 16.4 GB is read 256 times.

![Weights stream from GPU memory onto the chip one piece at a time; each piece serves every request in the batch, and a decode step passes through all 36 layers]({{ "/assets/images/posts/llm-serving-ai-infra/fig-decode-step.png" | relative_url }})

This is why point 1 works. With 1 request, each piece of weights brought onto the chip is used for 1 token. With 16 requests, the same piece is used for 16 tokens in the same pass. The memory traffic per step barely changes, but the work done per step is 16 times larger.

There is also no moment where "the batch of 16 is done, reload for the next batch." SGLang uses **continuous batching**: on any step, a request that has finished leaves, and a waiting request takes its place. The weights just keep streaming through, step after step.

> **A single request is already close to the hardware limit. The real gain is letting many requests share each read of the weights.**

**3. TTFT jumps far more than TPOT.** From 16 to 64 users, TPOT goes from 48 ms to 78 ms, but TTFT goes from 193 ms to 2.6 s. The two numbers measure different things:

- **TPOT** only counts requests already in the batch. Once a request is in, it gets a token on every step. A bigger batch makes each step a little slower, because each step reads more KV cache and does more arithmetic.
- **TTFT** is time waiting for a place in the batch, plus prefill. That wait is what exploded.

The place in the batch is limited by GPU memory. Every token of every running request keeps its keys and values (the KV cache) in GPU memory, about 144 KB per token for Qwen3-8B. The server reserves a fixed KV pool at startup, and after the weights only about 3.5 GB is left for it. That holds a few dozen requests of 512 input and 256 output tokens.

![GPU memory layout and KV cache pool occupancy at 1, 16, and 64 concurrent requests]({{ "/assets/images/posts/llm-serving-ai-infra/fig-gpu-memory.png" | relative_url }})

The numbers agree. At 64 users, throughput is 610 tokens/s and each step takes 77.5 ms, so about 610 × 0.0775 ≈ 47 requests are decoding at once, not 64. The rest wait at the door until a running request finishes all 256 tokens and frees its slot, which takes seconds. It is like a restaurant: once you are seated, a busy kitchen serves you a bit slower, but when every table is full, the line outside grows fast.

> **Throughput and latency are one budget. You spend it, you do not escape it.**

A caveat: this was a short synthetic workload on a small GPU. The absolute numbers are not a baseline for anything. The shape of the curves is the lesson.

## How this connects to the reading that started it

The material that pushed me into this described the field in terms of exactly these ideas: batching requests, managing the KV cache, reusing shared prefixes, scheduling prefill against decode. Before this, those were words. After seeing TTFT jump from 0.2 s to 2.6 s on a real machine, each of them points at something I can name and measure.

That is the point of the exercise. One small deployment is a window onto the whole field: the weights are the input, the engine is the interesting part, the GPU sets the limits, and the metrics tell you whether you are winning.

## Where to go next

- **Change one thing at a time.** Context length, memory fraction, a different engine such as vLLM, and compare the same three metrics.
- **Look one layer down.** Read how attention kernels like FlashAttention reduce memory traffic, since decode is a memory problem.
- **Try the TPU side.** JAX and XLA prefer static shapes, which sits uneasily with dynamic batching. That tension is worth understanding for a Google-centric stack.

---

## Appendix: Reproduction Runbook

Everything below is copy-paste. Replace `<PUBLIC_IP>` with your instance's address. Total cost for a few hours is a few dollars.

### A. AWS prerequisites

1. Use a paid AWS account plan.
2. Region: **us-east-2 (Ohio)**.
3. Service Quotas, EC2: **Running On-Demand G and VT instances** must be at least **4** vCPUs.

### B. Launch the instance

| Setting | Value |
|---|---|
| AMI | Deep Learning OSS Nvidia Driver AMI GPU PyTorch (Ubuntu 26.04) |
| Instance type | g5.xlarge |
| Key pair | create `inference-key`, download the `.pem` |
| Root storage | 200 GiB gp3 |
| Security group | SSH (22) from **My IP** |

If "My IP" resolves to an IPv6 address, add a second SSH rule with your IPv4 address as `/32`.

### C. Connect from Windows PowerShell

```powershell
icacls .\inference-key.pem /inheritance:r
icacls .\inference-key.pem /grant:r "$($env:USERNAME):(R)"
icacls .\inference-key.pem /remove "BUILTIN\Users"
icacls .\inference-key.pem /remove "BUILTIN\Administrators"
icacls .\inference-key.pem /remove "NT AUTHORITY\SYSTEM"
ssh -i .\inference-key.pem ubuntu@<PUBLIC_IP>
```

### D. Install on the server

```bash
tmux new -s sgl
deactivate 2>/dev/null
uv venv ~/sgl --python 3.12
source ~/sgl/bin/activate
uv pip install "sglang[all]"
uv pip install -U huggingface_hub
hf download Qwen/Qwen3-8B --local-dir ~/qwen3-8b
```

### E. Environment setup

```bash
CUDALIB=/home/ubuntu/sgl/lib/python3.12/site-packages/nvidia/cu13/lib
ln -sf $CUDALIB/libcudart.so.13 $CUDALIB/libcudart.so
export LIBRARY_PATH=$CUDALIB:$LIBRARY_PATH
export LD_LIBRARY_PATH=$CUDALIB:$LD_LIBRARY_PATH
```

### F. Start the server

```bash
sglang serve --model-path ~/qwen3-8b --host 127.0.0.1 --port 30000 \
  --context-length 8192 --mem-fraction-static 0.85
```

Wait for `The server is fired up and ready to roll!`. The first start takes about 3.5 minutes.

Optional: put sections E and F in `~/start_sglang.sh` (with `source ~/sgl/bin/activate` first) so a restart is one command.

### G. Test

Open a second tmux window (`Ctrl+B`, release, then `C`; switch with `Ctrl+B`, release, then `0` or `1`):

```bash
curl -s http://127.0.0.1:30000/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "Qwen/Qwen3-8B",
    "messages": [{"role": "user", "content": "Explain KV cache in two sentences."}],
    "max_tokens": 128,
    "chat_template_kwargs": {"enable_thinking": false}
  }'
```

### H. Benchmark

```bash
source ~/sgl/bin/activate
for cfg in "20 1" "100 16" "300 64"; do
  set -- $cfg
  python -m sglang.benchmark.serving \
    --backend sglang-oai-chat \
    --base-url http://127.0.0.1:30000 \
    --model Qwen/Qwen3-8B \
    --dataset-name random \
    --random-input-len 512 --random-output-len 256 \
    --num-prompts $1 --max-concurrency $2
done
```

Read `Output token throughput`, `Mean TPOT`, `Mean TTFT`, and `Mean E2E Latency` from each run.

### I. Shut down

1. In the server window press `Ctrl+C`, then `exit` twice.
2. In the EC2 console choose **Instance state, Stop instance**. Stopped instances still bill for storage (about $36 per month for 450 GiB).
3. To stop all charges, choose **Terminate** instead and confirm both EBS volumes are deleted.

Never share the `.pem` file or commit it to a repository.
