ONS standard §5 RabbitMQ (compressed agent copy of docs/ONS_STANDARDS.md; requirement ids unchanged; read with 90-ons-core.md).

Vocabulary: RabbitMQ primer §1.5. Topology = exchanges+queues+bindings. Inbox/outbox: service publishes only to own outbox, receives only via own inbox; consumer-declared bindings decide what it receives; producers never know consumers.

## §5.1 Shared client
- MQ-1 Publishing and consuming MUST go through shared component implementing §5: topology declaration, envelope, properties and headers, confirms, retry and dead-lettering, metrics, trace propagation. Services MUST NOT re-implement these on raw AMQP client. See D-5.

## §5.2 Topology
- MQ-10 Each service owns two exchanges: `<service>.outbox` (type headers, durable; the only exchange it publishes its events to); `<service>.inbox` (type headers, durable, internal = cannot be published to directly; service receives everything through it; its queues bound to it).
- MQ-11 Consumer owns the subscription: subscribes by binding its own inbox to producer's outbox via exchange-to-exchange binding matching on `type` header. A service MUST NOT: publish into another service's exchange; declare bindings on another service's inbox; bind its queues directly to another service's exchange.
- MQ-12 Each service declares full topology (exchanges, queues, bindings) at start-up, idempotently, re-asserts after reconnect. MUST NOT rely on hand-created broker objects.
- MQ-13 Legacy topic exchanges frozen: `ac.events`, `acng.events`, `freya.events`, `uhura.events`, `lcjs.events`, `skadi.events`, `nidhoeggr.events`, `toycontrol.events`. No new topic `*.events` exchanges created. Existing producers keep publishing there until migrated. Consumers subscribe by binding their inbox to legacy exchange with routing-key pattern. See D-6.
- MQ-14 Queue names `<priority>_<availability>_<service>[_<suffix>…]`: priority ∈ {`top`,`none`}; availability ∈ {`ha`=highly available,`nopo`}; suffixes snake_case; in development environments hostname appended. E.g. `top_ha_thunderbird`, `top_ha_apint_freya_worker`. Existing non-conforming names grandfathered.
- MQ-15 `ha` queues MUST be quorum queues; queue type MUST be declared explicitly (`x-queue-type`), not vhost default (environments silently differ). Classic queues acceptable only for `nopo` queues and transient per-instance queues (e.g. auto-delete per replica).
- MQ-16 Queue length limits: Development 250 messages; Staging 2,500 messages; Production unlimited. Obsolete queue args MUST NOT be declared: `x-ha-policy`, and "lazy" mode on RabbitMQ ≥3.12 (both ignored by current RabbitMQ).

## §5.3 Routing keys and type
- MQ-20 Every message has exactly one type; same value as routing key, AMQP `type` property, `type` header, body `type` field.
- MQ-21 Types lowercase, dot-separated: `<domain>.<entity>[.<sub-entity>].<verb>`; multi-word segments kebab-case; verb past tense. E.g. `user.profile.changed`, `user.friend.request.accepted`, `user.account.bank-details.declined`, `gallery.picture.added`. MUST NOT be introduced: camelCase (`user.preferencesChanged`); snake_case (`passkey_created`); single-segment (`creator`); imperative/present-tense verbs (`weblog.entry.add` must be `weblog.entry.added`; `user.login` must be `user.logged-in`).
- MQ-22 Types MUST NOT carry variable data (IDs, pools). Routing by user/partner uses routing headers (MQ-32). `message.received.<pool>` grandfathered.
- MQ-23 Type is exact documented contract; producers and consumers use identical value from contract documentation (COM-70). Drift (e.g. `…update` vs `…updated`) is a defect.
- MQ-24 Event type has exactly one meaning company-wide, whichever service publishes it: every type registered in event type register before first publish (VOC-6); several services MAY publish same type only if same fact, same trigger, same payload schema; different facts get different types.
- MQ-25 Existing types used with different meanings by different producers are clashing types; disambiguated when renamed to MQ-21 rules anyway. E.g. `user.login`/`user.logout` published by several systems, `user.logout` partly used to make clients end sessions (e.g. after ban): fact "user logged out" becomes `user.logged-out`; instruction to end sessions is a command, not an event (COM-2); if broadcast needed, event is the underlying fact (e.g. `user.account.blocked`) and each consumer decides to end sessions.

## §5.4 Event envelope
- MQ-30 Events MUST use event envelope:
  `{"type":"user.friend.request.accepted","timestamp_ms":1759665600123,"user":{"pool_id":2,"id":"134609"},"partner":{"pool_id":2,"id":"88812"},"payload":{"request_id":"01926a3c-7b1e-7f3a-9c5d-2e8f4b6a1d0c"}}`
```toon
envelope[5]{field,required,meaning}:
  type,yes,equals routing key (MQ-20)
  timestamp_ms,yes,"when event happened, Unix epoch milliseconds"
  user,yes,"subject: user the event is about, to whom the type's verb applies"
  partner,no,"counterpart: other user involved, if any"
  payload,no,"event-specific data, object; schema documented per type"
```
  `user`/`partner` carry no direction; role follows from type, read as "<user> <verb>":
```toon
roles[4]{type,user,partner}:
  user.friend.request.accepted,user who accepted the request,user who had sent the request
  message.received,user who received the message,user who sent the message
  message.sent,user who sent the message,user it was sent to
  user.profile.changed,user whose profile changed,-
```
  Contract documentation of each type (COM-70) states explicitly what user and partner are. Producers MUST NOT: duplicate payload fields at top level; place event data at top level instead of in `payload`; nest `payload.payload`; use other names for envelope roles (`target`,`sender`,`recipient`).
- MQ-31 Message metadata in AMQP properties, not body (properties are not headers; a header named `persistent`,`timestamp`,`app_id` has no broker effect):
```toon
properties[8]{property,required,value}:
  content_type,yes,application/json (or negotiated DXN type)
  delivery_mode,yes,2 (persistent)
  message_id,yes,"UUIDv7, unique per message; used for deduplication"
  type,yes,the message type
  timestamp,yes,"publish time, Unix seconds (AMQP)"
  app_id,yes,publishing service name (COM-10)
  correlation_id,should,from triggering message or request; otherwise the trace ID
  content_encoding,no,only if content encoding applied (e.g. gzip)
```
  CloudEvents mapping (required attrs, no migration needed; future CloudEvents AMQP binding possible): id=message_id, source=app_id, type=type, time=timestamp, datacontenttype=content_type.
- MQ-32 Standard message headers:
```toon
headers[6]{header,required,value}:
  type,yes,"same as routing key, used by headers exchanges for matching"
  "user_pool, user_id",yes,from body user
  "partner_pool, partner_id",if partner present,from body partner
  "traceparent, tracestate",should,W3C Trace Context (COM-50)
  schema_version,if > 1,integer payload schema version for this type; absent means 1 (MQ-33)
  x-retry-count,on retries,number of retries so far (MQ-43)
```
  Deprecated: `sender_pool`/`sender_id`, `recipient_pool`/`recipient_id` (imply wrong direction, filled inconsistently), `pool`, `sender_pool_id`, `status`. Producers SHOULD send them alongside standard names, with current meaning, until all consumers switched. See D-11.
- MQ-33 Breaking payload change published as new `schema_version` or new type; old version published in parallel during migration. Consumers bind with `x-match` on `type`, plus `schema_version` where relevant. See D-8.
- MQ-34 Uhura dialog envelope (`message.received.<pool>`; fields `type`,`message`,`recipient`; timestamps in seconds) is documented legacy exception; MUST NOT be used for new types.

## §5.5 Publishing and consuming
- MQ-40 Publishers MUST use publisher confirms; missing or negative confirm MUST be treated as failed publish. Without confirms only for events whose loss is explicitly harmless (e.g. presence keep-alives), and MUST be documented in contract.
- MQ-41 Consumers MUST use manual acks and explicit finite prefetch (10–50 RECOMMENDED). Every delivery MUST eventually be acked or rejected, incl. when handler fails unexpectedly (else message blocked, capacity shrinks).
- MQ-42 Consumers MUST be idempotent (§1.4). Handler with non-naturally-idempotent side effect MUST deduplicate on `message_id` (e.g. store processed IDs in KeyDB with expiry ≥ retry window, skip seen).
- MQ-43 Handler classifies each failure:
```toon
outcomes[3]{outcome,action}:
  success,ack
  "transient (dependency down, timeout, lock)","delayed retry: republish (confirmed) to service's retry queue with x-retry-count + 1, then ack original; bounded by max_retries (default 5)"
  "permanent (invalid payload, unknown type, business rule violated) or retries exhausted","dead-letter: reject without requeue so message lands in service's bury queue; log failure without payload (COM-60)"
```
  MUST NOT: nack/reject with requeue=true (hot loop); retry immediately without delay; discard message without it reaching bury queue, unless deliberately ignored as irrelevant.
- MQ-44 Reference retry/dead-letter topology per service (names per MQ-14): retry = message parked in retry queue, TTL expires after retry delay, RabbitMQ dead-letters it back into work queue; permanent = rejected message goes to bury exchange -> buried queue.
  - `top_ha_<svc>`: `x-dead-letter-exchange=<svc>.bury`; transient failure -> republish via default exchange to `none_ha_<svc>_retry`.
  - `none_ha_<svc>_retry`: `x-message-ttl=<delay>`, `x-dead-letter-exchange=""` (default), `x-dead-letter-routing-key=top_ha_<svc>`; TTL expiry -> back into `top_ha_<svc>`.
  - `<svc>.bury` (fanout, durable) -> `none_ha_<svc>_buried` (inspected/replayed by humans).
  - Fixed retry delay 30 s RECOMMENDED. Several retry queues with increasing TTLs (`_retry_30s`, `_retry_5m`) MAY be used for exponential backoff.
  - Dead-letter exchange and quorum-queue delivery limit (safety net against crash loops) SHOULD be applied via broker policy (changeable without redeploy). See D-9.
- MQ-45 Bury queues MUST be monitored (MQ-51). Replaying buried messages is documented, manual operation.

## §5.6 Observability
- MQ-50 Publishers and consumers MUST emit metrics per type: published, consumed, retried, buried.
- MQ-51 Alert MUST be raised when: a `*_buried` queue non-empty; a queue's depth keeps growing; a `top_` queue has zero consumers.
- MQ-52 Logs carry `message_id`, `type`, routing key, queue, `correlation_id`, trace ID; never the body (COM-60).
