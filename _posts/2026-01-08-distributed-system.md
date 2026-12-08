---
layout: default
title: "608. distributed system"
tags: cs600
use_math: true
---


# Distributed System
---
> A distributed system is many machines with no shared clock and independent failure, and the field is the work of reconstructing the two guarantees a single machine gave for free, a global "now" and all-or-nothing failure. The post first loses both, then rebuilds them by agreement among the machines, and ends on the systems that stand on that agreement, from a file share to a training run across sixteen thousand GPUs.

<!-- Arc (mirrors §604's C10K spine: each section's problem is created by the previous section's answer):
  §I   the break     — one machine becomes many; the model, the channel and the clock each lose a guarantee
  §II  the rebuild   — copies buy availability and cost agreement; consistency names the promise, consensus keeps it, atomic commit stretches it over transactions
  §III systems       — storage, computation and training, each standing on the above
Ordered as the textbooks order it: DDIA Part II, Kleppmann's Cambridge notes, Tanenbaum & van Steen, Coulouris (DFS), MIT 6.5840; GIOS P4L1-P4L4 feed 1.1, 1.2, 2.2 and 3.1.
Pairs with §604 (one machine's concurrency), §605 (the wire, RPC's stub), §606 (one database's transactions), §607 (etcd under K8s).
Naming and security, textbook chapters of their own, are left to §605 (DNS, TLS) and §607 (service discovery).
DDP and FSDP inside one server are device.exe's subject, tensor parallelism in serving scheduler.exe's; §3.3 keeps to what crossing servers adds. -->

<!-- https://tkayyoo.tistory.com/27 -->
<!-- https://docs.nvidia.com/datacenter/tesla/mig-user-guide/#concepts (GPU partitioning, from old parallel-computing stub) -->

## I
---

### **1.1. System Model**

<p style="margin-bottom: 12px;"> </p>

{% comment %}
Arc: why leave one machine, what is lost, and the assumptions every protocol must state.
  p1: scale-out — one box caps capacity and fails whole; the datacentre as one computer; Lamport's quip as the price
  p2: the line — partial failure, not core count; a silent peer is dead, slow or cut off, indistinguishably
  p3: the model — links, nodes, timing; a result holds only under its model
  p4: the limit — two generals (no certainty over a lossy link), Byzantine generals; the datacentre's middle ground
{% endcomment %}

A single machine scales up only so far, its cores, memory, and disks bounded above by the largest server on the market, and it fails as one, taking every service it hosts down with it. [Scaling out]() across many commodity machines relaxes both bounds at once, as capacity grows by adding nodes and the loss of any one no longer stops the whole. The [warehouse-scale computer]() (Barroso and Hölzle, 2009) takes this to its conclusion, treating a datacentre of thousands of servers as one machine with the network for its bus. The price is a new kind of failure, which Lamport put in 1987 as a system in which a computer you did not know existed can render your own unusable.

The dividing line is therefore [partial failure](), not the number of processors. Eight GPUs on NVLink inside one server (§601#2.4) answer to one kernel, which observes a failed device directly instead of inferring it, so the box remains a parallel machine. Nodes of a cluster instead crash, reboot, and disconnect independently while the rest keep running, and a node observes a peer only through the messages it sends. A peer gone silent may have crashed, may be overloaded, or may sit behind a broken link, the three being indistinguishable from the receiving end, and every mechanism below is a way of acting correctly without knowing which.

Nothing can be proved without saying what may go wrong. Every protocol therefore states a [system model](), three assumptions about i) links, [reliable]() (every message arrives) or [fair-loss]() (a message may be lost, but one retried forever arrives); ii) nodes, [crash-stop]() (a node halts for good), [crash-recovery]() (it restarts with its disk, not its memory), or [Byzantine]() (it may behave arbitrarily); and iii) timing, [synchronous]() (delays under known bounds), [asynchronous]() (no bound at all), or [partially synchronous]() (bounds that hold only eventually). A result holds only under its model, and a stronger model admits a simpler protocol, correct only while its assumptions hold.

Even a simple goal can be out of reach. In the [two generals problem]() (Akkoyunlu et al., 1975) two armies must attack together, coordinating by messengers who may be captured, and since the last messenger of any finite exchange may be lost<!-- , its sender never learning that the plan is shared -->, no protocol guarantees agreement over a lossy link. The [Byzantine generals]() (Lamport, Shostak, and Pease, 1982) add traitors, against whom agreement needs more than three times as many generals as traitors (with unsigned messages). Datacentre software settles in the middle, crash-recovery nodes over fair-loss links under partial synchrony, and trades certainty for timeouts, retries, and quorums.

### **1.2. Communication**

<p style="margin-bottom: 12px;"> </p>

{% comment %}
Arc: what the stub hides, what a timeout cannot tell, how an exactly-once effect is still had, and the caller who need not wait.
  p1: the disguise — Waldo et al.: latency, memory, partial failure; Deutsch's fallacies
  p2: the timeout — four indistinguishable cases; at-most-once vs at-least-once; the £100 transfer
  p3: exactly-once — impossible as delivery, possible as effect; idempotence, request IDs, the end-to-end argument
  p4: messaging — decoupling in time and space; queues delete, logs retain; the log returns below
{% endcomment %}

Those timeouts hide beneath the stub of §605#4.4, which makes a remote call read as a local one. [Waldo et al.]() (1994) argued that the resemblance is precisely the hazard, since a remote call differs from a local one in latency (four to five orders of magnitude above a local call), in memory (a pointer means nothing at the far end), and above all in partial failure, where a local call either returns or takes its caller down with it. The [fallacies of distributed computing]() (Deutsch and others at Sun, 1994) list the assumptions the disguise induces, from a reliable network and zero latency to infinite bandwidth<!-- and a single administrator -->, each falsified in production. <!-- the actor model (Erlang; Akka, Ray) drops the disguise, every interaction an asynchronous message between isolated actors -->

Partial failure surfaces as the timeout. A caller that hears nothing cannot tell whether i) the request was lost; ii) the server crashed before executing it; iii) the server executed it and then crashed, or its reply was lost; or iv) the server is merely slow, and only in the first two cases is a retry safe. Birrell and Nelson's [at-most-once]() semantics resolve the ambiguity by never retrying blindly, accepting that a call may not happen, whereas [at-least-once]() semantics retry until a reply arrives, accepting that it may happen twice. A transfer of £100 makes the choice concrete, as the first risks a lost payment and the second a double one.

[Exactly-once]() delivery is impossible over a lossy channel, for the reason the two generals cannot agree, but an exactly-once effect is not. It follows from at-least-once delivery to an [idempotent]() receiver (i.e. applying a request twice equals applying it once), as setting a balance is and adding to it is not. Any operation becomes idempotent under a client-chosen request ID that the server stores with the result and replays on a duplicate, as Stripe's *Idempotency-Key* header does for payments. The [end-to-end argument]() (Saltzer, Reed, and Clark, 1984) explains why this lives in the application, as TCP discards duplicates only within one connection (§605#2.2).

A caller that needs no reply need not wait for one. [Message-oriented middleware]() places a broker between the ends, decoupling them in time (the consumer may be down when the producer sends) and in space (neither addresses the other). A [message queue]() (e.g. RabbitMQ, SQS) hands each message to one consumer and deletes it on acknowledgement, whereas a [log]() (e.g. Kafka, LinkedIn, 2011) appends messages to partitioned, replicated files that each consumer reads at its own offset, so a message outlives its reading and the stream can be replayed. The append-only log returns below as the structure on which replication and consensus are built.

### **1.3. Time & Order**

<p style="margin-bottom: 12px;"> </p>

{% comment %}
Arc: physical time fails, logical time orders, vectors detect concurrency, and total order needs agreement.
  p1: physical clocks — drift (200 ppm, 17 s a day), NTP's skew, last-writer-wins losing writes
  p2: Lamport clocks — happens-before plus message edges; C(a) < C(b) one way only; the tie-broken total order
  p3: vector clocks — concurrency detected exactly; Dynamo's carts
  p4: broadcast orders — FIFO, causal, total; total order stalls on one crash without agreement
{% endcomment %}

A log orders the messages of one partition, but events on different machines share no clock. Each keeps time with a quartz oscillator that drifts with temperature and age, by up to 200 parts per million in Google's budget, about 17 seconds a day. The [network time protocol]() (NTP, Mills, 1985) corrects it against reference servers but must estimate the network delay it subtracts, so it bounds the [clock skew]() between machines only to about a millisecond on a LAN and tens of milliseconds across the internet.<!-- and a corrected clock may jump backwards --> Events closer than the skew cannot be ordered by timestamp, and a store keeping the latest-stamped write silently discards one that in fact came later.

Lamport (1978) observed that a system needs the order of events more than their time. His happens-before (§604#3.2) extends across machines with one more edge, a message's send preceding its receipt. A [logical clock]() realises it with a counter per node, incremented at each event and carried on every message, a receiver advancing its own counter past the one it receives. Then $a \to b$ implies $C(a) < C(b)$, though not conversely, as unrelated events may carry any pair of counters. Breaking ties by node identifier extends the partial order to a total order that every node computes alike, which Lamport used to grant a lock in request order without a central server.

A Lamport timestamp cannot reveal that two events are [concurrent]() (i.e. unrelated by happens-before), which is exactly what a replicated store must detect when two clients update one key. [Vector clocks]() (Fidge and Mattern, 1988) keep one counter per node, merged by componentwise maximum on receipt, so that $V(a) < V(b)$ holds if and only if $a \to b$, and two incomparable vectors mark a conflict. Exactness costs a vector as long as the number of nodes. Amazon's Dynamo (2007) attached such vectors to every object and returned concurrent versions to the application to merge, its shopping cart taking the union of both, so a deleted item could reappear.

Ordering matters most when every node must apply the same stream of updates. A [broadcast]() delivers each message to every node under a guarantee of order, i) [FIFO]() keeps each sender's messages in the order sent; ii) [causal]() also respects happens-before across senders; and iii) [total-order]() delivers all messages in one sequence at every node. The first two need only the timestamps a message carries. Lamport's tie-break seems to give the third, yet a node may deliver a message only once no earlier-stamped one can still arrive, which it learns only from every node, so one crash halts delivery everywhere. A total order that survives failure needs the nodes to agree.

## II
---

### **2.1. Replication & Partitioning**

<p style="margin-bottom: 12px;"> </p>

{% comment %}
Arc: copy and split, then the three ways to keep copies in step, then where each key lives.
  p1: the two moves — replication (survival, reads, latency) and partitioning (capacity); copies diverge
  p2: leader-follower — one log, sync vs async, failover, split brain, epochs; electing is consensus
  p3: leaderless — Dynamo's quorums, r + w > n, repair; concurrent writes need the clocks above
  p4: partitioning — range, hash, consistent hashing; cross-partition writes need atomic commit
Absorbs 606's commented-out §IV (replication, sharding, 2PC).
{% endcomment %}

Nodes must agree because they share data, spread across machines for two reasons. [Replication]() keeps identical copies on several nodes, so the data survives the loss of a node, reads spread across replicas, and a replica near the user cuts latency. [Partitioning]() (or sharding) instead splits the data so that each node holds a subset, which is how a dataset outgrows one disk. Production systems do both, replicating each partition typically three times across failure domains (e.g. racks, availability zones). Partitioning is bookkeeping, but replication creates the field's central difficulty, as copies updated at different moments by different clients diverge.

The simplest discipline routes every write through one [leader](), which ships its log to [followers]() that apply it in order, as PostgreSQL streams its WAL (§606#2.3) to standbys. [Synchronous replication]() acknowledges a write only once followers hold it, trading latency for durability, while [asynchronous replication]() acknowledges at once and loses the unshipped tail if the leader dies. [Failover]() promotes a follower, yet a deposed leader that was only slow may resume accepting writes. Two leaders at once, a [split brain](), fork the log, so leaders carry an [epoch]() number by which followers reject a stale one, and electing one is itself a problem of agreement.

[Leaderless replication]() (Dynamo, and after it Cassandra and Riak) drops the leader, and a client sends each write to all $n$ replicas and counts acknowledgements. A write succeeds at $w$ acknowledgements and a read queries $r$ replicas, and whenever $r + w > n$ every read set intersects every write set, so some replica in the read holds the latest write (e.g. $n = 3$, $w = r = 2$). Stale replicas are repaired on read or by background [anti-entropy]() that compares hash trees. Without a leader to order them, two concurrent writes to one key reach replicas in different orders, and the store must either merge them by the vector clocks above or let the later timestamp win and drop the other.

Partitioning decides which node owns a key. [Range partitioning]() assigns contiguous key ranges (e.g. Bigtable, HBase), so a range scan touches few nodes, but sequential keys such as timestamps concentrate writes on one [hot spot](). [Hash partitioning]() spreads keys uniformly at the cost of range scans, and its naive form, $\text{hash}(k) \bmod n$, remaps almost every key when $n$ changes. [Consistent hashing]() (Karger et al., 1997) places nodes and keys on one ring and assigns each key to the next node clockwise, so a node joining or leaving moves only about $1/n$ of keys. A write spanning partitions, however, now needs every owner to apply it or none, a problem taken up at the end of this section.

### **2.2. Consistency**

<p style="margin-bottom: 12px;"> </p>

{% comment %}
Arc: name the promise, descend the ladder, price the top rung, and meet the ladder in a product.
  p1: the contract — linearisability as one copy; strict consistency unrealisable; what needs the top rung
  p2: the ladder — sequential, causal, eventual; §604#3.2's memory models over a network; DSM met it early
  p3: the price — CAP during a partition, PACELC otherwise; CP and AP stores
  p4: in practice — session guarantees; S3 before and after December 2020; consistency chosen per request
GIOS P4L3 (DSM: strict, sequential, causal, weak).
{% endcomment %}

Copies that diverge must still answer reads, and a [consistency model]() is the contract stating which values a read may return while writes are in flight. The strongest practical contract is [linearisability]() (Herlihy and Wing, 1990), under which the store behaves as a single copy. Each operation appears to take effect at one instant between its call and its return, so that once a write completes no later read returns an older value. [Strict consistency](), ordered by absolute time, sits a rung higher but is unrealisable, since clocks cannot order close events. A lock, a leader election, or a uniqueness check (e.g. one username, one seat) needs the top rung.

Each lower rung trades an ordering for speed and availability. [Sequential consistency]() (§604#3.2) drops real time, so a read may return a value already overwritten, [causal consistency]() keeps only happens-before, so concurrent writes may arrive in different orders at different nodes, and [eventual consistency]() promises only that replicas converge once writes stop. The ladder is §604#3.2's for cores stretched over a network, and [distributed shared memory]() (DSM, Li and Hudak, 1986) met it early, paging one address space across workstations until contested pages bounced between them under sequential consistency, which later DSM systems relaxed (e.g. release consistency).<!-- TreadMarks, 1994 -->

- <div style="background-color: white; padding: 8px; display: inline-block; font-size: 11px; max-width: 500px; overflow-x: auto;">
  <table>
    <tr style="background-color: #eef2f7; font-family: sans-serif;"><th>Model</th><th>A read may return</th><th>Example</th></tr>
    <tr><td><b>Linearisable</b></td><td>only the latest completed write</td><td>etcd, Spanner</td></tr>
    <tr><td><b>Sequential</b></td><td>a write in one order all clients share, possibly stale</td><td>ZooKeeper reads</td></tr>
    <tr><td><b>Causal</b></td><td>any write not older than one it depends on</td><td>MongoDB causal sessions</td></tr>
    <tr><td><b>Eventual</b></td><td>any write, replicas converging once writes stop</td><td>DNS (§605#3.1), Dynamo</td></tr>
  </table>
  </div>
  <div style="font-size: 11px; font-style: italic; color: #666; margin-top: 5px;">The consistency ladder, each rung admitting more stale reads than the one above.</div>

The [CAP theorem]() (Brewer's conjecture, 2000, proved by Gilbert and Lynch, 2002) prices the top rung. When a network [partition]() separates replicas, a system must either refuse some requests, staying linearisable, or answer on both sides, staying available, but cannot do both. The popular reading, choose two of three, misleads, since partitions are not optional and the choice arises only while one lasts. [PACELC]() (Abadi, 2012) completes it, as else, in normal operation, a system still trades latency against consistency, a linearisable write waiting on a quorum. In these terms etcd and ZooKeeper choose consistency, while Dynamo and Cassandra default to availability.

Between the rungs lie the guarantees a single client notices, [read-your-writes](), [monotonic reads](), and their kin (Terry et al., 1994), which even an eventually consistent store can offer by keeping a session on replicas that have seen its writes. S3 shows the ladder's commercial weight. Until December 2020 an overwritten object could be read stale and a newly written one could be missing from a listing, so Hadoop's S3Guard kept a DynamoDB table to make listings consistent, a layer the strong read-after-write guarantee then retired. Many stores let the caller choose per request, as Cassandra's *ONE*, *QUORUM*, and *ALL* do, putting the ladder in the query itself.

### **2.3. Consensus**

<p style="margin-bottom: 12px;"> </p>

{% comment %}
Arc: define the problem every earlier one reduces to, learn what cannot be had, then how Raft has the rest, then how applications borrow it.
  p1: the problem — agreement, validity, termination; leader election and total-order broadcast reduce to it; state machine replication
  p2: FLP — no guaranteed termination with one crash in the asynchronous model; safety unconditional, liveness under partial synchrony
  p3: Raft — election by majority and term, replication by majority, the up-to-date rule; 2f + 1 nodes
  p4: coordination services — Chubby, ZooKeeper, etcd; leases; the paused holder and the fencing token
{% endcomment %}

[Consensus]() asks nodes, each proposing a value, to decide on one under three conditions, i) agreement, no two nodes decide differently; ii) validity, the decided value was proposed; and iii) termination, every correct node eventually decides. The earlier problems reduce to it, as electing a leader is agreeing on its identity, and total-order broadcast, agreeing on each next message, is equivalent to it (Chandra and Toueg, 1996). The consequence, implicit in Lamport's 1978 paper, is [state machine replication](), where replicas of a deterministic service applying one agreed log pass through identical states, so agreeing on a log makes any service fault-tolerant.

The [FLP result]() (Fischer, Lynch, and Paterson, 1985) proves that in the asynchronous model no deterministic protocol guarantees termination if even one node may crash. A schedule can always delay the message that would settle the decision, and a delayed node is indistinguishable from a dead one. The theorem forbids guaranteed termination, not consensus. Practical protocols never compromise agreement and rely on partial synchrony for progress, deciding whenever the network behaves for long enough, while randomised ones (Ben-Or, 1983) terminate with probability one. Safety holds unconditionally and liveness conditionally, the split §604#3.4 drew for locks.

[Paxos]() (Lamport, devised 1989, published 1998) became the canonical solution, notorious for resisting understanding, so [Raft]() (Ongaro and Ousterhout, 2014) was designed to be taught. In [leader election](), a follower that hears no heartbeat within a randomised timeout starts a new [term]() and requests votes, and as a candidate needs a majority and any two majorities share a node, each term has at most one leader. In [log replication](), the leader commits an entry once a majority stores it, and voters refuse a candidate whose log is behind their own, so committed entries survive every election. A cluster of $2f + 1$ nodes thus tolerates $f$ crashes, hence the usual three or five.

Few applications run consensus themselves. [Chubby]() (Google, 2006), [ZooKeeper]() (Yahoo, 2010), and [etcd]() (CoreOS, 2013) package it as a small store with linearisable writes, watches, and [leases](), on which applications build leader election and locks, as Kubernetes keeps its whole cluster state in etcd (§607#3.1). A lease-based lock still fails one way, as a holder paused by garbage collection past its lease resumes believing it holds the lock while a successor already does. The remedy is a [fencing token](), a number the lock service increases with every grant and the protected storage checks, rejecting any write that carries a token lower than one it has already seen.

### **2.4. Distributed Transactions**

<p style="margin-bottom: 12px;"> </p>

{% comment %}
Arc: atomicity across partitions is a stricter agreement; 2PC solves it and blocks; replicating the coordinator unblocks it; Spanner's clock orders what logs cannot.
  p1: atomic commit — every participant may veto; unanimity, not a majority
  p2: 2PC — prepare and commit; blocking in doubt; 3PC only under bounded delays
  p3: Spanner's structure — Paxos per partition, 2PC across groups; what remains is ordering across groups
  p4: TrueTime — the interval, commit wait, external consistency; the clock bounded, not removed
{% endcomment %}

A transaction that writes to several partitions (e.g. a transfer debiting an account on one shard and crediting one on another) must commit on all of them or on none, the atomicity of §606#2.1 now spanning machines. The [atomic commit]() problem resembles consensus but differs in one respect, as any participant may veto, since a node unable to apply its part (e.g. a violated constraint, a full disk) forces the whole transaction to abort. Consensus may settle on any proposed value with a majority, whereas atomic commit may decide to commit only if every participant votes yes, so it cannot proceed without hearing from all of them.

[Two-phase commit]() (2PC, Gray, 1978) assigns the decision to a [coordinator](). In the prepare phase it asks every participant to vote, and a participant voting yes first makes its changes durable and promises to commit if told, after which it may no longer abort on its own. In the commit phase the coordinator logs the outcome and broadcasts it. The protocol is correct but [blocking](), as a participant that has voted yes and then loses the coordinator can neither commit nor abort, and holds its locks [in doubt]() until the coordinator recovers. [Three-phase commit]() (Skeen, 1981) removes the blocking only by assuming bounded delays, which a partition violates.

The remedy is to replicate the coordinator itself. [Spanner]() (Google, 2012) runs a Paxos group per partition and 2PC across the groups. Every participant, the coordinator included, is thus a replicated state machine that survives the loss of a minority, and an in-doubt transaction waits for a new Paxos leader rather than a repaired machine. What remains is to order transactions across groups that share no log, so that a read at any instant sees a consistent snapshot across all of them, and Spanner does it by returning to the physical clock and bounding its error.

Its [TrueTime]() API answers *now()* with an interval $[\text{earliest}, \text{latest}]$ certain to contain true time, its half-width $\varepsilon$ held to a few milliseconds by GPS and atomic clocks in every datacentre. A transaction takes a commit timestamp no earlier than the interval's upper end, then [commit-waits]() until the lower end passes it before releasing its locks, so any transaction that starts after it in real time receives a larger timestamp. Timestamp order thus agrees with real time, and Spanner offers [external consistency]() (i.e. linearisable transactions), at the cost of waiting about $2\varepsilon$ per commit. The clock error that broke ordering earlier is thus bounded rather than eliminated.

## III
---

### **3.1. Distributed Storage**

<p style="margin-bottom: 12px;"> </p>

{% comment %}
Arc: the remote file system, its two extremes and the semantics between, then each design's answer, ending at object storage.
  p1: DFS — behind the VFS; remote access vs upload/download; caching forces sharing semantics (UNIX, session)
  p2: NFS vs AFS — stateless with close-to-open, stateful with callbacks and session semantics; NFSv4 turns stateful (GIOS P4L2's v3 vs v4)
  p3: GFS — one master off the data path, 64 MB chunks on three chunkservers, relaxed record append; HDFS
  p4: object storage — whole objects over HTTP as session semantics in the extreme; conditional writes as compare-and-swap
GIOS P4L2 (DFS models, sharing semantics, NFS, Sprite).
{% endcomment %}

File systems met these problems first. A [distributed file system]() (DFS) mounts a remote server's files behind the same VFS as a local disk (§603#3.3), its design spanning two extremes. Under [remote access]() every operation is an RPC, so all clients see one copy but pay a round trip each time, whereas under [upload/download]() a client fetches the whole file, works locally, and writes it back, fast but blind to other clients. Caching sits between, and [sharing semantics]() fix when a write becomes visible to other clients, from [UNIX semantics]() (every write visible at once) to [session semantics]() (visible only once the writer closes, to readers who open afterwards).

[NFS]() (Sun, 1984) took the stateless road. Its server keeps no record of open files, each request carrying its own file handle and offset, so a crashed server just reboots while clients retry, most operations being idempotent. Clients cache blocks, flush on close, and revalidate on open and every few seconds, a compromise called [close-to-open consistency](). [AFS]() (Carnegie Mellon, 1983) took the stateful road, caching whole files on local disk under a [callback](), a promise to report changes<!-- the server's promise to notify the client of a change -->, which spared revalidation and let a few servers carry hundreds of workstations under session semantics. [NFSv4]() (2000) later turned stateful, its [delegations]() reviving those callbacks.

Google's [GFS]() (Ghemawat, Gobioff, and Leung, 2003) rebuilt the file system for multi-gigabyte files written by appends and read in long scans. A single [master]() holds all metadata in memory, while files are split into 64 MB [chunks](), each replicated on three [chunkservers](), and a client asks the master only where a chunk lives, then streams from the chunkservers, keeping the master off the data path. Its consistency is deliberately relaxed, as a concurrent [record append]() lands at least once at an offset GFS chooses, so readers tolerate duplicates and padding, a cost moved into the application for throughput. Hadoop's [HDFS]() (2006) reimplemented the design in the open.

[Object storage]() (e.g. Amazon S3, 2006) went further, trading the file interface for a flat namespace of whole objects addressed over HTTP. An object cannot be modified in place, only replaced by a new PUT that becomes visible as a unit, which is session semantics in the extreme, and why *fsspec* or a FUSE mount such as Mountpoint shows a written file only once it is closed. Since 2024 a PUT may also be conditional, *If-None-Match* refusing to overwrite an existing key and *If-Match* refusing to overwrite a changed one, a compare-and-swap on which a table format can commit atomically, where Delta Lake on S3 had needed a DynamoDB table to arbitrate concurrent writers.

### **3.2. Distributed Computation**

<p style="margin-bottom: 12px;"> </p>

{% comment %}
Arc: computation brought to the stored data, made fault-tolerant by re-execution, then by lineage, with the shuffle as the cost and streams as the unbounded case.
  p1: MapReduce — two functions, locality, the shuffle, re-execution, backup tasks
  p2: Spark — the disk round trip per iteration; RDDs and lineage; lazy evaluation
  p3: the shuffle — narrow vs wide dependencies, stages, tuning as shuffling less
  p4: streams — the log as source, snapshots of state and offsets, exactly-once effect, event time and watermarks
{% endcomment %}

With the data spread over thousands of disks, [MapReduce]() (Dean and Ghemawat, 2004) moved the computation to it. Programmers who knew nothing of distribution could process terabytes with two functions, a [map]() turning each record into key-value pairs and a [reduce]() folding all values that share a key. The framework splits the input along GFS chunks, schedules each map task on or near a machine holding its chunk, then [shuffles]() the intermediate pairs, hashing each key to one of $R$ reduce tasks. Faults are met by [re-execution](), a deterministic task simply run again elsewhere, and [backup tasks]() race the last stragglers, without which a large sort ran 44% longer.

MapReduce writes every job's output to the replicated file system, so an iterative algorithm (e.g. logistic regression, PageRank) pays a disk round trip per iteration. [Spark]() (Zaharia et al., 2010) keeps intermediate data in memory as [resilient distributed datasets]() (RDDs), immutable partitioned collections that record their [lineage]() (i.e. the transformations producing them). A lost partition is recomputed from its parents rather than restored from a replica, which makes fault tolerance nearly free on the common path, and transformations are evaluated lazily, so a whole chain is planned before it runs. On iterative workloads it ran an order of magnitude faster.

The shuffle is where distribution costs most. Transformations with [narrow dependencies]() (e.g. *map*, *filter*) compute each output partition from one input partition on the same node. [Wide dependencies]() (e.g. *groupByKey*, *join*) instead require every input partition to send to every output partition, an all-to-all exchange of $m \times r$ blocks that serialises (§605#4.1), crosses the network, and usually spills to disk. Spark therefore cuts a job into [stages]() at each wide dependency, and most tuning of a distributed query, from partition counts to [broadcast joins]() that ship a small table to every node instead, amounts to shuffling less.

A stream is input that never ends, and the append-only log met earlier becomes its natural source. Stream processors such as Flink read log partitions continuously and recover from failure by periodically snapshotting operator state with the input offsets, adapting the [snapshot algorithm]() of Chandy and Lamport (1985), so a restart rewinds both to a consistent cut and replays. With idempotent or transactional sinks, the replay yields the exactly-once effect seen earlier. Time returns as well, since a window over [event time]() must decide when late events have stopped arriving, which a [watermark]() estimates, a heuristic and never a guarantee.

### **3.3. Distributed ML**

<p style="margin-bottom: 12px;"> </p>

{% comment %}
Arc: a training run as a distributed system; its bandwidth, its barrier and its failures, each met by something above.
  p1: the scale — Llama 3 405B on 16,384 H100s, 419 unexpected interruptions in 54 days
  p2: bandwidth — ring all-reduce's 2(N-1)/N, the ninefold drop at the server's edge, Megatron's placement
  p3: the barrier — synchronous steps wait for the slowest; parameter servers' staleness as eventual consistency; the return to synchrony
  p4: failure — checkpoint interval (Young), elastic training, the rendezvous on etcd
Single-server DDP/FSDP is device.exe's, serving's tensor parallelism scheduler.exe's.
{% endcomment %}

Training is the heaviest such computation, as a frontier model outgrows any single machine, and so a training run is a distributed system with every problem above. Meta trained Llama 3 405B on 16,384 H100 GPUs (2024), and over a 54-day stretch the job was interrupted unexpectedly 419 times, about once every three hours, mostly by hardware (e.g. failed GPUs, their HBM, network links). Within one server, data and model parallelism are questions of kernels and memory, but across servers they inherit the network's limited bandwidth, the barrier of a synchronous step, and partial failure, and these three, rather than the arithmetic, set the cost of a run.

Data parallelism averages gradients with an [all-reduce]() per step (§601#2.4). The [ring all-reduce]() passes chunks around $N$ workers in two sweeps, each worker sending $2(N - 1)/N$ times the gradient size, nearly constant in $N$ and so bandwidth-optimal, though its $2(N - 1)$ steps add latency, which tree variants cut. Per-GPU bandwidth drops ninefold at the server's edge, from 450 GB/s each way on NVLink to 50 GB/s on a 400 Gb/s InfiniBand port. [Megatron-LM]() (Narayanan et al., 2021) therefore keeps [tensor parallelism](), communicating inside every layer, within a server, and [pipeline parallelism](), passing only activations between stages, across servers, with data parallelism outermost. <!-- DDP buckets gradients and overlaps their all-reduce with the rest of the backward pass -->

A synchronous step is a barrier, since no worker applies the averaged gradient before all have contributed, so one throttled GPU or congested link slows thousands. [Parameter servers]() (e.g. DistBelief, Dean et al., 2012) once answered with asynchronous SGD, letting workers push gradients and pull weights at their own pace, which is eventual consistency applied to a model, each worker computing on weights a few updates stale. Staleness costs convergence, and large-scale training settled on synchronous all-reduce, adding spare [backup workers]() whose late gradients are dropped (Chen et al., 2016) or finding and replacing slow ranks.

With a failure every few hours, progress survives only by [checkpointing](), writing weights and optimiser state to distributed storage and restarting from the latest copy. The interval is itself an optimisation, as frequent checkpoints waste time writing and rare ones waste work redone, and Young's first-order optimum (1974), $\sqrt{2 \delta M}$ for checkpoint cost $\delta$ and mean time between failures $M$, balances the two. [Elastic training]() (e.g. *torchrun*) goes further, letting a job continue on fewer nodes after a loss, its workers re-forming the group through a [rendezvous]() that can be backed by etcd, so the last application of the post rests on the consensus of its middle.
