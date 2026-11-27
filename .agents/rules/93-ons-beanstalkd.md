ONS standard §6 Beanstalkd (compressed agent copy of docs/ONS_STANDARDS.md; requirement ids unchanged; read with 90-ons-core.md).

Vocabulary: Beanstalkd primer §1.6.

## §6.1 Use
- JOB-1 Beanstalkd is for work items addressed to one owning service (COM-3), e.g. video conversion, mail sending, translation. Consumer owns the tube: its payload contract and retry policy.
- JOB-2 Each tube MUST be consumed by exactly one service. Producers MUST NOT consume from tubes they do not own.

## §6.2 Shared client
- JOB-3 Producers and consumers MUST go through shared component implementing §6: envelope, explicit put parameters, outcome handling, backoff, touch, metrics. Services MUST NOT re-implement these on raw Beanstalkd client. See D-4, D-5.

## §6.3 Tube naming
- JOB-10 Tube names lowercase, multi-word segments kebab-case; named `<owning-service>` (service's command inbox) or `<owning-service>.<purpose>`. E.g. `andvari`, `andvaranaut`, `acng.mailing`, `lcr-backend.send-email`. Mixed case, snake_case, purpose-only names without service prefix MUST NOT be introduced; existing grandfathered. During rename, consumer watches both old and new name.
- JOB-11 Environments SHOULD be separated by separate Beanstalkd instance per environment, not tube name prefixes/suffixes. Existing environment prefixes and region suffixes grandfathered.

## §6.4 Payload
- JOB-20 Job body MUST be UTF-8 JSON object with this envelope (`action`,`data` existing contract; others added):
  `{"action":"convert=>video","data":{"id":4711},"id":"01926a3c-7b1e-7f3a-9c5d-2e8f4b6a1d0c","source":"lcr-backend","timestamp_ms":1759665600123,"version":1,"traceparent":"00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"}`
```toon
fields[7]{field,required,meaning}:
  action,yes,"<category>=><action>, snake_case segments; selects handler"
  data,yes,"action-specific object, documented per action"
  id,yes (new producers),"UUIDv7, unique per job; logging and deduplication"
  source,yes (new producers),producing service name (COM-10)
  timestamp_ms,yes (new producers),when job was created
  version,no,integer data schema version; absent means 1
  traceparent,should,W3C Trace Context (COM-50)
```
  Consumers MUST NOT require `id`,`source`,`timestamp_ms` until all producers of the tube send them. Other existing top-level fields (`queue`,`priority`,`pool`,`origin`) informational, MUST NOT be relied upon. Producer field is `source` because `origin` means region.
- JOB-21 Language-/framework-specific serialised payloads MUST NOT be produced on cross-service tubes (COM-22). Consumers keep accepting them until all producers migrated. Framework native job format allowed only on tube the same application both produces to and consumes from.

## §6.5 put parameters
- JOB-30 Producers MUST set priority, delay, TTR explicitly. Client defaults (commonly priority 1024, TTR 60 s) MUST NOT be relied upon.
- JOB-31 Priority classes (lower = more urgent): `0` urgent (a user is waiting); `1` normal (current de-facto default); `1024` low/bulk/backfill. Values in between MAY be used for documented ranking. A release MUST preserve job's priority (many clients reset it to 1024).
- JOB-32 TTR MUST be ~2x expected processing time. Job that may run >5 min MUST `touch` periodically at intervals < TTR/2 instead of very large TTR (large TTR delays recovery of crashed-worker jobs equally). TTRs of hours or days not acceptable.

## §6.6 Consumer behaviour
- JOB-40 Workers reserve with timeout (≤60 s RECOMMENDED) to regularly regain control (graceful shutdown, liveness reporting).
- JOB-41 Job outcomes:
```toon
outcomes[3]{outcome,action}:
  success,delete
  transient failure,"release with delay = exponential backoff, e.g. min(30 s · 2^(attempt−1), 1 h), preserving priority"
  "permanent failure, unknown action, undecodable payload, or attempts >= max_attempts (default 5)","bury, with log entry (no payload)"
```
  MUST NOT: delete job after failure; leave job with unknown action reserved until TTR expires; retry with release without delay; retry without limit.
- JOB-42 Handlers MUST be idempotent (§1.4); job can run more than once after TTR expiry or worker crash.
- JOB-43 Worker's own processing timeout MUST be shorter than TTR of its jobs (else job handed to second worker while first still working).

## §6.7 Observability and operations
- JOB-50 Alert MUST be raised when any tube has buried jobs (`current-jobs-buried > 0`). Growth of ready jobs (`current-jobs-ready`) and age of oldest job SHOULD be monitored, e.g. with Prometheus Beanstalkd exporter.
- JOB-51 Kicking buried jobs is documented, manual operation, after cause fixed.
- JOB-52 Workers emit metrics for reserved, deleted, released, buried jobs, plus processing duration per action. Logs carry `id`, `action`, tube, trace ID.
