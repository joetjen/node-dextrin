# Observability and Security

## Trace Context and Log Correlation

### asco_trace_id

```toon
trace_correlation[2]{boundary,key,value}:
  Logger,":asco_trace_id","32-char trace ID of the active W3C Trace Context"
  Sentry,asco_trace_id,"32-char trace ID of the active W3C Trace Context"
```

- Never substitute `processing_id`, `request_id` or an invented key; no proprietary correlation headers (ONS COM-52): trace ID = correlation ID.
- RabbitMQ log entries also carry `message_id`, `type`, `routing_key`, `queue`; plus `correlation_id` when the message has the AMQP `correlation_id` property (MQ-52) -- AMQP meaning kept, next to `asco_trace_id`, never replacing it. Never log the message body (COM-60).
- Keep the same trace ID across every service, library, app, process and Kubernetes instance of one end-to-end operation.
- `trace_id`/`span_id` may coexist; never replace or overwrite `asco_trace_id`.
- `:asco_trace_id` on every log entry of a traceable request, event, job or processing chain; `asco_trace_id` in every related Sentry report.
- No log line without a trace ID, including lines outside any span. None active: assign one automatically at the earliest step the output belongs to (else the process's first log line); the process reuses it for later lines unless a more specific one legitimately replaces it.

### Standard propagation

- W3C Trace Context `traceparent` + optional `tracestate` (<https://www.w3.org/TR/trace-context/>); no custom ASCO header. Extract/inject via established OpenTelemetry propagators (<https://opentelemetry.io/docs/specs/otel/context/api-propagators/>).
- HTTP clients/servers: lowercase `traceparent`/`tracestate` headers. RabbitMQ producers/consumers: same fields via message-header carrier, OpenTelemetry TextMap propagation.
- Other transports: established standard mechanism where one exists; custom field only when the protocol cannot carry W3C Trace Context -- document the exception and exact mapping.
- Incoming propagation data is untrusted: standard validation and size limits before use or logging.
- Preserve a valid incoming trace ID; none valid -> create a new W3C-compliant context as early as possible.
- Keep propagating when span export or sampling is disabled (log/Sentry correlation).

### In-process propagation

- Establish context at every independent entry point (HTTP request, RabbitMQ delivery, scheduled job, background job); preserve it through library/app calls.
- Explicitly propagate trace context and `:asco_trace_id` Logger metadata into Tasks, spawned processes, workers, callbacks, deferred work; process-local Logger metadata/telemetry context never transfers automatically.
- Child operations may create new span IDs; trace ID stays.
- Test propagation across relevant sync, async, HTTP, RabbitMQ and error-reporting paths.

## Service Identity and Telemetry Naming

Every signal (logs, traces, errors, metrics) is named from these five values. Full workspace: `docs/ASCO_TELEMETRY_NAMING.md` explains each label/field.

```toon
identity_terms[5]{term,value,example}:
  service,"repository or umbrella",hreinn
  component,"one deployable app, without service prefix",deleter
  release,"OTP release, <service>_<component>",hreinn_deleter
  env,"RUN_ENV normalized through ASCO.Core.Deployment; legacy ASCO_ENV=stg emitted as staging",staging
  version,"repository VERSION file",1.0.10
```

```toon
identity_mapping[11]{surface,field,value}:
  Kubernetes,app.kubernetes.io/name,"service (Loki app; Loki derives service_name from it)"
  Kubernetes,"CronJob, consumer, or webserver key","component (chart builds app.kubernetes.io/component from it)"
  Kubernetes,app.kubernetes.io/version,"version, set by CI at deploy; staging appends -<short commit SHA>"
  "Log line",application,"OTP application (Logger metadata)"
  "Log line","asco_trace_id, otel_trace_id, otel_span_id","active trace (asco_trace_id on every line)"
  OpenTelemetry,service.name,service
  OpenTelemetry,service.version,version
  OpenTelemetry,"service.namespace, asco.component","asco, component"
  OpenTelemetry,deployment.environment.name,env
  Sentry,"release, environment_name","<service>@<version>, env"
  Prometheus,"Pushgateway job, grouping label env","release, env"
```

- `app.kubernetes.io/name` = service in every deployable app; never component, release or env (Loki copies it to `service_name`, which Grafana uses to group logs and link traces).
- Emit `env` into labels/resource attributes (`deployment.environment.name`, Sentry `environment_name`, Prometheus `env`) only via `asco_opentelemetry`, `asco_sentry`, `asco_prometheus`; they normalize through `ASCO.Core.Deployment` and emit `staging` for all services even while one sets `ASCO_ENV=stg`. Never emit `stg`; dashboards, alerts and saved Sentry filters selecting `stg` change at the same time.
- Component only via workload key -> `app.kubernetes.io/component`. Renaming a key renames the Kubernetes object; remove the old object in the same change.
- Never write version into values files; CI derives it from `VERSION` (Kubernetes label values cannot contain `+`).
- Run/request/object identifiers (`asco_trace_id`, ids, counts, paths) stay inside the log line; never Loki stream labels or metric tags.
- Domain metadata as flat `snake_case` keys; no nested structs flattening to dotted keys, no same value under two keys, no `node` when always `nonode@nohost`.
- One run/request = one trace; work handed to another process continues the submitting trace.

## Observability and Telemetry

### Ownership and signal roles

- `asco_telemetry`: passive canonical event declaration/emission, handlers, OpenTelemetry API spans, fixed W3C propagation, trace-ID log correlation.
- `asco_opentelemetry`: once at the deployable composition boundary; validated SDK config, sampling, resource identity, batching, OTLP trace export, runtime lifecycle.
- Capability and service-client libraries instrument through `ASCO.Telemetry`; never start an SDK, processor or exporter or require consumers to supervise one.
- Only `asco_telemetry` may depend directly on `opentelemetry_api`; only `asco_opentelemetry` on OpenTelemetry SDK/exporter packages (source-owner exceptions).
- `asco_opentelemetry`'s Application and minimal supervision tree are required lifecycle owners; other libraries still omit OTP lifecycle unless their capability needs it.
- `asco_opentelemetry` owns the "every log line carries a trace ID" guarantee once included; never reimplement it in `asco_telemetry` or app code. A composition including it gives every process depending on it a real dependency edge on `asco_opentelemetry` itself (not only `asco_telemetry`), so OTP start order activates the SDK before that process logs.
- Infrastructure libraries instrument behavior they own; services only service-specific workflows and domain outcomes.

```toon
signal_roles[4]{signal,role}:
  log,"discrete diagnosable event"
  metric,"aggregate behavior"
  trace,"one processing path"
  Sentry,"actionable failure"
```

- One reporting owner per error; never log/emit/report the same failure at every layer.
- Observability failures never alter the business result, block critical processing, recurse into failure reporting, or exhaust capacity.

### Telemetry contracts

- Project Telemetry module + `asco_telemetry` dep only when the project emits reusable events, metrics or traces; no empty integrations.
- Define reusable events via the `ASCO.Telemetry` DSL, not the underlying package.
- New discoverable modules implement `ASCO.Telemetry.Provider` via the DSL; naming-based discovery and `ASCO.Telemetry.Integration` are removed legacy contracts.
- Event structure where lifecycle events apply:

```toon
telemetry_event:
  base[4]: asco,owner,subject,operation
  lifecycle[3]: start,stop,exception
```

- Document every stable event name, measurement, metadata field, unit, allowed value, compatibility status. Stable public events are public APIs (compatibility, deprecation, SemVer).
- Non-contractual diagnostic events under an explicit `:internal` namespace; external consumers never depend on them.
- Monotonic time for durations; wall-clock only for timestamps.
- Handlers: fast, bounded, non-blocking, failure-isolated; temporary ones explicitly detached.

### Metrics and cardinality

```toon
metric_kinds[3]{kind,use}:
  counter,"cumulative occurrences"
  distribution,"latency or size"
  last_value,"meaningful current state only"
```

- Explicit unit on every measurement; buckets from operational range, objective and useful diagnostic boundaries.
- Instrument where applicable: traffic, failures, latency, saturation, admission rejection, queue depth, retries, deadline exhaustion, dependency availability, lifecycle state.
- Domain/business metrics only when they support a concrete operational, product or business decision.
- Every tag has a documented finite value set. Use route templates, status classes, named dependencies, normalized error categories -- not raw URLs, identifiers, messages, statements, routing values, arbitrary reasons.
- Never as tags: `asco_trace_id`, span IDs, message IDs, user IDs, tenant IDs, raw URLs, query params, payload values, stack traces, DB statements, error text.
- RabbitMQ metric `type` tag (ONS MQ-50) only when bounded by the service's documented event types (event type register, VOC-6, service contract); every other type reported as `other`.
- Reject designs whose combined tag-dimension cardinality is unbounded or operationally unsafe.
- Never sample required counters; sampling only via a centralized documented policy for traces or high-volume diagnostic logs.

### Logging and sensitive data

- Follow the workspace static-message + structured-metadata logging policy.

```toon
log_severity[5]{level,use}:
  debug,"detailed diagnostics"
  info,"bounded normal lifecycle event"
  notice,"significant state transition"
  warning,"recoverable abnormal condition"
  "error or higher","failed operation according to severity"
```

- No per-item info logs on high-volume paths; prefer metrics and bounded summaries unless individual records are operationally necessary.
- Never log, measure, trace or report: secrets, credentials, authorization headers, cookies, tokens, raw payloads, unnecessary personal data, full query strings, complete DB statements.
- Allowed in our own systems (Grafana, Loki, trace backend are operated by us) in logs, traces, metrics, error reports: opaque internal ids (`user_id`, `creator_id`, `message_id`), names/nicknames, transaction/currency amounts (coins, prices, balances).
- Third-party logging/tracing/error-reporting/analytics systems are externally visible (ONS UID-1). Sentry is one: every user id sent to it (events, breadcrumbs, tags, extra) is encoded with `ASCO.Core.UserID.encode_user_id/1` at the exporting boundary, or omitted (UID-2).
- "Unnecessary personal data" (forbidden): postal addresses, phone numbers, email addresses, postal/zip codes, payment-instrument/account identifiers (bank account, IBAN, card number). E.g. "500 coins" OK; the paying account number not.
- `ASCO.Error.Redaction`'s sensitive-key list enforces this boundary for error/Sentry details.
- Safe identifier only when it materially aids diagnosis and its data contract permits.
- Redact at the source-owning boundary before Logger, telemetry, tracing, exporter or Sentry.
- Service `ARCHITECTURE.md` records whether each observability backend it exports to is internal or third-party.

### Tracing and concurrent work

- Use `ASCO.Telemetry.with_trace/3`, `with_span/3`, `capture_context/0`, `with_context/2`, `extract_context/1`, `inject_context/1,2` per their documented contracts.
- Instrumentation works without `asco_opentelemetry`; adding/removing the runtime never changes the wrapped result or exception behavior.
- Include and configure `asco_opentelemetry` in a deployable composition when sampling/export is required; not in every instrumented library.
- Only the fixed W3C propagator; no baggage or globally configurable propagators without an approved concrete requirement.
- Spans around meaningful stages and remote calls, not every small function; stable low-cardinality span names, dynamic context in safe attributes.
- Preserve context across Tasks, consumers, retries, callbacks, deferred work, every process boundary. Each retry: new child span, same `asco_trace_id`.
- Record failure on the owning span without changing, hiding or replacing the app error contract.

### Operational HTTP servers

```toon
http_endpoint_owners[4]{library,owns}:
  asco_http_server,"application-facing HTTP behavior"
  asco_health_check,"startup, readiness, and liveness HTTP server"
  asco_prometheus,"Prometheus exposition and metrics endpoint"
  asco_telemetry,none
```

- Operational endpoint owners never depend on `asco_http_server`; define only their focused Plug routes/middleware; use `asco_http_listener` for listener lifecycle and limits.
- Each owner configures and supervises its route Plug and the `asco_http_listener` child spec with explicit bounded shutdown.
- The dependency application's own supervision tree starts the listener; consuming services never recreate, partially manage, manually supervise or bypass it.
- Documented dedicated internal ports; bind fixed IPv4/IPv6 wildcard interfaces; restrict exposure via Kubernetes Services, NetworkPolicies, ingress rules or equivalent, not configurable bind addresses. Never expose health, metrics or generated-dashboard endpoints through public ingress.
- Routes/middleware minimal, independent of app routing, rendering, auth, business middleware.
- Port, timeouts, adapter, limits and other listener settings via the owning library's Config module; pass normalized explicit options to `asco_http_listener`.
- Health and metrics listeners resource-bounded and responsive under app overload; health listener stays up while readiness is false and bounded draining runs.
- Fail startup clearly on invalid config or unbindable port.
- Same listener code in staging and production; vary only documented external config when genuinely required.

### Export, dashboards, alerts, runbooks

- One metrics-export path per deployable service; umbrella sub-apps contribute discoverable metrics, no competing exporters.
- Bound exporter resources so scraping/dashboard generation cannot starve health checks or business work.
- Keep dashboards, alerts, metric descriptions, runbooks synchronized with stable telemetry contracts.
- Every alert actionable, tied to user-visible/operational risk, documented with ownership and remediation.
- Monitoring-vendor details at exporter, deployment or ops-doc boundary, not domain logic.
- Same instrumentation code staging/production; exporter, dashboard, retention, sampling, alert config may differ.

### Observability verification

- Unit-test event names, measurements, metadata, units, exception behavior, trace propagation, allowed tag sets.
- Test handlers: unique IDs, always detached via guaranteed cleanup.
- Test that sensitive/unbounded values cannot become metric labels or unsafe metadata.
- Test handler failures and exporter unavailability without changing the operation's result.
- Real exporters, Prometheus scraping, Grafana dashboards, alert delivery, cross-service trace export: manual integration tests only unless explicitly requested.

## Application Security and Data Protection

### Trust boundaries and validation

- Untrusted at the first application boundary: HTTP input, RabbitMQ events, external responses, DB values, KeyDB values, files, object-store content, configuration.
- Validate type, structure, encoding, allowed values, semantic constraints, size, count, nesting depth before domain processing; reject via a designated `ASCO.Error`-based error contract.
- Size limits before parsing, decoding, decompressing, buffering or proportional allocation.
- No atoms from untrusted strings; never deserialize external Erlang terms or other executable representations.
- Validate external responses as strictly as requests.
- Authenticated transport/broker never proves a payload valid or authorized.

### Authentication and authorization

- Authenticate before protected work; authorize every action against principal, target resource, required permission.
- Deny by default when identity, authorization state or policy evaluation is missing/invalid.
- Never trust caller-provided tenant, account, role, ownership or permission fields without server-side verification.
- Auth and credential handling at an explicit service boundary with a documented contract.
- Constant-time comparison for secrets and auth tokens where applicable.
- Distinguish authn vs authz failure internally; avoid unnecessary resource/identity disclosure externally.

### HTTP transport

```toon
http_transport[2]{direction,default,exception}:
  inbound,"plain HTTP on internal Kubernetes listeners","explicit deployment requirement"
  outbound,HTTPS,"explicit documented endpoint-specific exception"
```

- Inbound row covers app-facing servers, `asco_health_check`, `asco_prometheus`.
- `asco_http_listener` binds the IPv6 wildcard with IPv4-mapped dual-stack (one shared listener capacity for both); fail startup when the platform cannot provide that socket.
- HTTPS termination/offloading belongs to external ingress/load balancer; no internal HTTPS listener unless a concrete deployment requires it.
- Bind only intended interfaces; no direct exposure to untrusted networks.
- Trust forwarded scheme/host/port/client-address headers only via the documented trusted proxy path.
- Verify TLS certificates and hostnames; never a production `verify_none` fallback.
- Redirects never bypass destination restrictions or downgrade HTTPS to HTTP.
- HTTP test doubles and dev endpoints only via explicit test/dev config.

### Infrastructure transport and least privilege

- RabbitMQ, KeyDB/Redis, MariaDB: non-TLS by default inside the trusted Kubernetes boundary; their libraries never force TLS or imply encryption is active.
- Require authentication, service-specific credentials, least privilege, internal-only exposure, Kubernetes network isolation.
- Crossing the trusted boundary requires an explicit security assessment and transport decision.
- Separate credentials where permissions or revocation boundaries differ; never default, shared admin or guest credentials in staging/production.
- Document required RabbitMQ permissions, MariaDB grants, KeyDB access, S3 permissions, external API scopes -- never secret values.

### Injection and destination safety

- Ecto bindings / parameterized queries; never concatenate untrusted values into SQL.
- Redis, RabbitMQ and other protocol commands stay structured, never built as text from input.
- Never interpolate untrusted values into shell commands, executable names or command options.
- Outgoing HTTP destinations restricted by configured service contract; user-controlled URLs need explicit validation and allowlisting; reapply after every redirect and DNS resolution decision.
- Prevent CRLF/header injection, open redirects, path traversal, unsafe file names.
- Resolve paths beneath an explicitly owned root; verify the normalized result stays inside.
- S3 access within the service's documented namespace and authorization contract.

### Web and parser security

- `asco_http_server` security-header facilities for app-facing responses.
- CORS: explicit origins, methods, headers; no wildcard for credential-bearing requests.
- CSRF protection for cookie-authenticated state-changing browser requests.
- Enforce supported content types; safe `4xx` for malformed input.
- Bound request bodies, headers, URI length, multipart parts, decoded collections, decompressed content, outgoing response bodies.
- Never expose stack traces, internal module names, dependency details, SQL, credentials or unsafe error details to clients.

### Sensitive data and secrets

- Classify sensitive fields at the source-owning boundary; document permitted storage, transmission, logging, retention, deletion.
- Collect/store/return/retain only what the documented behavior requires.
- Staging/production credentials, secrets, deployment-specific URLs only in the GitLab CI Variable + runtime-injection flow of the hard credential policy.
- Redact before errors, logs, telemetry, traces, Sentry, caches, generated docs.
- No secrets in URLs.
- Rotation and revocation without code changes.
- No production-sensitive data in unit tests or committed fixtures.

### Cryptography

- `ASCO.Erl.Crypto` for crypto operations and secure random values.
- Established authenticated algorithms, secure randomness, appropriate key sizes; never invent encryption, signing, hashing, password-storage or token formats.
- No general-purpose fast hashes for passwords.
- Keys outside source code and artifacts.

### Security failures and auditing

- Stable minimal client-facing error codes/messages; full safe diagnostics internally.
- Unexpected security-processing failures via `asco_error`; expected authn/authz denials follow an explicit reporting policy.
- Record security events (auth failure, denied authorization, credential changes, admin actions) with bounded non-sensitive metadata; audit events never leak credentials, tokens, payloads, unnecessary personal data.
- Rate-limit or summarize repeated hostile failures so they cannot exhaust logging or Sentry capacity.

### Security verification

- Unit-test validation boundaries, authorization decisions, redaction, safe errors, destination restrictions, redirect handling, parser limits, malicious inputs.
- StreamData for parser, decoder, validation invariants where broad input variation helps.
- Real scanners, penetration tests, network-policy validation, TLS verification, infrastructure permission tests: outside automatic unit tests unless explicitly requested.
