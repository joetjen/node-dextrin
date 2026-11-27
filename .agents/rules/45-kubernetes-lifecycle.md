# Kubernetes Application Lifecycle

## Ownership

- Long-running deployable services compose lifecycle behavior via source-owning ASCO libraries; no competing project-local lifecycle managers.

```toon
lifecycle_owners[3]{library,owns}:
  asco_health_check,"Kubernetes startup, readiness, liveness, lifecycle state, drain coordination"
  asco_http_server,"inbound HTTP admission, listener shutdown, HTTP connection draining"
  asco_rabbitmq,"deferred consumer startup, consumer cancellation, unacknowledged-delivery handling, publisher draining"
```

- Missing reusable lifecycle capability: add to the deepest appropriate source-owning library, consume from services via documented public contracts.

## Startup

- Probe and graceful-drain rules here apply to long-running workloads. Finite Kubernetes CronJobs follow the fail-fast execution contract of the health-check ownership section (rule 40) and host no probe infrastructure.
- Validate deterministic configuration and invariants synchronously before starting dependent work; invalid → fail startup immediately.
- Start probe infrastructure without prematurely admitting business traffic or message consumption.
- Startup checks bounded, side-effect-free, idempotent, safe under many concurrent pod starts.
- Deferred work: subscribe to the named gate via `ASCO.HealthCheck.Gate.subscribe/1` and consume `{:asco_health_gate, ...}` transition messages; never poll.
- Defer RabbitMQ consumers via `asco_rabbitmq` until the service startup latch completes.
- No DDL, migrations, backfills, destructive reconciliation or unbounded initialization at startup.
- Transient dependency outage ≠ deterministic invalid config: on transient outage stay unready with bounded source-owned reconnect/backoff; never hide it or create an uncontrolled crash loop.
- Bound every startup operation; startup-probe budget covers documented worst-case valid startup time.

## Graceful drain

- Start draining explicitly before normal supervision-tree termination; `terminate/2` may be a defensive fallback, never the only mechanism starting or guaranteeing a drain.
- Readiness false via `asco_health_check` before stopping ordinary children; keep probe endpoint up long enough for Kubernetes to observe it.
- Stop admitting HTTP requests, RabbitMQ deliveries, scheduled jobs, background work before waiting for accepted work.
- Only bounded in-flight work finishes, tracked via explicit source-owned contract, never an arbitrary sleep.
- Cancel RabbitMQ consumers cleanly; ack only completed work; leave interrupted deliveries unacked so channel/connection closure makes them safely redeliverable.
- Await required publisher confirms within remaining shutdown budget.
- Stop pools and other dependencies only after their users drained.
- Interrupted operations idempotent and retry-safe after deadline, crash, connection loss, forced pod termination.
- Child position alone does not guarantee required lifetime: account for OTP's reverse child-termination order; verify the complete nested supervision structure.

## Shutdown budgets and hooks

- Normalized startup, drain, shutdown durations in the owning service Config module.
- App drain deadline < `terminationGracePeriodSeconds`, with documented safety margin for endpoint propagation and forced cleanup.
- Component budgets (sequential or parallel) fit within overall termination deadline and remaining end-to-end budget.
- No infinite production shutdown timeout unless an unavoidable technical constraint has the established `Idiomatic Elixir exception` rationale and a documented Kubernetes termination consequence.
- When endpoint-removal propagation requires, use `preStop` to invoke the explicit source-owned drain contract before SIGTERM; `preStop` idempotent, bounded by the same budget, safe with concurrent SIGTERM, repeated drain request or partial shutdown.
- Prefer observable lifecycle state over blind sleep; unavoidable bounded propagation delay is configured and documented as part of the termination budget.

## Probes and rollout

- Liveness shallow, independent of external dependencies; startup/readiness cover initialization and admission capability.
- Probe timeout, period, consecutive-result thresholds set deliberately: responsive under load, no flapping, no amplifying dependency failures.
- Startup probe unsuccessful until required init completes, then the latched startup result from `asco_health_check`.
- Every deployable workload documents production availability target and replica-count rationale.
- Production workload needing uninterrupted availability: ≥2 replicas; single replica only with explicitly documented accepted downtime and recovery behavior.
- Never `replicas: 1` as distributed-correctness/singleton mechanism; single logical owner uses the coordination hierarchy (rule 40).
- `replicas: 0` = explicit disabled state; document why absent.
- Spread replicas across nodes/failure domains via topology-spread constraints or anti-affinity; choose hard vs preferred from verified cluster capacity so availability rules never make the workload permanently unschedulable.
- HPA min replicas never below availability target.
- Set `maxUnavailable` and `maxSurge` deliberately from availability targets and downstream capacity; surge fits cluster and downstream capacity; `maxUnavailable` preserves documented minimum ready instances.
- PodDisruptionBudget when a multi-replica service needs availability during voluntary disruption; it supplements multiple replicas, is not HA or protection against every disruption (deletion and involuntary failures bypass it).
- Readiness, not mere process start, decides whether a replacement pod counts for rollout availability.
- Wait for rollout completion; stalled rollout or insufficiently ready deployment = failure; keep rollback to the previously validated immutable image.
- Preserve the rolling-version compatibility window (rule 30) while old and new pods overlap.
- Bounded exponential backoff + jitter for reconnect/delayed startup work (no dependency, connection or retry storms on simultaneous starts).
- Real multi-replica scheduling, rollout, disruption, forced-failure verification: manual integration/deployment tests unless explicitly requested.

## Observability and verification

- Log and measure phase transitions, phase durations, readiness changes, rejected admission, in-flight work, completed drains, deadline exhaustion, forced termination; static messages + structured metadata.
- Normal shutdown, expected cancellation, safe RabbitMQ redelivery = expected lifecycle events, not Sentry errors.
- Unexpected drain failures and deadline exhaustion: report to Sentry once, with `asco_trace_id` when available and enough safe context to identify the component and unfinished work.
- Unit-test lifecycle transitions, ordering, repeated drain requests, cancellation, timeout handling, forced-stop safety deterministically, no external systems.
- Real SIGTERM, rollout, HTTP listener-drain, RabbitMQ redelivery, multi-instance lifecycle verification: manual integration tests unless explicitly requested.
