---
title: "Kubernetes Is a Convergence Engine"

date: 2026-10-04

permalink: /posts/kubernetes-is-a-convergence-engine

topics:
  - cloud

tags:
  - kubernetes
  - containers
  - infrastructure
  - helm
  - devops

header:
  teaser: /assets/images/post-covers/cover-kubernetes-is-a-convergence-engine.jpg
  cover: mark
---

# Why I Wrote This

Running containers on one machine is easy. That was where I left off last time — and the obvious next question is what happens at a hundred containers spread across twenty machines.

The answer is Kubernetes. And for a long time, the only way I could describe Kubernetes was as a list.

It restarts containers that die. It has namespaces and secrets. You deploy with YAML. You can swap in a new image without downtime.

Every item on that list is true. None of them is the point.

What bothered me is that I couldn't compress the list into a sentence. A tool you can only describe as a feature list is a tool you haven't understood yet.

> **It turns out there is exactly one idea, and every item on that list is a consequence of it.**

---

# Step 1: Kubernetes Doesn't Schedule Containers

One piece of vocabulary first, because everything later is built on it.

Kubernetes never schedules a container. It schedules a **Pod**.

A Pod is a small group of containers placed and run together. In practice a Pod usually holds exactly one container, which is why the word can feel like pointless ceremony.

It isn't. A Pod is a precise promise about what a group of containers shares.

| Shared inside a Pod | Not shared |
|---|---|
| The network namespace — one IP, they reach each other over `localhost`, their ports must not collide | The filesystem — each container has its own image and its own root |
| IPC — shared memory, semaphores | |
| Any volumes you mount into them | |

There's one more property that matters more than people expect: a Pod is **atomic**. Every container in it lands on the same machine, starts together, and dies together.

```mermaid
flowchart TB
  subgraph pod["One Pod — scheduled as a single unit"]
    C1["container A<br/>image: my-app:v4"]
    C2["container B<br/>image: fluent-bit:2.1"]
  end
  C1 --- N["shared network namespace<br/>one IP, reachable on localhost"]
  C2 --- N
  C1 --- V["shared volumes"]
  C2 --- V
  C1 --- F1["its own filesystem"]
  C2 --- F2["its own filesystem"]
```

Something that confused me for a long time: if a Pod has two containers, are those two copies of one image?

No. The containers in a Pod can be entirely different images. They can also be the *same* image started with different commands, which is a common trick for avoiding two builds for one service.

The intended use is a **sidecar** — a log shipper, a service-mesh proxy, or an init container that runs a migration and exits before the main container starts.

A caution I'd pass to my past self, though. Putting two genuinely separate services in one Pod because it's convenient couples their lifecycles permanently. Scale the Pod to five and you get five of *both*. If the second one is a worker polling a database, you've just created five workers fighting over one table.

---

# Step 2: The One Idea

Here it is.

> **Kubernetes is a convergence engine. You declare a desired state; a swarm of controllers continuously compares it against reality and does whatever is needed to close the gap.**

That loop has a name — **reconciliation** — and it is running right now in every cluster on earth, whether or not anyone is watching it.

![The control loop: you edit a desired state and controllers close the gap]({{ "/assets/images/posts/kubernetes-is-a-convergence-engine/control-loop.png" | relative_url }})

The mental shift is this: you are not issuing commands. You are editing a wish.

`kubectl apply` does not mean "perform a deployment." It means "write this desired state into etcd." Everything that actually happens, happens afterwards, continuously, in controllers you never call directly.

Once you see it, the feature list collapses into one mechanism viewed from six angles:

| What it looks like | What's actually happening |
|---|---|
| A crashed Pod comes back | Wanted 3, observed 2, created 1 |
| A new image rolls out | Running Pods don't match the declared image, so new ones replace them |
| Scaling | You changed a number from 3 to 10 |
| A dead node's Pods reappear elsewhere | Same gap, different cause |
| A Service always points at live Pods | A controller converging the endpoint list |
| A volume claim gets attached | A controller converging "this claim should be bound" |

## The Moment It Finally Clicked

There's a tiny experiment that makes it concrete, and I stumbled into it by accident.

Delete a Pod. Just `kubectl delete pod my-app-7d4f9c...`.

It comes back. Within seconds, under a new name.

For a moment I assumed the delete had failed. It hadn't. The Pod really was destroyed.

But what I had deleted was the *actual* state. The desired state — a ReplicaSet saying "I want three" — hadn't moved at all. A controller noticed the gap and filled it, exactly as designed.

To actually remove the thing, you have to change the wish: delete the Deployment, or scale it to zero.

> **You can't delete your way out of a desired state. You can only change what's desired.**

---

# Step 3: The Objects You Actually Write

You rarely write a Pod by hand. You write something that *owns* Pods, because ownership is what gives you the desired-count semantics in the first place.

A Deployment doesn't manage Pods directly. It manages ReplicaSets, and each ReplicaSet manages a set of identical Pods.

```mermaid
flowchart TB
  D["Deployment<br/>3 replicas of my-app:v4"] --> R1["ReplicaSet v4<br/>desired: 3"]
  D -.-> R2["ReplicaSet v3<br/>desired: 0 — kept for rollback"]
  R1 --> P1["Pod"]
  R1 --> P2["Pod"]
  R1 --> P3["Pod"]
```

That extra middle layer looks like bureaucracy until you realize it's exactly what makes a rolling update possible — which is the next section.

The other workload objects are just different shapes of wish:

| Object | What it declares |
|---|---|
| **Deployment** | "N identical, interchangeable Pods, and here's how to replace them" |
| **StatefulSet** | The same, but each Pod keeps a stable name and its own storage — for databases, Kafka, anything where Pod #2 is not interchangeable with Pod #5 |
| **DaemonSet** | "One Pod on every node" — log collectors, storage drivers, network plugins |
| **Job / CronJob** | "Run this to completion, once / on a schedule" |

---

# Step 4: Two Components That Get Collapsed Into One

This was my own confusion, and it's worth untangling carefully, because the two components have almost nothing to do with each other.

| | kube-scheduler | Deployment controller |
|---|---|---|
| Decides | which **node** a new Pod lands on | at what **pace** old Pods are replaced |
| When | once, at Pod creation | continuously, throughout a rollout |
| Inputs | resource requests, free capacity, nodeSelector, affinity, taints | maxSurge, maxUnavailable, readinessProbe |

**kube-scheduler** looks for Pods with no node assigned yet. It filters — which nodes can fit this? — then scores the survivors, then writes a node name onto the Pod.

And then it's finished. The scheduler makes a one-time decision. A Pod bound to a node is not moved later because that machine got busy. (Rebalancing needs a separate component entirely.)

**The Deployment controller** is the one running your rollouts, and it does it the only way a convergence engine can: by changing numbers.

![Rolling update step by step across two ReplicaSets]({{ "/assets/images/posts/kubernetes-is-a-convergence-engine/rolling-update.png" | relative_url }})

Look at what the Deployment never does. It never "restarts a container." It raises the desired count on the new ReplicaSet, lowers it on the old one, and the ReplicaSet controllers handle the rest.

One gotcha worth burning into memory: the signal that a new Pod is ready for traffic is its **readinessProbe**. Without one, Kubernetes considers a container ready the instant the process starts. If your app spends ten seconds opening database connections and warming caches, traffic arrives during those ten seconds.

A surprising share of "we see brief 5xx during every deploy" is exactly this and nothing else.

---

# Step 5: What a Cluster Actually Is

I used to think a cluster was an abstraction with nothing behind it. If the nodes are the machines, what else is even there?

Quite a lot, it turns out.

> **A cluster is a control plane plus a set of nodes. And the control plane is the part that actually *is* the cluster.**

```mermaid
flowchart TB
  subgraph cluster["One Kubernetes cluster"]
    subgraph cp["Control plane"]
      API["API server"]
      ETCD["etcd — where the desired state lives"]
      SCH["kube-scheduler"]
      CM["controller-manager"]
    end
    subgraph n1["Node 1"]
      K1["kubelet"]
      PA["Pods"]
    end
    subgraph n2["Node 2"]
      K2["kubelet"]
      PB["Pods"]
    end
  end
  cp --> n1
  cp --> n2
```

In a managed cluster — EKS, GKE, AKS and friends — the provider runs the control plane for you. That's why you never see those components. Not because they don't exist.

The sharpest way I can put it:

> **The cluster's real body is etcd.**

Take every worker node offline and the cluster still exists. Your Deployments, Services and declared state are all intact; there is simply nowhere to run Pods. Destroy etcd and the cluster is gone, no matter how many machines are still powered on and healthy.

Nodes are replaceable compute. The ledger is the thing.

## Which answers "does a cluster have permissions of its own?"

Yes — and not as a figure of speech. Every Kubernetes resource falls into exactly one of two scopes.

| Scope | Examples | What follows |
|---|---|---|
| **Cluster-scoped** | Node, PersistentVolume, StorageClass, Namespace, ClusterRole, CRD | Belongs to no namespace. Needs a ClusterRole and ClusterRoleBinding. Set up **once per cluster** — doing it in one cluster does nothing for another. |
| **Namespace-scoped** | Pod, Deployment, Service, PVC, ConfigMap, Secret, Ingress | A Role and RoleBinding is enough. Created separately in each namespace. |

This is where most "why do I have to do this four times?" frustration comes from. Installing a storage driver is cluster-scoped work, repeated in every cluster. Creating the claim that uses it is namespace-scoped work, repeated in every namespace.

Two smaller things while we're here, because both caught me out.

A **namespace is not a security boundary.** It's a naming and quota boundary. It lets resource names repeat, and it gives RBAC, ResourceQuota and NetworkPolicy something to attach to. The isolation comes from those three — not from the namespace itself.

A **Secret is not encrypted.** It's base64-encoded, and sits in plaintext in etcd unless encryption-at-rest is explicitly enabled. Its real value is pulling credentials out of your image and your source code and turning them into something injected at runtime.

---

# Step 6: Where Helm Fits

My guess was that Helm sat one level above Kubernetes and could push a change to several clusters at once. That's wrong, and the correction is genuinely useful.

> **Helm is a YAML template engine with a release ledger. It acts on exactly one cluster, one namespace, per invocation.**

A chart is a folder of templates plus default values:

{% raw %}
```
my-chart/
├── Chart.yaml           metadata
├── values.yaml          defaults
├── values-us.yaml       overrides for one environment
├── values-sg.yaml       overrides for another
└── templates/
    ├── deployment.yaml  full of {{ .Values.something }}
    └── service.yaml
```
{% endraw %}

A single `helm upgrade` does four things:

1. Read `values.yaml`, then override parts of it with `values-us.yaml`
2. Render every {% raw %}`{{ ... }}`{% endraw %} in `templates/` into plain Kubernetes YAML
3. Send that YAML to the API server of **whichever cluster your current kubeconfig context points at**
4. Store a release record — just a Secret — inside that cluster

Step 3 is the one I had backwards. The target cluster is not a Helm setting. It's your local context.

```mermaid
flowchart LR
  CH["one chart<br/>templates + default values"]
  CH --> RU["render with values-us.yaml"]
  CH --> RT["render with values-sg.yaml"]
  RU --> KU["plain Kubernetes YAML"]
  RT --> KT["plain Kubernetes YAML"]
  KU --> CU["cluster: us<br/>(kubeconfig context us)"]
  KT --> CT["cluster: sg<br/>(kubeconfig context sg)"]
```

So "ship to US and Singapore" is two separate runs. In a CI pipeline they sit on adjacent lines and feel like one action, but they succeed and fail completely independently.

Step 4 is what Helm buys you over a bare `kubectl apply`. Because the rendered output of every past release is stored in the cluster, you get `helm history`, `helm rollback` to a specific revision, and an uninstall that removes everything that release created. Plain `kubectl apply -f` knows only the file in front of it — not what the previous version looked like, and not which resources belong together.

One principle falls out of the template-plus-values split, and it's worth stating on its own:

> **The image should be byte-identical across environments.**

No environment-specific URLs, hostnames or credentials baked in. Every difference arrives at runtime through environment variables, ConfigMaps and Secrets. The day you find yourself building a separate image for one environment is the day that principle broke.

---

# My Mental Model of Kubernetes

```mermaid
flowchart TB
  Y["you — kubectl apply or helm upgrade"] --> E["etcd<br/>the desired state"]
  E --> C["controllers<br/>compare, then act"]
  C --> W["ReplicaSet · StatefulSet · DaemonSet · Job"]
  W --> P["Pods"]
  P --> N["nodes, chosen once by kube-scheduler"]
  N -.->|observed| C
```

Four sentences:

You write a desired state, and it lives in etcd.

Controllers compare it against reality, forever.

Whatever gap they find, they close.

Everything that looks like a feature — healing, scaling, rollouts, service discovery — is that one loop wearing different clothes.

---

# What's Next

There's a hole in this picture.

Pods come and go constantly, and every new one gets a new IP. So how does anything find anything? And when a request arrives from the outside world, how does it reach the right Pod out of several hundred?

I had a vague idea that each cluster must have some sort of router node handling all of this. That turns out to be wrong in an interesting way, and it's where I'll pick up next.

---

# Final Thought

I spent a long time learning Kubernetes as a vocabulary list. Deployment, Service, ConfigMap, Ingress, taint, toleration. Each term memorized on its own, each one a separate little fact.

But the vocabulary was never the hard part.

The hard part is noticing that none of those objects actually *do* anything.

They are all just statements about how the world ought to look.

Everything that really happens is a controller, somewhere, quietly closing a gap.