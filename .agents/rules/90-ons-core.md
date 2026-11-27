ONS standard (compressed agent copy of docs/ONS_STANDARDS.md; requirement ids unchanged; cite them in deviations). Split: 90 core, 91 HTTP (§4), 92 RabbitMQ (§5), 93 Beanstalkd (§6), 94 service-wide (§7, Appendix A). Read 90 for any ONS-scoped task plus the transport/topic files that apply.

# §1 Introduction

§1.1 Scope: rules for service-to-service HTTP, RabbitMQ messages, Beanstalkd jobs + conventions common to all three. Specifies behaviour between services (what is sent, how to react), never internal implementation. §7 adds service-wide conventions: configuration, externally visible user ids, environments/deployment, vocabulary.

§1.2 Principles:

1. Codify existing best practice before importing new; adopt external only where parts of stack already use it or cost is low.
2. Standards over invention: adopted external = RFC or widely implemented spec, no home-grown variants.
3. Contracts explicit: every message/job/endpoint crossing a service boundary has an owner and documented contract.
4. Fail loudly, never silently: unprocessable message/job ends where a human can see it.
5. Separation of concerns: transport mechanics in shared, replaceable components, not domain logic.

§1.3 Keywords MUST, MUST NOT, REQUIRED, SHALL, SHALL NOT, SHOULD, SHOULD NOT, RECOMMENDED, MAY, OPTIONAL per RFC 2119/RFC 8174, only in all capitals. MUST/MUST NOT = absolute; SHOULD/SHOULD NOT = expected, deviation needs good documented reason; MAY = truly optional. Rule id prefixes: COM, HTTP, MQ, JOB, CFG, UID, ENV, VOC.

§1.4 Concepts:

- Synchronous = caller waits for answer (HTTP); asynchronous = hand to broker, continue; processed later (RabbitMQ, Beanstalkd). Producer/publisher sends; consumer/worker processes.
- Event = fact already happened, producer indifferent to who reacts. Command = asks one specific recipient to act. Job = command delivered async via Beanstalkd.
- At-least-once delivery: duplicates possible (consumer crash after work before confirm; network interruption); every consumer copes with duplicates.
- Idempotent = repeated execution has same effect as once. Every consumer and every retried request must be idempotent: by nature, or receiver deduplicates by remembering processed ids.
- Transient failure (dependency down, timeout, lock) -> retried. Permanent (invalid payload, unknown type, violated business rule) -> set aside for a human.
- Backoff = wait before retry; exponential doubles each attempt (e.g. 30s,60s,120s). Jitter = small random addition to each wait.
- Dead-lettering (RabbitMQ; holding queue = dead-letter queue, here "bury queue") / burying (Beanstalkd): unprocessable or retries-exhausted item moved to holding area for human inspect/fix/replay, never deleted or retried forever.
- Contract = agreed description of what crosses the boundary (endpoint, message type, job action): fields+meaning, valid values, error cases, guarantees (idempotency, retries, ordering). Both sides rely on contract, not implementation.

§1.5 RabbitMQ terms:

- AMQP message = body + properties (standard fields e.g. `message_id`,`content_type`,`timestamp`) + headers (free key/value map).
- Publishers send to exchanges, never queues; bindings route to 0..n queues; consumers read queues. Routing key e.g. `user.profile.changed`. Exchange types: `direct` exact key; `topic` wildcard pattern e.g. `user.#`; `fanout` all bound queues; `headers` match headers vs binding args, `x-match` `all`|`any`. Exchange-to-exchange bindings forward messages.
- Durable exchange/queue survives broker restart; persistent message = `delivery_mode = 2`, survives restart only in a durable queue.
- Publisher confirms: broker confirms safe takeover; without them loss is undetectable.
- ack = done, delete; nack/reject `requeue=true` = immediate redelivery; `requeue=false` = dropped or dead-lettered. Manual ack: ack after work; consumer death before ack -> redelivery.
- Prefetch = max unacked messages per consumer.
- Quorum queue = replicated, survives node failure, recommended for durable HA; classic = single node. Type fixed at declare (`x-queue-type`); unspecified -> vhost default.
- Vhost = logical namespace with own exchanges, queues, defaults.
- `x-message-ttl` expires messages (dead-lettered if DLX configured). `x-delivery-limit` (quorum only) dead-letters after N unacked deliveries.
- Policy = broker-side rule by queue-name pattern (e.g. DLX), changeable at runtime without redeploy; queue arguments fixed for queue lifetime.

§1.6 Beanstalkd terms: tube = queue; producers `put`, workers `watch` tubes. `put` -> ready or delayed (seconds); `reserve` = exclusive hold; end with `delete` (done), `release` (back, optional delay, retry), `bury` (parked until human `kick`s to ready). Priority: lower reserved first, 0 most urgent. TTR = seconds a worker may hold a reserved job; on expiry job becomes ready for another worker; `touch` restarts TTR clock.

§1.7 Applicability:

- New services, endpoints, messages, jobs MUST conform.
- Existing services SHOULD be brought into conformance when changed for other reasons and per §8.
- Legacy identifiers (exchange names, tube names, routing keys, paths) not matching naming rules are grandfathered; MUST NOT be renamed without a migration plan agreed with all consumers.
- Deviations from a MUST or SHOULD in new work MUST be documented in the service's contract documentation (COM-70), stating reason, constraint preventing conformance, condition for revisiting.

# §2 Choosing a transport

```toon
transports[3]{need,transport,why}:
  "caller needs answer now (query, validation, synchronous command)",HTTP,"request/response, status codes, timeouts"
  "announce a fact that happened; 0..n services may care; producer depends on no consumer",RabbitMQ event,"fan-out; producers and consumers do not know each other"
  "ask exactly one service for async work, esp. long-running, delayed or retry-heavy",Beanstalkd job,"native delay, TTR, touch, bury, per-job priority"
```

RPC over broker = request published with `reply_to` queue, caller waits on it.

- COM-1 Request/response MUST use HTTP. RPC over RabbitMQ (`reply_to`, direct reply-to) MUST NOT be used.
- COM-2 RabbitMQ events MUST describe something already happened. A command to another service MUST NOT be disguised as an event.
- COM-3 A Beanstalkd job MUST be addressed to exactly one owning (consuming) service. Work several services must react to is an event.
- COM-4 Result of async work SHOULD be announced as an event, e.g. `video.conversion.completed`. Producers MUST NOT poll a tube or queue for results.
- COM-5 RabbitMQ MAY distribute work inside a service, routed with service-internal headers on that service's own exchanges. Cross-service commands use HTTP or Beanstalkd.
- COM-6 Event/job resulting from a DB change SHOULD be published after the transaction commits. When losing the event is a business problem (payments, account state), a transactional outbox SHOULD be used (event row written in same DB transaction as business change; separate process publishes rows; row marked sent after broker confirm).

# §3 Common conventions (all transports)

§3.1 Identity

- COM-10 Every service has a service name: lowercase, only `[a-z0-9-]`, stable, unique (e.g. `andvari`, `hel`, `lcr-backend`). Used as: AMQP `app_id` property; `source` field of Beanstalkd jobs; product token of HTTP `User-Agent` (`<service>/<version>`); prefix of exchanges, queues, tubes the service owns.
- COM-11 Service name MUST be identical in all those places. SHOULD match the repository name.

§3.2 Encoding and naming

- COM-20 Interchange format JSON (RFC 8259), UTF-8, top-level value an object. Every party MUST be able to send and receive JSON.
- COM-21 DXN (Dextrin; text `application/vnd.dxn`, binary `application/vnd.dxnb`, see 94 Appendix A) MAY be negotiated (HTTP: `Accept` / `Content-Type`) where both sides support it. JSON MUST remain default and fallback.
- COM-22 Language-/framework-specific serialisation formats (readable by only one language/framework, e.g. native object serialisation) MUST NOT cross a service boundary. Exception: a framework's native job format on a tube that the same application both produces to and consumes from (JOB-21).
- COM-23 JSON object keys MUST be `snake_case`. Existing camelCase keys grandfathered; no new camelCase keys in existing payloads.
- COM-24 Consumers MUST be tolerant readers (read needed fields, ignore unknown). Producers MUST NOT rely on consumers rejecting unknown fields.
- COM-25 `null` and absent key mean the same ("no value") unless a contract explicitly says otherwise.

§3.3 Common data types (UUIDv7 = RFC 9562, time-ordered)

```toon
types[8]{type,representation,example}:
  "point in time (HTTP bodies, new payload fields)","RFC 3339 string, UTC, Z suffix, optional fractional seconds","2026-10-05T12:00:00.123Z"
  "point in time (message/job envelope)","integer timestamp_ms = Unix epoch milliseconds (existing envelope field, kept for compatibility)",1759665600123
  duration,integer with unit in field name,"ttl_seconds, timeout_ms"
  user reference,"object {\"pool_id\": <int>, \"id\": \"<string>\"}","{\"pool_id\": 2, \"id\": \"134609\"}"
  "user reference as single string (logs, keys, values; not paths, HTTP-13)",<pool_id>-<id>,2-134609
  message/job/request ID,"UUIDv7, lowercase canonical form",01926a3c-7b1e-7f3a-9c5d-2e8f4b6a1d0c
  money,integer minor units (e.g. cents) + ISO 4217 currency code,"{\"amount\": 1999, \"currency\": \"EUR\"}"
  language/locale,BCP 47 language tag,"de, en-GB"
```

- COM-30 User ids MUST be transported as strings (non-numeric ids e.g. `VX123` exist). `pool_id` MUST be an integer.
- COM-31 Canonical string form of a user reference is `<pool_id>-<id>`. Other forms MUST NOT be used in new contracts, incl. `<pool>@<id>` and split path segments with differing parameter names. Not used in paths: pool id and user id are separate segments (HTTP-13). Where a user reference is visible outside internal systems, the `id` part is encoded (§7.2, UID-*).
- COM-32 Unix-seconds timestamps MUST NOT be introduced in new fields. A millisecond field MUST carry real ms precision where the producer has it, not `seconds × 1000`.

§3.4 Compatibility and versioning

- COM-40 Contracts evolve additively (new optional fields, new endpoints, new event types). Breaking = removing a field, renaming a field, changing a field's type or meaning, making optional field required.
- COM-41 A breaking change MUST be introduced as a new contract next to the old (e.g. new endpoint version; new event `schema_version` or event type; new job action). Both run in parallel until every consumer migrated; then old removed.
- COM-42 Owning service is responsible for knowing its consumers; contract documentation (COM-70) lists them.

§3.5 Tracing and correlation (W3C Trace Context: `traceparent` = version-traceid-parentspanid-flags e.g. `00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`; `tracestate` optional vendor data; trace = whole path, span = one unit of work)

- COM-50 Trace context propagated with W3C Trace Context: HTTP headers `traceparent`,`tracestate`; AMQP message headers `traceparent`,`tracestate`; Beanstalkd job field `traceparent`.
- COM-51 A service receiving trace context MUST propagate it to every outbound call, message or job made while handling that request. New services MUST also record spans with OpenTelemetry. Existing services SHOULD at least pass through received trace context.
- COM-52 Proprietary correlation headers (e.g. `X-Request-Id`) MUST NOT be introduced. Trace id is the correlation id. AMQP `correlation_id` property keeps its own meaning (MQ-31).

§3.6 Logging and data protection

- COM-60 Full message, job or request bodies MUST NOT be logged at `info` or above (personal data). Logs carry identifiers: message/job id, type/action, routing key, queue/tube, user reference, trace id.
- COM-61 Credentials MUST NOT be committed to repositories, incl. example env files, deployment value files, comments. Credentials come from secret store or environment.
- COM-62 RabbitMQ messages and Beanstalkd jobs SHOULD stay below 64 KiB (Beanstalkd default max job size 65,535 bytes). Large data (files, media, bulk lists) MUST be passed by reference (S3 key or id), never inline.

§3.7 Contract documentation

- COM-70 Every service MUST document its contracts in its repository in a single predictable place (e.g. `docs/contracts.md`), covering: every HTTP endpoint offered to other services; every event type published; every event type consumed, with declared binding; every tube consumed, with its actions; every tube produced to. Per item: payload schema; owner; known consumers or producers; retry and dead-letter behaviour; idempotency; documented deviations (§1.7).
- COM-71 HTTP APIs consumed by other services SHOULD additionally be described with OpenAPI 3.1. Event contracts MAY additionally be described with AsyncAPI 3. See D-7.

# §8 Adoption and migration (ordered by risk reduction per effort; phases may overlap)

Phase 0: defects causing message loss, job loss or wrong status codes are fixed independently of the standard, tracked separately.

Phase 1 (cheap conformance, days):

```toon
phase1[10]{item,rules}:
  persistent delivery and content_type on every publish,MQ-31
  explicit timeouts on every HTTP call,HTTP-60
  "User-Agent: <service>/<version> on every HTTP call",HTTP-50
  no error responses with 2xx status codes,HTTP-21
  "explicit queue type, quorum for ha queues",MQ-15
  alerting on buried jobs and bury queues,"JOB-50, MQ-51"
  "explicit priority, delay and TTR on every put",JOB-30–32
  no full bodies in logs,COM-60
  remove committed credentials and rotate them,COM-61
  find plain user IDs in externally visible places and encode them,"UID-1, UID-2"
```

Phase 2 (shared components): per stack one shared component per transport implementing that transport's section, making conformance the default (D-5). Priorities: 1. RabbitMQ: delayed retry + bury queue; one consistent `max_retries` default; publisher confirms; trace propagation. 2. HTTP: server RFC 9457 error bodies; client `User-Agent`, deadlines, retry policy; both sides RateLimit header fields (HTTP-102 to HTTP-108) for services limiting callers. 3. Beanstalkd: one shared consumer/producer per stack instead of per-service copies. Services move to shared components when changed anyway.

Phase 3 (contracts), in order: 1. contract docs per service (COM-70), most-consumed services first; 2. fix type drift and envelope deviations (MQ-21/23/30), parallel publishing where consumers exist; 3. OpenAPI for HTTP APIs consumed by other services (COM-71); 4. service-to-service auth (HTTP-71) once D-3 decided; 5. Cooper configuration, new services first (CFG-1, CFG-2); 6. build-once pipelines, staging image promoted unchanged to production (ENV-6 to ENV-8); 7. glossary and registers (VOC-1, VOC-6, VOC-7), seeded from existing code inventory of terms/event types/job actions, each entry confirmed or corrected by owning team.

Enforcement: reviews reference rule ids; MR template gets checklist, one line per MUST; shared components enforce what they can (e.g. reject message whose `type` mismatches its routing key); grandfathered exceptions listed in contract documentation.

# §9 Open questions (each: question -> Proposal)

- D-1 Error format: RFC 9457 Problem Details with `code` extension (§4.5) vs existing `{code, message, details}`. Proposal: RFC 9457 (already emitted in parts, one change per error handler, tooling support: OpenAPI, gateways, HTTP clients).
- D-2 Time: messaging keeps `timestamp_ms`, HTTP uses RFC 3339; switch messaging? Proposal: no; new payload fields use RFC 3339.
- D-3 Service-to-service auth options: 1 network isolation only (ingress + network policies); 2 = 1 + bearer token per calling service; 3 mTLS via service mesh. Proposal: option 1 now for all services; option 2 for new endpoints that change state or expose personal data; option 3 deferred (infrastructure project).
- D-4 Beanstalkd future vs RabbitMQ quorum queues (no native per-job delay, touch, bury). Proposal: keep Beanstalkd for jobs; revisit if operating it becomes a burden.
- D-5 Shared components per language: which component per transport per stack (PHP, Node, Elixir), owner, legacy scope? Proposal: one owned shared component per stack and transport, newest framework first; legacy code bases fixed in place (Phase 1), not migrated.
- D-6 Legacy `*.events` exchanges: freeze + consumer inbox bindings vs migrate producers to `<svc>.outbox`? Proposal: freeze and bridge now; migrate a producer when its publishing logic is reworked, publishing to both exchanges during transition.
- D-7 Make OpenAPI/AsyncAPI MUST (now Markdown minimum, OpenAPI SHOULD, AsyncAPI MAY)? Proposal: not yet (stale specs before docs exist); reconsider after Phase 3.
- D-8 Schema version as `schema_version` header, type suffix (`user.profile.changed.v2`) or body field? Proposal: header (no envelope/routing-key change; headers exchanges can match it).
- D-9 Retry/dead-letter defaults open: fixed 30 s delay vs tiered backoff; `max_retries` 5; dead-letter via broker policy vs queue arguments; production RabbitMQ version (determines quorum features; 4.x applies default delivery limit). Proposal: as in MQ-43/44; operations confirm broker version.
- D-10 Existing services: fix-when-touched enough, or schedule Phase 1? Proposal: schedule Phase 0 and 1 explicitly (data loss); Phases 2–3 opportunistic, shared-component work planned.
- D-11 Rename routing headers `sender_*`/`recipient_*` -> `user_*`/`partner_*` (MQ-32)? Migration: producers send both sets for a while, consumer bindings on old names change. Alternative: keep old names, redefine `sender_*` = body `user`, `recipient_*` = body `partner` (names contradict meaning e.g. `message.received`). Proposal: rename; both sets coexist, migrate consumer by consumer.
- D-12 Cooper as recommended config language (§7.1)? Benefit: one format/layout/validation across stacks; in use in Elixir. Libraries for Elixir, Node, PHP (integrations Fastify, NestJS, Laravel, Symfony); Node/PHP are 0.x; frameworks without integration (legacy PHP) use plain loader. Migration of existing has no direct business value. Proposal: SHOULD not MUST; new services start with it; existing move when config reworked.
- D-13 Selector names (values fixed by ENV-1): `BUILD_ENV`/`RUN_ENV` vs `ONS_BUILD_ENV`/`ONS_RUN_ENV`. Proposal: `BUILD_ENV` and `RUN_ENV`.
- D-14 `RateLimit`/`RateLimit-Policy` fields (§4.11) are an IETF Internet-Draft, syntax may change; adopt now or wait? Proposal: adopt now per current draft; emit/parse lives in shared components (HTTP-108) so syntax change = one place per stack; same approach as `Idempotency-Key` (also a draft).
- D-15 Where glossary and event type register (§7.4) live, owners, resolving overloaded terms (`user`) and clashing types (`user.login`/`user.logout`)? Proposal: both in one repository next to this standard, Markdown; changes by MR reviewed by one representative per team; first version seeded from terms/types known ambiguous; each settled in a short session with using teams before services change.
