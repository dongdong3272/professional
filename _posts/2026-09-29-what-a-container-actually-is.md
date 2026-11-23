---
title: "A Container Is Just a Process Wearing a Blindfold"

date: 2026-09-29

permalink: /posts/what-a-container-actually-is

tags:
  - containers
  - docker
  - linux
  - infrastructure
  - kubernetes

topics:
  - cloud

header:
  teaser: /assets/images/post-covers/cover-what-a-container-actually-is.jpg
  cover: mark
---

# Why I Wrote This

A storage migration landed on my team recently. Nothing dramatic — move a handful of services from one kind of volume mount to another.

To scope it properly I had to answer a question I'd been quietly avoiding for about a year and a half.

> **What is a container, actually?**

I had been shipping containers the whole time. I could write a Dockerfile, push an image, debug a crash loop at 2am. None of that ever required knowing what was underneath.

And it turned out the model in my head was wrong in a way that actually mattered.

I thought a container was a very small virtual machine. Each one with its own slice of memory, its own little virtual disk, just without the overhead of booting a whole operating system.

That picture is wrong. And almost every surprising thing about containers follows from exactly how it's wrong.

---

# Step 1: An Image Is a File, a Container Is a Process

Start with the two nouns everybody meets first.

An **image** is a frozen snapshot — your code, its dependencies, and an entire filesystem, packed up and made read-only. It also carries a bit of metadata: which command to run, which environment variables to default to, which directory to start in.

A **container** is what you get when you start a process using that image as its root filesystem.

The cleanest analogy I've found:

> **An image is to a container what an executable file is to a process.**

One `/usr/bin/python` sitting on disk can produce many running Python processes. One image can produce many running containers.

```mermaid
flowchart LR
  I["my-app:v3 — one image on disk"] --> C1["container 1"]
  I --> C2["container 2"]
  I --> C3["container 3"]
```

The image itself never changes. Each container gets its own thin writable layer stacked on top, so three containers from the same image can write different files without stepping on each other.

This is also why "works on my machine" mostly went away. The image *is* the machine, as far as userspace is concerned.

---

# Step 2: Why Images Are Layered

An image isn't one opaque blob. Each instruction in a Dockerfile adds one read-only layer, and each layer is addressed by a hash of its contents.

So layers get shared and reused. If the base layer hasn't changed, it doesn't get rebuilt, re-uploaded, or re-downloaded.

That's why changing one line of code and rebuilding pushes a few hundred kilobytes instead of a gigabyte.

```
┌──────────────────────────────┐
│  writable layer              │ ← added when the container starts
├──────────────────────────────┤
│  COPY . /app                 │ ← changes on every build
├──────────────────────────────┤
│  RUN pip install -r reqs.txt │ ← changes when dependencies change
├──────────────────────────────┤
│  FROM python:3.12-slim       │ ← almost never changes
└──────────────────────────────┘
```

It also explains a piece of Dockerfile advice that otherwise sounds arbitrary: put the things that rarely change near the top, and `COPY . /app` near the bottom. Anything below a changed layer has to be rebuilt.

Those layers are stacked into one visible filesystem by a union filesystem, usually **overlayfs**. Hold onto that word — it comes back shortly.

---

# Step 3: The Part I Had Wrong

Here's the picture I was carrying around: a container is a VM, minus the operating system. Lighter, faster, but structurally the same idea — some virtualized hardware with a process sitting on it.

There's a simple test that shows it can't be right.

If a container had its own kernel, you could run a Windows container on a Linux host. You can't. Nobody can.

> **A container does not virtualize hardware. It reuses the host's kernel and simply restricts what one process is allowed to see and use.**

![Virtual machines each carry their own kernel; containers share the host's]({{ "/assets/images/posts/what-a-container-actually-is/vm-vs-container.png" | relative_url }})

A virtual machine boots a second, complete operating system. Its own kernel, its own virtual disk, its own virtual network card. The hypervisor fakes hardware convincingly enough that the guest kernel never figures out it isn't real.

A container skips every bit of that.

The analogy I keep coming back to:

- A **virtual machine** is building a second house in your backyard. New foundation, new load-bearing walls, new plumbing.
- A **container** is putting up a partition wall inside the house you already have. Same foundation, same plumbing. Different door lock, different furniture, and paper over the windows so you can't see out.

---

# Step 4: The Blindfold and the Leash

If there's no virtual hardware, what actually makes a container feel isolated?

Two Linux kernel features. That's genuinely the whole trick.

**Namespaces** control what a process can *see*.

| Namespace | What it hides from the process |
|---|---|
| `mount` | the host's filesystem — it sees only its own layers |
| `pid` | the host's process table — it sees only its own processes |
| `net` | the host's network stack — own interfaces, own IP, own ports |
| `uts` | the hostname |
| `ipc` | shared memory and semaphores |
| `user` | UID mapping — root inside can be an unprivileged user outside |

**cgroups** (control groups) control what a process can *use* — ceilings on CPU, memory, and IO.

```mermaid
flowchart LR
  NS["namespaces<br/>what it can see"] --> P["an ordinary Linux process<br/>= your container"]
  CG["cgroups<br/>what it can use"] --> P
```

A blindfold and a leash. Nothing is being simulated; a process is just being lied to about its surroundings and held to a budget.

The `pid` namespace is my favourite illustration, because it shows the lie plainly:

```mermaid
flowchart LR
  subgraph host["Host process table"]
    H1["PID 1 — systemd"]
    H2["PID 4812 — your app"]
  end
  subgraph ctr["What the container sees"]
    C1["PID 1 — your app"]
  end
  H2 -.->|the exact same process| C1
```

Your app believes it's PID 1, the first process on a freshly booted machine. It is in fact PID 4812 on a host that's been up for ninety days.

---

# Step 5: Three Things That Follow

Once you accept "it's just a restricted process," a few consequences fall out — and these are the ones that bite in practice.

## There is no virtual disk

What the container calls `/` is its image layers plus one writable layer, stitched together by overlayfs and mounted at a perfectly ordinary directory on the host, somewhere under `/var/lib/containerd/`.

No partition table. No block device. Nothing to format.

This is why bind-mounting a host directory into a container is essentially free — it's just another mount, not a device being attached to a virtual machine.

## There is no reserved memory

A cgroup memory limit is a **ceiling, not a reservation**. The container uses the host's real memory, and the kernel kills it if it crosses the line.

So a 64 GiB machine can comfortably run twenty containers each limited to 4 GiB. That's 80 GiB of ceilings on 64 GiB of RAM, and it works fine right up until they all peak at the same moment.

```
host memory                 ████████████████████████  64 GiB

sum of limits (ceilings)    ██████████████████████████████  80 GiB   ← oversubscribed on purpose
sum of requests (booked)    ████████████                     28 GiB   ← what a scheduler counts
```

This is exactly where Kubernetes' two separate fields come from. `requests` is what the scheduler books against a machine when deciding where a workload fits. `limits` is the runtime ceiling the kernel enforces. They're different numbers because reserving and capping are different jobs.

## You cannot change the kernel

Linux containers need a Linux kernel, full stop.

Which raises an obvious question: so how does Docker work on a Mac?

It runs a Linux virtual machine in the background, and your containers live inside *that* VM's kernel. The virtualization layer never disappeared — it just moved somewhere you stopped looking at it.

It also means "runs identically everywhere" carries a quiet asterisk. Same userspace, yes. Same kernel, no. Anything that depends on a specific kernel version, a loaded module, or a sysctl will still behave differently from host to host.

---

# The Moment It Finally Clicked

There's a one-line experiment that settles the whole question.

Start a container. Then, on the **host**, run `ps aux`.

Your container's process is right there in the output. Not hidden behind anything, not inside anything. A regular process with a regular PID, listed between `sshd` and `cron`.

Now try the same thing with a virtual machine. You will not find the guest's processes anywhere. All you see is a single `qemu` process — one opaque blob that happens to contain an entire other computer.

> **A VM is a box sitting on your machine. A container is a label on one of your machine's own processes.**

That was the moment everything else fell into place for me.

---

# My Mental Model of a Container

```mermaid
flowchart TB
  D["Dockerfile"] -->|build| I["Image<br/>read-only layers + metadata"]
  I -->|run| C["Container"]
  C --> P["one ordinary process on the host"]
  P --> NS["namespaces<br/>restrict what it sees"]
  P --> CG["cgroups<br/>restrict what it uses"]
  P --> FS["overlayfs<br/>image layers + one writable layer"]
  NS --> K["the host kernel — shared, never replaced"]
  CG --> K
  FS --> K
```

Three sentences, and I think they're the whole thing:

An image is a frozen filesystem plus a little metadata.

A container is a process started from it.

Everything that feels like isolation is the kernel restricting that process — not hardware being faked.

---

# What's Next

Running containers by hand on one machine is genuinely easy. `docker run`, and you're done.

The problem starts at a hundred containers spread over twenty machines. Who restarts the ones that die? Who decides which machine each one lands on? How do they find each other when their IPs keep changing? How do you move to a new version without dropping requests?

That's the question Kubernetes exists to answer. And the first thing it does is stop scheduling containers at all, and start scheduling something slightly larger.

---

# Final Thought

I spent a year and a half shipping containers while carrying a mental model built entirely out of virtual machines.

It never broke anything. Which is precisely why it survived so long.

But the correct model turns out to be smaller and simpler than the wrong one. There's no second computer hiding in there.

There's a process, a blindfold, and a leash.