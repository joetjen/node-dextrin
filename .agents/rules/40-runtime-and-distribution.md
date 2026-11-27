# Runtime, Capacity, and Distributed Execution

## Errors

### Error contracts

- Identify and handle every reasonably possible failure; expected failures get explicit, consistent error contracts.
- Never silently ignore, broadly swallow, or replace errors with ambiguous fallback values.
- Preserve original error, cause, stack trace, diagnostic context whenever possible.
- Cover validation failures, unavailable dependencies, timeouts, exhausted retries, partial failures, cleanup failures, process exits, Task failures, message-processing failures.
- Unexpected failures stay observable and interact correctly with OTP supervision/recovery.

### Concurrent failures

- Never lose errors from Tasks, spawned processes, workers, callbacks, background operations.
- Consume async results; handle exits, timeouts, cancellation, partial completion deliberately.
- Define which process/layer owns reporting, retries, acknowledgement, cleanup, final failure handling.
- Never ack a message or report success before all required work succeeded.
- Preserve the original failure when reporting, cleanup or retry handling also fails.

### Sentry

- Report errors to Sentry by default via `asco_sentry`; no competing project-local integration, no bypassing its boundary.
- Include maximal relevant context: original error, stack trace, operation, component, `asco_trace_id`, domain ids, dependency failure details, retry state, concurrency context.
- Reporting never alters, hides or replaces the original error or caller-visible contract; reporting failures never interfere with cleanup, supervision, retries, failure propagation.
- One reporting owner per failure; no repeated reports across layers.
- Filter an expected error only via explicit documented policy; reporting is default.
- Never include credentials, secrets, auth data, or unnecessary sensitive/PII data.

## Distributed, Kubernetes-safe execution

- Assume: concurrent execution by multiple processes and instances; an instance may restart, lose connectivity or vanish anytime; duplicate delivery of messages/jobs; out-of-order events; remote success after caller timeout; retries repeat side effects, amplify load, race the original.
- Local process state, Agent, ETS, in-memory flags are never cluster-wide state/sync. No reliance on process-local counters, node-local uniqueness or unverified local-singleton assumptions for distributed correctness.
- Required side effects idempotent or protected by durable dedup/coordination.
- Atomic ops, transactions, optimistic concurrency, distributed locks, other coordination only where the domain requires.
- Retry limits, backoff, timeouts, ownership, cleanup, acknowledgement explicit.
- Test races, duplicates, retries, process exits, partial failures deterministically.

## Backpressure and capacity

### Capacity contracts (mandatory)

- Every HTTP endpoint, message consumer, job runner, background worker, outbound client, concurrent pipeline defines behavior when work arrives faster than it completes. Never indefinite buffering.
- Finite max queued work, in-flight work, concurrency, batch size, admission wait, processing time wherever applicable.
- Define overload mode: block briefly, reject, defer to durable queue, or drop explicitly non-essential work.
- Reject/defer before exhausting memory, schedulers, mailboxes, connection pools, downstream services.
- No unbounded process spawning, task creation, list accumulation, mailbox growth, in-memory queues.
- GenServer cast is not backpressure; no unlimited cast-based ingress.
- Reserve capacity for health checks, shutdown, control messages, essential recovery.
- No tenant, endpoint, queue, job type or priority class may monopolize shared capacity; separate pools/queues/quotas/weighted admission only for a concrete isolation need.

### Capacity config and scope

- Concurrency, queue depth, batch size, prefetch, timeout, retry, pool, threshold values: named functions in the owning Config boundary; safe internal defaults in Config code unless external override genuinely required.
- Document per limit whether it applies per process, consumer, application, pod, tenant, service or deployment; never present a per-pod limit as deployment-wide guarantee.
- Account for replica count in total concurrency, connections, downstream demand.
- Align worker concurrency with DB, KeyDB, RabbitMQ, HTTP and other downstream pool capacity; independent worker pools must not each consume a shared downstream pool's full capacity.
- Simple static bounds until measurements show need for adaptive control.

### Kubernetes compute resources

- Every deployable app container declares explicit CPU request, memory request, memory limit in version-controlled Helm values; never rely on Kubernetes copying limit into missing request.
- CPU limit: explicit measured decision; set when cluster policy or isolation requires, else may be omitted to allow safe bursting; document the choice (CPU limits can throttle latency-sensitive BEAM workloads).
- Requests = expected sustained scheduling need; limits = safe containment; never copy arbitrary values between services.
- Requests ≤ limits; count every app, sidecar and init container in pod totals.
- Budgets live in Helm values, never app env vars or the app `Config` module.
- Size staging and production independently from measurements; same deployment structure and app behavior.
- Each independently deployed umbrella app has its own budget.
- Align HTTP concurrency, RabbitMQ prefetch, worker concurrency, pools, in-memory buffering with pod budget; Kubernetes limits are not backpressure.
- Base changes on observed CPU, memory working set, peaks, GC, throttling, OOM kills, restarts, latency, throughput; keep justified headroom.
- Unexpected `OOMKilled`, sustained throttling, resource restart loops = production defects to investigate, not normal scaling.
- Utilization-based HPA requires proper requests (utilization relative to them); prefer workload metrics (queue depth) when they better represent demand.
- Verify rendered Helm manifests, document sizing rationale; no workspace-wide numeric CPU/memory default.

### Connections and channels

- As few connections, channels, sockets, sessions, client processes as safely possible; as many as measured workload and required isolation need.
- Per external dependency: documented per-instance connection budget and its deployment-wide multiplication by pod count.
- No connection/channel per request, message, job or operation unless the protocol strictly requires it.
- Reuse source-owning clients, supervised connections, bounded pools; never unbounded/dynamically growing pools.
- Pool, connection, channel counts via Config accessors; document why multiple pools/connections are needed. Hundreds require concrete measured evidence and explicit rationale.
- Never grow pools to hide slow operations, missing backpressure or downstream saturation.
- Separate resources when protocol mode or failure isolation requires: RabbitMQ inbound vs outbound, different vhosts, KeyDB Pub/Sub, MariaDB read vs write repos, blocking operations. Never combine incompatible traffic just to cut connection count.
- Long-lived connections started/supervised by the owning ASCO library; temporary resources closed deterministically.
- Bounded reconnect with backoff + jitter (no storms on simultaneous pod restarts); failed operations never each create a replacement connection.
- Define pool exhaustion, checkout timeout, disconnect, partial availability, reconnection behavior explicitly.

### HTTP server and client

- Every HTTP-exposing service uses `asco_http_server` for inbound HTTP: its server, router, controller, request pipeline, parser, structured error, security-header, telemetry, health-check facilities.
- `asco_http_listener` owns the adapter-neutral listener contract: adapter discovery/selection, binding, port lookup, protocol limits, listener-wide connection and request capacity, raw body and response size limits, suspension, draining, bounded shutdown.
- Concrete listeners live in focused adapter libraries; `asco_http_listener_bandit` (Bandit + Thousand Island) is the sole current default provider; another adapter only for a concrete requirement. Adapters depend on the listener contract; core and consumers never depend directly on a server package.
- No project-local listener infrastructure on Bandit, Thousand Island or another adapter; no direct dependency on them outside the corresponding adapter library.
- HTTP behavior owners (`asco_http_server`, `asco_health_check`, `asco_prometheus`) may use Plug for focused route/middleware semantics but start listeners only via `asco_http_listener`.
- Service HTTP code: routes, boundary validation, authorization, domain behavior only.
- Route-specific parsing, semantic request limits, auth-aware quotas, overload mapping, request deadlines belong in `asco_http_server`, not duplicated service middleware. Stricter route-specific body/response/concurrency limits configured in the behavior owner; listener-wide hard boundary from `asco_http_listener` stays.
- Missing reusable inbound capability: add to `asco_http_server` first, then consume.
- Outbound: `asco_http_client` (bounded pools, per-request timeouts, mandatory rate limiting, mandatory circuit breaking).
- HTTP clients never retry on their own: each request is exactly one attempt; sending `Idempotency-Key` never implies retry. Retrying is an explicit per-client choice via opt-in `asco_http_client_retry`; never enabled by default or by another library.
- `asco_http_client` owns the adapter-neutral contract, never depends on Finch or another transport; `asco_http_client_finch` is the sole current default provider; another adapter only for a concrete requirement.
- No app-level outbound request queue without a concrete buffering requirement; rate/circuit admission rejects immediately with structured result, never accumulates hidden work.
- OAuth, per-caller service-to-service bearer tokens (ONS HTTP-71, `91-ons-http.md`: inbound verification with constant-time comparison, outbound injection), HTTP caching, idempotency-key generation, codecs: separate optional middleware libraries; never in core client, core server or transport adapter.
- Outbound middleware via `ASCO.HTTP.Client.Middleware`: preparation in declaration order, completion in reverse; an early response (cache hit) still passes through remaining reverse completion middleware.
- `asco_http_client_idempotency` when mutation requests need stable `Idempotency-Key`; preserve caller-owned logical key across retries and regenerated requests; never a new key per transport attempt.
- Caching: `asco_http_client_cache` outbound, `asco_http_server_cache` inbound; both delegate RFC 9110/9111 policy and storage contracts to `asco_http_cache`, no local cache semantics.
- Enabled cache middleware needs an explicit `ASCO.HTTP.Cache.Store`: `asco_http_cache_memory` only for deliberately instance-local caches; `asco_http_cache_redis` when multiple BEAM instances/pods need coherent entries or invalidation.
- App max cache TTL caps origin freshness, never invents freshness. Never store hop-by-hop fields, bypass `no-store`, reuse `no-cache` without validation, ignore `Vary`, or share private/unauthorized responses contrary to RFC 9111.
- `asco_http_server_idempotency`: optional Plug when mutation routes enforce `Idempotency-Key`; after canonical ASCO route identity is installed, before any Plug consumes the body. Requires explicit `ASCO.HTTP.Server.Idempotency.Store`; `asco_http_server_idempotency_redis` for cluster coherence. Idempotency storage and response-cache storage are separate state models; never share records or store behaviours.
- `Idempotency-Key` is a widely deployed convention whose IETF spec is still a draft, not an RFC; raw field values by default unless a peer explicitly requires the draft Structured Field form.
- Overload mapping:

```toon
overload_responses[2]{scope,status,reason}:
  "client|credential|tenant|quota",429,"Too Many Requests"
  "service|instance capacity",503,"Service Unavailable"
```

- `Retry-After` when a safe delay is known; reject before expensive work or side effects.
- Never hold an HTTP request in an internal queue beyond its useful deadline.
- Preserve whether rejection came from quota, local capacity, dependency capacity or timeout in the designated ASCO error contract.

### RabbitMQ ownership and topology

- Every RabbitMQ-using service uses `asco_rabbitmq` (source-owning) and its standard connection, topology, internal headers inbox, headers outbox, service queue, consumer, producer, retry, publisher-confirm, telemetry, health-check facilities. Never reimplement in service code; add missing reusable capability to `asco_rabbitmq`.
- Unless an explicitly documented compatibility/operational requirement says otherwise, build every queue name via `ASCO.RabbitMQ.Queue` (ONS MQ-14, MQ-15, MQ-16, COM-10; `92-ons-rabbitmq.md`, `90-ons-core.md`):

```toon
queue_name:
  pattern: "<priority>_<availability>_<service>[_<suffix>...]"
  separator: "_"
  suffix_charset: "[a-z0-9_]"
queue_policies[2]{position,default,alternative,alternative_condition}:
  priority,top,none,"deliberately low priority, or a queue without consumers such as retry tiers and the buried queue"
  availability,ha,nopo,"high availability deliberately not required"
queue_types[2]{availability,x_queue_type,declaration}:
  ha,quorum,explicit
  nopo,classic,explicit
queue_environments[3]{environment,required_suffix,max_messages,work_queue_expires}:
  development,hostname,250,"configurable, default 1 hour"
  staging,null,2500,null
  production,null,null,null
```

- `<service>` (COM-10, COM-11): lowercase `[a-z0-9-]`; identical to AMQP `app_id`, `User-Agent` product token and service exchange prefix; matches repository name. Its position after the two policies is the queue's service-name prefix; purpose suffixes only after it.
- Suffixes `snake_case`; never a raw value with other characters (e.g. user reference `2-14228298`).
- Library-named queues/exchanges per service and vhost; `<duration>` = tier delay in the largest unit dividing it exactly (`30s`, `2m`, `1h`, `1500ms`):

```toon
library_queues[2]{purpose,name}:
  "delay-ladder tier","none_ha_<service>_retry_<duration>"
  "buried queue","none_ha_<service>_buried"
service_exchanges[5]{exchange,type,purpose,available}:
  "<service>.outbox",headers,"the only exchange the service publishes events to (MQ-10)",now
  "<service>.inbox",headers,"internal; the service's queues are bound to it",now
  "<service>.internal",headers,"service-internal commands and work; only the service's own work queues are bound to it (COM-5)","ONS batch 4"
  "<service>.retry",headers,"the library's delay ladder, routed by x-retry-tier",now
  "<service>.bury",fanout,"the dead-letter target of the broker policy",now
```

- Existing non-conforming names are grandfathered (MQ-14, ONS §1.7 in `90-ons-core.md`): document each as a deviation in `CONTRACTS.md`; rename only with a migration plan agreed with producers and consumers.
- Declare `x-queue-type` explicitly on every queue; never `x-ha-policy` or lazy mode.
- `null` message limit = unlimited unless an explicit requirement sets a bound.
- Development work queues (topology, dynamic, producer-declared) carry `x-expires` from the library's development profile. Retry tiers and buried queue never expire (no consumers). Staging/production declarations never carry `x-expires` from this policy.
- Application code never publishes into a queue directly (default exchange `""`): events → `<service>.outbox` (MQ-10); service-internal commands/work → `<service>.internal` (COM-5), never `<service>.outbox` (other services bind there broadly).
- `<service>.internal` arrives with ONS batch 4 of `asco_rabbitmq`. Until a service moved onto it: its existing direct-queue publishes are a recorded transition, not a pattern for new code; the library publishes them `mandatory` (unroutable = error, never silent loss) and logs a deprecation warning once per queue and node.
- Only the library's retry topology routes by queue name: copy → `<service>.retry`; only broker TTL dead-lettering returns it to its work queue.
- Internal commands use the owning logical consumer app's default queue; dedicated command queue only when a documented ordering, isolation, availability, capacity or compatibility requirement makes sharing unsafe.
- Consumers own their inbox bindings and service queue. Producers never know consumer queue names nor publish directly to a consumer queue or internal inbox.
- Exempt (internal, outside ONS scope): per-key internal queues (one per entity, runtime-declared) that only the owning service publishes to and consumes. Workspace case: Ask's per-creator inbox and outbox queues on vhost `ask`.
  - They may be published via the default exchange; their suffix may carry a raw user reference (not MQ-14 `snake_case`).
  - Document each in the service's `CONTRACTS.md` as internal; add no new per-key queue without the same justification (a creator's messages consumed only while online, by the replica holding the creator, in order); consume via `ASCO.RabbitMQ.SharedConsumer` (one channel per consumer module and node, never one consumer per queue).
- Private intra-service events routed by stable target service identity + event type/routing key; never by target application, process, pod or queue name.
- Never add or consume an `asco-target-application` header; producers need not know which app(s) implement the target service behavior.
- Message `type` header = routing key. Target service only establishes the service-level inbox binding; each consumer app dispatches supported types internally.
- Each logical consumer app owns its durable queue; its replicas consume the same queue as competing consumers (horizontal scaling, no duplicate delivery per replica).
- Several consumer apps needing the same event: one queue each, each bound to the service-level routing contract; never a recipient list in the message.
- Deliberately irrelevant message (a type in the service's documented contract handled by another app of the same service): acknowledge, with bounded observability.
- Type outside every documented contract of the service, or invalid payload: permanent failure, reject to bury queue (MQ-43). Never requeue forever for an unimplemented type.
- Optional source-service/source-application headers are provenance for observability only, never routing authority.
- Default: `/` vhost with standard durable topology. Private service vhost needs a concrete isolation, permission, capacity, compatibility or operational reason.
- Exchange, queue, binding, connection, prefetch, retry, timeout config behind the owning Config boundary.
- Keep standard library behavior unless a documented service requirement necessitates deviation.
- Incompatible existing topology arguments = startup failure; declarations safe under concurrent pod startup.
- Service `CONTRACTS.md` documents per event: producer, type, schema version, envelope, headers, routing contract, identity, ordering, duplicate behavior, retry, dead-letter behavior, sensitivity, compatibility, trace propagation (ONS COM-70).
- Preserve `asco_trace_id`, `traceparent`, `tracestate` across RabbitMQ boundaries.
- Finite positive prefetch from consumer/downstream capacity; every unacked delivery counts against local capacity. RabbitMQ is the durable waiting buffer; never copy deliveries into an unbounded local queue.
- Ack only after all required processing and side effects succeed.
- Failure classification (ONS MQ-43):
  - success: ack;
  - transient: republish confirmed copy with `x-retry-count + 1` to the service's delayed-retry topology, then ack original; bounded by `max_retries` (default 5) and a max age;
  - permanent or retries exhausted: reject without requeue (`basic.reject`, `requeue: false`); broker dead-letters to `<service>.bury` (fanout, durable) → `none_ha_<service>_buried`.
- Terminal outcome of every failed delivery is that rejection, buried by the dead-letter policy; never discard, quarantine or requeue.
- Never `nack`/`reject` with `requeue: true`; never retry without delay; never discard without reaching the bury queue, except deliberately irrelevant + acked.
  - Exception, recorded deviation (the *release*): a delivery that never reached a handler (arrived while consumer's admission gate closed or consumer stopping, or consumer tag/queue unknown) is handed back with `requeue: true`. Reason: closing the channel would also return and duplicate every in-flight delivery; the quorum delivery limit bounds any loop. Only via `ASCO.RabbitMQ.SharedConsumerChannel.release/2`, which `ASCO.RabbitMQ.SharedConsumer` logs and counts as `message.release`; library documents reason, constraint, revisit condition. No other requeue exists.
  - Unpublishable retry copy: buried (reject without requeue, reason `retry_unpublishable`), never requeued.
  - Callback exiting without result, or unrestorable consumer state: transient → delayed retry.
- Dead-letter exchange and quorum delivery limit (crash-loop safety net) via broker policy, not queue arguments, so they change without redeploy and without changing declared queues (MQ-44). Retry-tier queues excluded from that policy (they dead-letter back to the work queue via their own arguments).
- Retry delay: fixed 30 s, or several increasing tiers (`none_ha_<service>_retry_<duration>`); both satisfy MQ-44.
- Every rejection loud: error log with consumer, queue, `message_id`, `type`, reason, `x-retry-count`, no payload; telemetry event; counter (MQ-50).
- Monitor every `*_buried` queue; document manual replay (MQ-45, MQ-51).
- Consumers idempotent (redelivery, retry, crashes, uncertain acks create duplicates).

### Private vhosts and bridging

- Justified private vhost: use `asco_rabbitmq` named connections.
- Canonical shared ingress stays in `/`: consume the service queue there, transfer incoming events to an exchange in the private vhost.
- No ad hoc per-service cross-vhost bridge; when needed add one reusable confirmed-transfer capability to `asco_rabbitmq`.
- Bridge: publish and get broker confirm before acking source delivery; preserve original envelope, message identity, headers, content type, schema version, trace context.
- Uncertain publication = duplicate-capable at-least-once transfer with bounded delayed retry, terminal failure, telemetry, loop prevention, health reporting.
- Cross-service outgoing events stay available through the canonical outbox in `/` (named `/` connection or reusable confirmed outbound bridge).

### Tasks, mailboxes, deadlines, cancellation

- Prefer supervised tasks; always consume async results and exits. No unsupervised fire-and-forget for required operations.
- Set `max_concurrency`, ordering, timeout, timeout cleanup deliberately.
- Bound or monitor mailboxes with sustained external traffic; keep slow work out of control-plane processes.
- Finite admission, queue, processing, dependency, shutdown timeouts.
- Prefer end-to-end deadline/remaining budget over fresh full timeout per layer; child never gets more time than the parent has left.
- Consume late replies, clean up timed-out work (no stale messages, orphan tasks).
- Cancellation does not reverse remote side effects; keep idempotency and uncertain-outcome handling.
- Distinguish admission timeout, queue timeout, processing timeout, dependency timeout, caller cancellation, uncertain remote completion.

### Retry control

- One retry-owner layer; prevent nested retries across clients, workers, consumers, supervisors.
- Retry only transient failures; never validation, authorization, contract or other permanent ones.
- Side-effecting retry requires idempotency or a durable idempotency key.
- Bound by attempts and total elapsed time; exponential backoff + jitter unless the source-owning integration defines better.
- Honor valid `Retry-After` within remaining deadline.
- Stop when no longer useful or local/downstream capacity stays saturated. Retries count in capacity calculations.

### Kubernetes health-check ownership

```toon
workload_health[2]{workload,asco_health_check,probes,failure_contract}:
  "long-running deployable service",required,"startup|readiness|liveness","graceful drain and health lifecycle"
  "finite Kubernetes CronJob",forbidden,none,"validate configuration; run one bounded unit; report actionable failure; exit non-zero"
```

- Finite CronJob: explicit execution deadline, intentional Job retry policy, overlap policy, safe idempotency; never turn an unavailable dependency into an indefinitely running unhealthy process.
- No competing project-local probe servers/endpoints.
- Library owning a health-relevant runtime capability publishes a discoverable `ASCO.HealthCheck.Provider` returning validated `ASCO.HealthCheck.Resource` values; pure libraries without runtime resources need none.
- Capability library may compile/publish its provider but never forces `asco_health_check` to start transitively in every consumer. Each long-running deployable app owns a direct runtime dependency and an `ASCO.HealthCheck.Policy` classifying every discovered resource essential/optional and assigning named gates; finite CronJob omits it.
- `asco_health_check` application owns its state, scheduler, cycle tasks, dedicated probe listener; services configure policy and runtime, never manually supervise or duplicate those children.
- Startup checks gate required init; readiness = ability to accept work, essential dependency availability, sustained capacity exhaustion.
- Liveness shallow, independent of DB, KeyDB, RabbitMQ, HTTP, other external dependencies.
- Bounded `asco_health_check` timeouts, latest safe resource snapshot, consecutive-result thresholds against flapping. Health results are current state, not an HTTP cache.
- Never drop readiness for a momentary spike or make many saturated pods leave service at once (overload amplification).
- Graceful shutdown: stop admission, readiness false via `asco_health_check`, drain bounded in-flight work within termination budget.

### Distributed synchronization hierarchy

- Avoid coordination when idempotency or an existing atomic source-owned operation suffices. Escalate in order:

```toon
coordination_hierarchy[4]{rank,mechanism,use_when}:
  1,"service-local KeyDB through asco_redis","temporary divergence, duplicates, uncertain outcomes, and eventual convergence are safe"
  2,RabbitMQ,"durable work distribution, redelivery, or serialized consumption"
  3,"MariaDB through asco_ecto_mariadb and the logical schema package","KeyDB and RabbitMQ cannot guarantee a required correctness invariant"
  4,"direct BEAM-node communication","explicitly approved infrastructure exception only"
```

- No MariaDB schema merely because SQL locking is convenient; first document why KeyDB and RabbitMQ are insufficient.

### Service-local KeyDB

- Topology: two-node writable active-replica, multi-master, asynchronously replicated; not strongly consistent, not sharded Redis Cluster. Persistence, replication, `WAIT` do not make it strongly consistent. In a partition, conflicting ops can succeed on both nodes and resolve without preserving the invariant.
- Use for cache coordination, presence, advisory ownership, approximate rate limiting, best-effort capacity tracking, other duplicate/eventual-convergence-safe behavior.
- Never sole correctness mechanism for strict mutual exclusion, exclusive leadership, exact global semaphores, monotonic fencing, correctness-critical dedup, unique allocation, exactly-once execution.
- Every KeyDB coordination contract defines fail-open/fail-closed, ownership, key shape, TTL, cleanup, retention, atomicity, timeout uncertainty, retry bounds, split-brain behavior, loss/duplicate tolerance.
- Never silently fall back from KeyDB coordination to pod-local state.
- Reusable atomic commands, scripts, streams, leases, advisory coordination: deepest appropriate layer in `asco_redis`.
- Pub/Sub only for lossy notifications; Streams only when their configured persistence and at-least-once behavior satisfy the contract.
- Each service uses only its own attached KeyDB; its umbrella apps may share it via strict app boundaries; never access another service's KeyDB.
- Staging and production: separate clusters, separate KeyDBs; never add `RUN_ENV` prefixes (`staging`, `prod`, legacy `stg`) just for environment separation.
- Namespace keys only as needed among umbrella apps, components, capabilities, tenants, domain entities actually sharing the KeyDB.
- Every key family: one source-owning module; document schema, type, TTL, retention, atomicity.
- Future sharing across services/environments requires redesigned, documented key namespacing before enabling.

### MariaDB strict coordination

- Only when a required invariant needs stronger coordination than KeyDB/RabbitMQ contracts provide.
- Every coordination read/write via `asco_ecto_mariadb`, the logical schema package, `:write` role; never decide from a read replica.
- Prefer unique constraints, conditional updates, optimistic versions, short `SELECT ... FOR UPDATE` transactions.
- No `GET_LOCK()` by default (connection-scoped ownership interacts badly with pools/transactions).
- No HTTP, RabbitMQ, KeyDB, filesystem or other external work while holding DB locks or an open coordination transaction.
- Indexed locking predicates; bounded retry on deadlocks and lock timeouts.
- Keep idempotency (caller timeout, primary failure, replication, failover cause uncertain outcomes).

### MariaDB read consistency and repo selection

```toon
mariadb_roles[2]{role,allowed,forbidden}:
  read,"ordinary queries explicitly tolerant of replica lag","writes|transactions|locks|coordination|current authorization decisions|read-after-write"
  write,"writes|transactions|locks|coordination|uniqueness|current authorization decisions|read-after-write|consistency-sensitive reads",null
```

- Invoke via `ASCO.Ecto.MariaDB.with_repo(database_module, role, callback, options)` with the passive logical schema package as `database_module`; never address runtime Repo modules directly.
- Read-your-writes workflow: subsequent dependent reads stay on `:write`; never sleep/poll for replication.
- Never write or open transactions via `:read`; never imply one transaction spans `:read` and `:write`.
- Replica results may be stale, missing, reordered; document where it affects the caller's contract.
- No automatic retry of every failed replica query against the primary; any fallback explicit, bounded, observable, justified by the consistency contract.
- Prevent stale replica data overwriting newer cache state (read from write repo or use version/timestamp contract).
- Reusable replica-lag detection or repo routing goes into `asco_ecto_mariadb` before any service-local workaround.
- Unit-test repo selection via injected boundaries/fakes; real replication-lag and failover verification in manual integration tests unless explicitly requested.
- No workspace-wide acceptable-lag threshold; justified project limit/policy behind that project's `Config` module.

### Direct node communication

- Not by default: reliable discovery in the established Kubernetes installation needs Kubernetes API access and administrator configuration.
- Requires explicit approval covering Kubernetes API discovery, RBAC, distribution ports, authentication, TLS, membership, partitions, restart behavior, administrator support.
- Never assume DNS discovery works here unless a concrete deployment demonstrated and documented it.

### Capacity observability and verification

- Measure accepted, rejected, queued, active, timed-out, retried, dead-lettered, dropped work where applicable.
- Measure queue depth, mailbox pressure, pool saturation, connection/channel counts, checkout waits, reconnect attempts, admission wait, processing duration, coordination contention, with bounded-cardinality metadata.
- Log overload state transitions and useful summaries, not every repeated rejection.
- Deliberate `429` or expected capacity rejection may be excluded from Sentry by this explicit policy.
- Unexpected controller failures, dependency failures, invariant violations, exhausted operations, coordination failures stay reportable via `asco_error`, one reporting owner.
- Unit-test every capacity boundary, rejection result, timeout classification, retry limit, cleanup path, state transition deterministically; inject clocks, jitter sources, capacity probes instead of sleeps.
- StreamData for invariants (e.g. in-flight work never exceeds its bound).
- Real KeyDB, MariaDB, RabbitMQ, HTTP, load, network-partition, pool-exhaustion, multi-pod tests: manual integration tests unless explicitly requested.
