---
title: "How a Request Actually Reaches a Pod"

date: 2026-10-14

permalink: /posts/how-a-request-reaches-a-pod

topics:
  - cloud

tags:
  - kubernetes
  - networking
  - load-balancing
  - infrastructure
  - cloud

header:
  teaser: /assets/images/post-covers/cover-how-a-request-reaches-a-pod.jpg
  cover: mark
---

# Why I Wrote This

Pods are disposable. That's the entire design.

Kubernetes creates and destroys them constantly — a crash, a rollout, a node going down — and every new Pod comes up with a fresh IP address.

Which raises an awkward question. If the addresses never stop changing, how does anything find anything?

And a harder one. When a request arrives from the public internet, how does it reach the right Pod out of several hundred, running on machines nobody chose by hand?

For a long time I had a vague answer: surely every cluster has some kind of router. A node that receives traffic and forwards it onward.

That answer is wrong, and the way it's wrong is the most interesting thing I learned here.

> **There is no routing node. Nothing in a Kubernetes cluster sits in the middle and forwards everything.**

---

# Step 1: How Much Can a Forwarder See?

Before any Kubernetes piece makes sense, one bit of networking vocabulary — because it's the axis everything else sits on.

When people say "L4" and "L7" they're referring to layers of the OSI model. In practice only three ever come up.

| Layer | Protocol | What it can read |
|---|---|---|
| L3 — network | IP | Source and destination IP address |
| L4 — transport | TCP / UDP | IP addresses plus port numbers |
| L7 — application | HTTP, gRPC, WebSocket | The whole request: method, path, Host header, cookies |

The difference is simply **how far into the request the forwarder is willing to look.**

![What an L4 forwarder sees versus an L7 proxy]({{ "/assets/images/posts/how-a-request-reaches-a-pod/l4-vs-l7.png" | relative_url }})

An **L4 load balancer** sees a TCP connection arriving from `203.0.113.9:51234` headed for `10.96.14.2:443`. It can decide which backend address to hand that connection to. It cannot tell you whether this is `GET /api/users` or `POST /login` — that lives inside the TCP payload, and over HTTPS it's encrypted anyway.

An **L7 proxy** terminates the TCP connection, decrypts the TLS, and parses the actual HTTP request. Now it knows the method, the path, the Host header, the cookies.

That unlocks things L4 structurally cannot do:

- route by domain
- route by path
- terminate TLS, so certificates live in one place and backends speak plain HTTP
- rewrite headers, add `X-Forwarded-For`
- pin a session by cookie
- retry a failed request — L4 can only reconnect, which is not the same thing

The price is that L7 has to unwrap, buffer and re-send everything. L4 is close to pure kernel forwarding and costs almost nothing.

Hold onto this distinction. Kubernetes uses both, for different jobs.

---

# Step 2: Service — A Stable Address That Isn't a Process

The first problem is internal. Pod IPs change, so nothing can hardcode them.

A **Service** fixes this by giving a group of Pods one stable virtual IP — the ClusterIP — and one stable DNS name. Both outlive any individual Pod.

How does it know which Pods belong to it? A label selector.

```mermaid
flowchart LR
  S["Service: api<br/>ClusterIP 10.96.14.2:80<br/>selector: app=api"] --> E["Endpoints<br/>kept in sync by a controller"]
  E --> P1["Pod 10.244.1.7<br/>app=api · ready"]
  E --> P2["Pod 10.244.3.2<br/>app=api · ready"]
  E -.-> P3["Pod 10.244.5.9<br/>app=api · not ready yet"]
```

The Endpoints controller — another convergence loop, exactly like the ones in the previous post — keeps that list matching whichever Pods currently carry the label *and* pass their readiness check.

Now the part I had completely wrong.

> **A Service is not a process. It doesn't run anywhere. There is no machine you can point at and call "the Service."**

A Service is a set of forwarding rules. A component called `kube-proxy` writes those same rules onto **every node in the cluster**, into the kernel's iptables — or IPVS, or eBPF, depending on your networking plugin.

![Every node carries the same kube-proxy forwarding rules]({{ "/assets/images/posts/how-a-request-reaches-a-pod/no-routing-node.png" | relative_url }})

So when a Pod on Node 2 connects to `10.96.14.2:80`, the kernel *on Node 2* rewrites the destination to a real Pod IP before the packet ever leaves the machine. The traffic visits no central anything.

That's the answer to the routing-node question. There's no center because the rules are everywhere.

It also carries a consequence I'll come back to at the end: because this is kernel-level L4 forwarding, the backend is chosen essentially **at random**. It has no idea which one is busy.

---

# Step 3: Service Discovery Is Just DNS

A stable IP only helps if you can find it without memorizing it.

CoreDNS is an ordinary Deployment running inside the cluster. It watches the API server and turns every Service into a DNS record:

```
<service>.<namespace>.svc.cluster.local
```

```mermaid
flowchart LR
  A["your proxy Pod"] -->|"looks up api.prod.svc.cluster.local"| D["CoreDNS<br/>a Deployment in the cluster"]
  D -->|"10.96.14.2"| A
  D --- K["watches the API server<br/>one record per Service"]
```

So a service that needs to reach another one does a plain DNS lookup. Inside the same namespace, the short name is enough: `http://api:8080`.

No registry, no Consul, no Eureka, no client library to pull in. Kubernetes turned service discovery into the one thing every language already supports.

Want to know what exists? `kubectl get svc -A`, or query the API directly from your code.

---

# Step 4: Ingress — The L7 Layer, and Its Two Halves

Service solves internal addressing at L4. What it cannot do is send `console.example.com/api` to one backend and `analytics.example.com` to another, because it can't read either string.

That's Ingress. And the thing to get straight is that "Ingress" names two completely different objects.

An **Ingress resource** is a piece of YAML — a list of rules saying this hostname and this path go to that Service. It forwards nothing. It is a wish, in exactly the sense from the previous post.

An **Ingress controller** is a Deployment running real proxy software: nginx, Traefik, Envoy, HAProxy. It watches every Ingress resource in the cluster, compiles them into its own configuration, and then actually accepts and forwards HTTP traffic.

```mermaid
flowchart TB
  I["Ingress resource<br/>console.example.com/api points at Service api<br/>just YAML — forwards nothing"]
  I -->|watched by| C["Ingress controller<br/>nginx / Traefik / Envoy<br/>an ordinary Deployment"]
  C -->|"compiled into its own config"| R["now HTTP is really being forwarded"]
```

So the "thing that forwards requests" I had imagined does exist.

But it's **a set of ordinary Pods**. It can run three replicas. It can be rescheduled onto any node. It can crash and come back somewhere else entirely. It is not a special machine, and no node is reserved for it.

---

# Step 5: Getting In From Outside

The Ingress controller is a Pod, which means it has the same problem as every other Pod: nothing outside the cluster can reach it directly.

That last hop is solved by Service types — and the key insight is that they are **nested, not alternatives**.

![ClusterIP, NodePort and LoadBalancer as nested layers]({{ "/assets/images/posts/how-a-request-reaches-a-pod/service-type-ladder.png" | relative_url }})

**ClusterIP** is the default. A virtual IP reachable only from inside. Most Services never need anything more.

**NodePort** adds exactly one thing: the same port, somewhere in 30000–32767, opened on **every node in the cluster**. Hit any node's IP on that port and you reach the Service — including nodes where none of its Pods are running, because kube-proxy's rules are there too and will forward across machines.

This answered something I'd wondered about: nodes do not come with NodePorts. A node opens that port only because you created a NodePort Service, and only the one port that Service claimed.

**LoadBalancer** adds one more thing, and this is where the cloud enters.

Create a Service with `type: LoadBalancer`, and a component called the **cloud-controller-manager** — your provider's own implementation, running inside your cluster — notices it and calls the provider's API to *actually create a load balancer*. AWS gives you an NLB or ALB, GCP a forwarding rule, Azure a Load Balancer.

The provider then writes the public IP back into the Service's `status.loadBalancer.ingress`. That's why `kubectl get svc` shows `EXTERNAL-IP` as `<pending>` for a minute and then fills it in.

That load balancer is a real, billed resource living outside your cluster, pointed at every node's NodePort.

Which leads straight to a practical rule:

> **Every `type: LoadBalancer` Service creates its own cloud load balancer, and every one of them is billed separately.**

So the standard pattern is exactly one LoadBalancer Service in the entire cluster, sitting in front of the Ingress controller. Every application Service stays ClusterIP. All external traffic enters through that single door and gets sorted by domain and path at L7.

Without Ingress, twenty public services means twenty load balancers. That's what Ingress is really buying you.

One footnote worth checking in your own cluster: several providers offer a "direct to Pod" mode, where the load balancer's backend list holds Pod IPs instead of node IPs. That removes the NodePort hop entirely, saves a round of forwarding, and preserves the real client IP. Worth knowing which mode you're on before you spend an afternoon wondering why every request appears to come from a node.

---

# Step 6: What L4 Load Balancing Can't Do

One last thing, because it explains a design decision that otherwise looks like reinventing the wheel.

Service-level balancing happens in iptables. It picks a backend at random.

For a typical web service that's completely fine. Requests cost roughly the same, so randomness evens out.

It falls apart when request costs are wildly uneven — video processing, large analytical queries, anything where one request takes ten milliseconds and the next takes four minutes. Random assignment reliably produces one backend buried under heavy jobs while another sits idle.

Kubernetes cannot fix this, because fixing it requires knowing something Kubernetes doesn't have: how much work each backend is currently holding.

And it genuinely doesn't have it. The division of labour is worth spelling out, because the pieces are easy to mix up:

| Component | What it actually does |
|---|---|
| **cAdvisor** | Built into the kubelet. Exposes per-container CPU, memory, filesystem and network usage. |
| **metrics-server** | Aggregates that for `kubectl top` and the autoscaler. Stores no history — only the current value. |
| **Prometheus** | An independent project. It uses the Kubernetes API only for *service discovery* — to learn what to scrape — then pulls `/metrics` from each target itself, into its own time-series database. |
| **Your business metrics** | Queue depth, jobs in flight, model warm-up state. Yours to instrument and expose. Nothing in Kubernetes knows what a "job" is. |

So Kubernetes knows a container is using 1.2 cores and 3.4 GiB. It does not know there are ten jobs queued behind it.

If you need load-aware routing, there are three honest options:

| Approach | How it works |
|---|---|
| **Custom proxy** | Read your own metrics, pick the least-loaded backend. Most flexible; you maintain it forever. |
| **Service mesh** | Envoy sidecars support least-request and similar L7 policies — but based on in-flight connections, not your business semantics. |
| **Pull-based queue** | Stop routing altogether. Let workers pull jobs when they're free. |

The third is the one that gets skipped most often, and it's frequently the right answer. A worker that pulls work when it's ready is self-balancing by construction. There's no routing decision left to get wrong.

---

# My Mental Model

```mermaid
flowchart TB
  U["user on the internet"] --> LB["cloud load balancer<br/>created by cloud-controller-manager"]
  LB --> N["any node, on its NodePort"]
  N --> KP["kube-proxy rules in that node's kernel"]
  KP --> IC["Ingress controller Pod<br/>L7 — reads Host and path"]
  IC --> SVC["Service ClusterIP<br/>L4 — picks a backend at random"]
  SVC --> POD["your application Pod"]
  DNS["CoreDNS"] -.->|"resolves the Service name"| IC
```

Four ideas hold the whole thing together:

Pod IPs are disposable, so nothing addresses them directly.

A Service is a stable L4 address — and it's a rule replicated onto every node, not a process living anywhere.

Ingress adds the L7 layer that can read domains and paths, implemented by perfectly ordinary Pods.

Exactly one cloud load balancer sits in front of all of it, because each additional one costs real money.

---

# What's Next

Networking copes with the ephemerality of Pods by never depending on them.

Storage can't use that trick. Data has to outlive the Pod that wrote it — and often has to be visible to Pods running on entirely different machines.

That's where I'll pick up next: what actually happens when you mount a volume, and why one particular way of doing it is quietly being removed from production clusters everywhere.

---

# Final Thought

My wrong model had a certain logic to it. I assumed that anything which routes traffic must be a thing sitting in the path of the traffic.

That's true of the cloud load balancer. It's true of the Ingress controller.

It is not true of a Service — and the Service is the piece doing most of the work.

A Service is a rule that exists identically on every machine at once. There's no box to find, no process to restart, nothing to fail over.

It took me a while to accept that the most important networking object in Kubernetes isn't anywhere at all.