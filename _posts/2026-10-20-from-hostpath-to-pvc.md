---
title: "From hostPath to PVC: What a Storage Migration Taught Me"

date: 2026-10-20

permalink: /posts/from-hostpath-to-pvc

topics:
  - cloud

tags:
  - kubernetes
  - storage
  - infrastructure
  - filesystems
  - devops

header:
  teaser: /assets/images/post-covers/cover-from-hostpath-to-pvc.jpg
  cover: mark
---

# Why I Wrote This

A ticket landed on my team. The storage folks were deprecating a mount pattern, and every service using it had to move to a different one. Replace `hostPath` with a `PersistentVolumeClaim`. Keep the path inside the container exactly as it is.

It read like a find-and-replace.

It ended up teaching me more about Kubernetes than anything else that year, because to scope it properly I had to answer three questions I'd been fuzzy on for a long time.

What is `hostPath`, and why had it been working perfectly well?

What does a PVC actually do? I thought it meant "save the file to a folder on the machine" — which, as it turns out, is a description of `hostPath`, not of a PVC at all.

And what is the thing at the bottom of the stack? Someone said "BeeGFS" and I assumed it was a distributed database. It isn't. It's also not something in memory, which was my second guess.

> **Everything containers do well, they do by being disposable. Storage is the one place where that stops being a virtue.**

---

# Step 1: Nothing a Container Writes Is Safe by Default

A container's filesystem is its image layers plus one thin writable layer. That writable layer is created when the container starts and thrown away when it stops.

So by default, every file a container writes is temporary. Fine for a scratch file. Catastrophic for anything else.

Kubernetes gives you several ways to opt out, and the useful way to rank them is a single question: **what event kills the data?**

![Volume types ranked by how long the data survives]({{ "/assets/images/posts/from-hostpath-to-pvc/volume-lifetimes.png" | relative_url }})

| Volume type | Survives | Visible to |
|---|---|---|
| Container writable layer | nothing | that one container |
| `emptyDir` | container restarts, dies with the Pod | every container in the Pod |
| `hostPath` | the Pod, dies with the node | any Pod on that node mounting the same path |
| PVC on networked storage | the Pod, the node, the cluster | any Pod that claims it |

One distinction worth holding onto: an `emptyDir` survives a *container* restart but not Pod deletion. If a container crash-loops, the logs it wrote are still there. If the Pod gets rescheduled, they're gone. That difference has saved me during more than one debugging session.

---

# Step 2: hostPath, and Why It Seemed to Work Fine

`hostPath` is the oldest and bluntest volume type in Kubernetes. It takes a directory on the node — the actual machine — and bind-mounts it into the container.

```yaml
volumes:
  - name: data
    hostPath:
      path: /mnt
      type: Directory
```

That's the whole mechanism. No storage system involved. The Pod lands on a machine, and the container sees that machine's `/mnt`.

So how did a fleet of services successfully *share* data this way? Because of something happening entirely outside Kubernetes.

Every node in the cluster had a distributed filesystem mounted at `/mnt`, set up the way you'd set up any mount — an `/etc/fstab` line or a systemd unit, configured by whoever builds the machines. Because every node's `/mnt` pointed at the same shared storage, every Pod's `/mnt` did too.

It works. In hindsight it's also slightly alarming.

> **Kubernetes had no idea any of this was going on. As far as the cluster was concerned, those Pods were writing to a local directory.**

Nothing in the scheduler knows whether a given node has that filesystem mounted. Nothing checks. If a new machine joins the fleet and the mount gets missed during setup, Pods schedule onto it cheerfully and write into its empty local `/mnt`.

No error. No alert. Just data going somewhere nobody intended, and a node root disk quietly filling up.

This is also where my own confusion came from. When I pictured "a PVC saves the file to a folder on the physical machine," I was describing `hostPath` — the precise thing we were being asked to remove.

---

# Step 3: What a PVC Actually Is

A PVC is not a directory. It's a **request** — and it sits at the top of a five-layer stack whose entire purpose is letting you ask for storage without knowing anything about where it lives.

| Layer | What it is | Who creates it | Scope |
|---|---|---|---|
| `volumeMounts` | The path inside the container (`/mnt`) | You, in the Pod template | the container |
| **PersistentVolumeClaim** | A request: this much space, this access mode, this class | You | namespace |
| **PersistentVolume** | An actual volume, holding the real coordinates of the backing storage | The platform team, or created automatically | cluster |
| **StorageClass** | A factory — name it in a PVC and it provisions a PV for you | The platform team | cluster |
| **CSI driver** | The code that actually performs the mount | The platform team | cluster |

The sequence that plays out when you apply a PVC:

```mermaid
sequenceDiagram
  participant You
  participant API as API server
  participant PVC as PV controller
  participant Sched as kube-scheduler
  participant CSI as CSI node plugin
  You->>API: apply a PVC
  PVC->>API: find a matching PV, or provision one
  PVC->>API: bind the PVC to that PV
  Sched->>API: place the Pod on a node
  CSI->>CSI: mount the volume on that node
  CSI->>CSI: bind-mount it into the container at /mnt
```

The CSI driver deserves a second look, because it's where the real work happens. It ships as two pieces: a controller Deployment that creates and deletes volumes, and a **node plugin DaemonSet** — one Pod on every machine — that performs the mount when a workload lands there.

That DaemonSet is precisely what replaces the hand-written `/etc/fstab` entry. Same mount, but now it's a cluster resource with a lifecycle instead of a piece of machine state somebody has to remember to configure.

## A scope detail that explains a lot of frustration

Look at the right-hand column of that table again. Three of those five layers are **cluster-scoped**, two are not.

Here's where that distinction has teeth:

- The CSI driver, the StorageClass and the PVs get installed **once per cluster**. Setting them up in one cluster does nothing for any other. Four clusters means four installations.
- The PVC is **namespace-scoped**. Two teams in two namespaces each need their own, even against identical backing storage.

It also draws the line on a migration like this one. The platform team owns everything cluster-scoped. Your side is the PVC and the Pod template, and nothing else.

---

# Step 4: The Field That Will Bite You

One PVC field deserves its own section, because getting it wrong produces a failure that looks like a scheduling problem.

| accessMode | What it means |
|---|---|
| `ReadWriteOnce` (RWO) | Mounted read-write by **one node**. Several Pods on that node can share it; a Pod anywhere else cannot. |
| `ReadOnlyMany` (ROX) | Many nodes, read-only. |
| `ReadWriteMany` (RWX) | Many nodes, read-write, simultaneously. |

The important word in `ReadWriteOnce` is not "once." It's **one node**.

If your backing storage is a shared filesystem, you want `ReadWriteMany`. Many Pods, many nodes, all at once — that is the entire reason such a filesystem exists.

The trap is that cloud block storage — EBS, persistent disks, managed disks — is `ReadWriteOnce`, because a virtual disk attaches to exactly one VM. Nearly every tutorial and every copy-pasteable snippet online is written against that assumption.

Paste one in front of a shared filesystem and the first Pod mounts perfectly, while every Pod scheduled onto a different node hangs in `ContainerCreating` forever. It looks like the scheduler is broken. It isn't.

---

# Step 5: What BeeGFS Actually Is

Time to clear up the thing at the bottom of the stack.

> **BeeGFS is not a database. It's a parallel distributed filesystem.**

Same family as Lustre, CephFS and GPFS. Not the same family as Postgres, Cassandra or Redis.

The interface is POSIX: `open`, `read`, `write`, `ls`. It behaves like a local filesystem, and application code has no idea it's talking to anything remote. No tables, no queries, no transactions. And it's on disk, not in memory — my other wrong guess.

It's assembled from four roles:

| Role | Job |
|---|---|
| Management server | The registry — keeps track of where every other component is |
| Metadata server | The directory tree, filenames, permissions, and which storage servers hold each file |
| Storage servers | The machines actually holding the data blocks, usually many of them |
| Client | A **kernel module** on every machine that mounts it |

The "parallel" part is where the performance comes from. A large file is split into chunks and **striped** across multiple storage servers. When a client reads it, it pulls from several machines simultaneously, so bandwidth adds up rather than being capped by one disk.

For workloads that read large files sequentially — video, datasets, model checkpoints — that's exactly the bottleneck you want removed.

Metadata and data also travel separate paths, which is why listing an enormous directory doesn't touch the storage servers at all.

## The part that reframed everything for me

I had been thinking of BeeGFS as a component of our cluster. It isn't.

> **BeeGFS lives entirely outside Kubernetes. It's an independent storage cluster with its own machines, its own network, and its own operations. Kubernetes only learns about it through a CSI driver.**

![BeeGFS as an independent storage cluster mounted by several consumers]({{ "/assets/images/posts/from-hostpath-to-pvc/beegfs-outside-the-cluster.png" | relative_url }})

Which means the ownership question I'd been circling — "is this storage shared with the other cluster or not?" — had a much simpler answer than I expected.

One BeeGFS deployment can be mounted by several Kubernetes clusters at once. It can also be mounted by machines with nothing to do with Kubernetes at all — a training box, a batch server, someone's workstation. The only requirements are network reachability and the client kernel module.

That's the entire point of running one. **A single shared namespace across machines and clusters.** A Pod in one cluster writes `/mnt/datasets/foo`, and a Pod in another cluster — plus that bare-metal machine — see the same file immediately. No copying, no syncing, no replication job.

Cloud block storage structurally cannot do this. One disk, one machine. Which is why organizations with a lot of shared data run a filesystem like this instead of handing every workload its own volume.

### What the nodes still need afterwards

Because the client is a kernel module, every machine that mounts BeeGFS still needs it installed, along with the helper daemon, kernel headers for DKMS to build against, and network access to the servers. A kernel upgrade means the module gets rebuilt.

Exactly one thing changes with the migration: the permanent `/etc/fstab` mount goes away. The CSI node plugin mounts on demand, per volume, under the kubelet's plugin directory, then bind-mounts that into the Pod. The host's own `/mnt` can be cleaned up entirely.

---

# Step 6: So Why Bother?

![The hostPath chain and the PVC chain, side by side]({{ "/assets/images/posts/from-hostpath-to-pvc/hostpath-vs-pvc.png" | relative_url }})

The change itself is tiny:

```yaml
# before
volumes:
  - name: data
    hostPath:
      path: /mnt
      type: Directory

# after
volumes:
  - name: data
    persistentVolumeClaim:
      claimName: shared-data

# unchanged in both cases
containers:
  - name: app
    volumeMounts:
      - name: data
        mountPath: /mnt
```

`volumeMounts` doesn't move. The container still sees `/mnt`. Not one line of application code changes.

Given how small that diff is, the real question is what justifies doing it across every service in an organization. Three things, in rough order of importance.

**Security.** `hostPath` is the canonical container escape route — mount `/` or the container runtime socket and you own the machine. Kubernetes' Pod Security Admission forbids it outright in both the `baseline` and `restricted` profiles. A single workload using `hostPath` is enough to stop an entire namespace from adopting either one.

**Silent failure becomes loud failure.** This is the argument I find most convincing. Under `hostPath`, the scheduler has no idea which nodes actually have the filesystem mounted; a Pod on a misconfigured node writes to local disk and reports success. Under CSI, a mount failure means the Pod never starts — it sits in `ContainerCreating` with an event explaining exactly why. PVs can also carry node affinity, so Pods only get scheduled where the storage is reachable to begin with.

Wrong data, written confidently, is a far worse failure mode than a Pod that refuses to start.

**Manageability.** Once a PV object exists, the platform has something to attach quotas, subdirectory mappings, access modes and monitoring to. With `hostPath` there is no object at all — just a string in a Pod spec, and no way to answer "who is using this storage?"

---

# Step 7: The One Thing That Actually Breaks

The migration is mechanical, but there's a genuine trap, and it isn't in the YAML.

Under `hostPath`, every Pod saw the same `/mnt` — the full root of the shared filesystem. If a service wanted something another team had written, it could simply walk over to `/mnt/some-other-project/...` and read it. Whether or not anyone had intended that to be possible.

A PV usually maps to a *subdirectory*, not the root. So after the migration, `/mnt` inside the container is a narrower view than it used to be.

Any code that reached across directories stops working.

The fix is unglamorous and unavoidable: before migrating, grep the codebase and the config for every use of the mount path, list the subpaths that are genuinely accessed, and only then decide which directory the PV should map to.

> **The migration doesn't change the path. It changes what the path contains.**

That's the sentence I wish had been at the top of the ticket.

---

# My Mental Model of Kubernetes Storage

```mermaid
flowchart TB
  C["container writes to /mnt"] --> VM["volumeMounts<br/>the path inside the container"]
  VM --> PVC["PersistentVolumeClaim<br/>a request · namespace-scoped"]
  PVC --> PV["PersistentVolume<br/>the real volume · cluster-scoped"]
  SC["StorageClass<br/>provisions PVs on demand"] -.-> PV
  PV --> CSI["CSI driver<br/>controller + node DaemonSet"]
  CSI --> BG["BeeGFS<br/>outside the cluster entirely"]
  BG -.->|"also mounted by"| OTHER["other clusters · bare-metal machines"]
```

Four sentences:

Containers are disposable, so everything they write is disposable unless you say otherwise.

`hostPath` makes data survive by stepping outside Kubernetes — which is both why it works and why it's fragile.

A PVC is a request that travels down through a PV, a StorageClass and a CSI driver until something real gets mounted.

And the real thing at the bottom often isn't part of your cluster at all.

---

# Final Thought

I started this as a find-and-replace and came out of it with a better question than the one on the ticket.

`hostPath` had worked for years. Nothing was broken. It would probably have kept working indefinitely.

What it lacked was any way for the system to know whether it was working. The mount was a fact about a machine, maintained by hand, invisible to every part of Kubernetes that might otherwise have checked it.

Moving to a PVC didn't change where the data goes. It changed who knows about it.

That's most of what this layer of infrastructure is for, I think. Not making things possible — `hostPath` made it possible. Making them **knowable**: giving the system a name for every thing it depends on, so it can tell you when one of them isn't there.