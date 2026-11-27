ONS standard §4 HTTP (compressed agent copy of docs/ONS_STANDARDS.md; requirement ids unchanged; read with 90-ons-core.md).

Terms: safe method = only reads, never changes server state (GET,HEAD,OPTIONS). Idempotent = repeat has same effect as once (all safe + PUT,DELETE). POST,PATCH neither (repeat may create 2nd resource); decides auto-retry (HTTP-61).

## §4.1 Shared client
- HTTP-1 Outbound calls MUST go through shared client component implementing §4 defaults: deadlines, retry policy, User-Agent, trace propagation, error mapping; not configured anew per call site. Component per language decided per stack (D-5).
- HTTP-2 Consumer SHOULD encapsulate each called service in one dedicated client (one module/class per called service), owning its base URL, paths, request/response mapping, error mapping. Domain logic MUST NOT build URLs for other services.

## §4.2 URLs and routing
- HTTP-10 Path segments MUST be lowercase; multi-word MUST be kebab-case (`/has-subscription`, `/product-mapping`); camelCase and snake_case segments MUST NOT be introduced.
- HTTP-11 Paths SHOULD name resources (nouns); actions via methods. Non-CRUD ops MAY use sub-resource noun or trailing verb segment (`POST /videos/{id}/conversion`, `POST /messages/{id}/check`).
- HTTP-12 New APIs SHOULD use plural collection names (`/messages/{id}`); within existing API, consistency with its style takes precedence.
- HTTP-13 User in path: pool id and user id as separate segments `{pool_id}`, `{user_id}`, ≥1 `/` between (`/pools/{pool_id}/users/{user_id}`, `/users/{pool_id}/{user_id}`). String form `<pool_id>-<id>` (COM-31) MUST NOT be used in paths. Public endpoints: `{user_id}` is encoded user id (UID-2, §7.2).
- HTTP-14 App serving public+internal endpoints MUST put internal under `/iapi` prefix. Internal-only services use no prefix.
- HTTP-15 Internal APIs unversioned, evolve additively (COM-40). Breaking change = new path beside old (e.g. `/v2/...`), old removed after migration. Public APIs use path version (`/v1`).
- HTTP-16 Query parameters MUST be snake_case.

## §4.3 Methods and status codes
- HTTP-20 Methods MUST follow RFC 9110 semantics. GET,HEAD MUST NOT change state. PUT,DELETE MUST be idempotent.
- HTTP-21 Status codes MUST reflect outcome. An error MUST NEVER be returned with 2xx.
- HTTP-22 At least these codes used as specified (Retry-After = response header, seconds client waits before retrying):
```toon
codes[13]{code,use}:
  200,success
  201,"created, with Location header pointing to new resource"
  202,accepted for asynchronous processing
  204,success without body
  400,"malformed request, failed validation"
  401/403,missing or invalid credentials / authenticated but not allowed
  404,resource does not exist
  409,conflict with current state (incl. idempotent request still in progress)
  422,semantically invalid (incl. idempotency key reused with different request)
  429,caller exceeded its quota; with Retry-After
  500,unexpected server error
  502/504,upstream dependency failed / timed out
  503,"temporarily unable to serve (overload, shutting down); with Retry-After where known"
```

## §4.4 Bodies
- HTTP-30 Request/response bodies MUST be JSON objects (`Content-Type: application/json`) unless another format negotiated (COM-21). Clients SHOULD send Accept; servers MUST send Content-Type.
- HTTP-31 Single resource returned as bare object; no `{success:true,...}` or `{result:...}` wrapper (success = status code).
- HTTP-32 Collection returned as `{"data":[...],"total":<int>}`; `total` OPTIONAL when counting expensive.
- HTTP-33 Pagination: query params `offset`,`limit`; sorting `order_by`,`order` (`asc`|`desc`). Large or fast-changing collections MAY use cursor pagination instead: `cursor` query param, `next_cursor` in response (stable while data changes; offset may skip/repeat).

## §4.5 Errors
- HTTP-40 Error responses MUST use Problem Details (RFC 9457; members type=problem-kind URI, title=short summary, status, detail=this occurrence, instance optional; extension members allowed) with `Content-Type: application/problem+json`, and MUST include stable machine-readable `code` extension member:
  `{"type":"urn:ons:problem:user-not-found","title":"User not found","status":404,"detail":"No user 2-134609 in pool 2.","code":"user_not_found","details":{"pool_id":2,"id":"134609"}}`
  - `code` snake_case, stable, what clients branch on; `title`,`detail` for humans, MAY change.
  - `details` OPTIONAL, structured non-sensitive context.
  - `type` SHOULD be URN `urn:ons:problem:<code-in-kebab-case>`; MAY be `about:blank` when nothing more specific than status applies.
  - Rationale: replaces >6 formats; `{code,message,details}` maps ~1:1; one change per app's error handler; status-only clients unaffected. See D-1.
- HTTP-41 Error responses MUST NOT contain stack traces, SQL, exception class names, stringified exceptions.
- HTTP-42 Clients MUST branch on status code and `code` only, never on title/detail text.

## §4.6 Headers
- HTTP-50 Outbound requests MUST send `User-Agent: <service>/<version>` (e.g. `andvari/2.3.1`); only reliable caller identification in logs while service auth not in place (HTTP-70).
- HTTP-51 `traceparent`,`tracestate` MUST be propagated (COM-50).
- HTTP-52 New custom header names MUST NOT contain underscores (proxies drop them); SHOULD NOT use `X-` prefix (RFC 6648). Existing headers grandfathered.
- HTTP-53 Contract context (pool, product, whitelabel) SHOULD be in path or body; header only when genuinely cross-cutting.

## §4.7 Reliability
Connect timeout = limit on establishing connection; deadline = total timeout of whole call incl. all retries (none -> cascading failure).
- HTTP-60 Every outbound call MUST have explicit total deadline: connect timeout ≤3 s RECOMMENDED; total deadline ≤10 s RECOMMENDED for internal synchronous calls; deadline >30 s MUST be justified in contract documentation; "no timeout" never acceptable, incl. as implicit default.
- HTTP-61 Client MAY auto-retry only when both: (1) method safe/idempotent (GET,HEAD,OPTIONS,PUT,DELETE) or request carries `Idempotency-Key`; (2) failure is connection error, timeout, or 408/429/500/502/503/504. Retries MUST use exponential backoff with jitter, MUST honour Retry-After, MUST stay within overall deadline. At most 2 retries RECOMMENDED. Non-idempotent request without Idempotency-Key MUST NOT be auto-retried.
- HTTP-62 Side-effect endpoints that callers may retry (e.g. send message, create payment) SHOULD support `Idempotency-Key` request header (IETF draft; value = key, e.g. `Idempotency-Key: 8e03978e-40d5-43e8-bc93-6894a57f9324`; client sends fresh random key; server stores key+response, repeat returns stored response without re-executing). Server identifies request by caller+route+key; stores fingerprint (hash of method, target, body) to detect key reuse for different request. Keys retained ≥24 h.
```toon
idempotency[4]{situation,response}:
  "same key, same request, completed","replay stored original response, with Idempotency-Replayed: true"
  "same key, original still in progress",409
  "same key, different request",422
  key required but missing or malformed,400
```
- HTTP-63 Clients SHOULD use connection pooling (keep-alive, reuse per host). Circuit breaker RECOMMENDED for dependencies whose failure is not fatal to caller (opens after consecutive failures -> fail fast; after cool-down one half-open trial; success closes).
- HTTP-64 Servers MUST enforce request body size limits. Under overload MUST answer 503 (capacity) or 429 (per-caller quota), never a hanging connection.

## §4.8 Authentication
- HTTP-70 Internal endpoints MUST NOT be reachable from internet; MUST be enforced at network or ingress level; in-app IP allowlists alone not enough.
- HTTP-71 New internal endpoints that change state or expose personal data SHOULD require per-calling-service bearer token (`Authorization: Bearer <token>`); tokens issued per caller, kept in secret store, compared in constant time; server identifies calling service. See D-3.
- HTTP-72 Proprietary auth schemes MUST NOT be introduced, incl. custom token headers and request signatures without timestamp or nonce (replayable). Where end-user identity must be propagated: forward user's token (Authorization), or pass user reference explicitly in contract.
- HTTP-73 Plain HTTP acceptable inside cluster; across cluster or network boundaries HTTPS MUST be used.

## §4.9 Health endpoints
Probes: startup (finished starting; others wait), readiness (accept traffic now; also drain before shutdown), liveness (process functioning; else restart). Liveness must not depend on external systems.
- HTTP-80 New services MUST expose `GET /startup`, `GET /ready`, `GET /live` on dedicated port 9090; return 200 or 503 with `Cache-Control: no-store`. Liveness shallow. Readiness reflects dependencies and drain state.
- HTTP-81 Existing services MAY keep `GET /status` -> `{"name":...,"version":...}` as informational endpoint, and as their probe until migrated. Probes MUST NOT require authentication. `GET /ping` MUST NOT be introduced.

## §4.10 Configuration
- HTTP-90 Peer base URL configured via env var `<SERVICE>_URL` (e.g. `UTM_URL`, `APINT_URL`); value has no trailing slash, credentials, query or fragment. Own listen address MUST NOT use `_URL` suffix; uses `HTTP_HOST`/`HTTP_PORT`.

## §4.11 Rate limiting
Terms: quota = amount a caller may use (e.g. 100 requests); window = time span (e.g. 60 s); partition = whose quota (per calling service, end user, IP, ...); policy = named quota+window+partition. Rate limit (one caller over its share) -> 429; overload (server out of capacity regardless of caller) -> 503 (HTTP-64). IETF RateLimit header fields (Internet-Draft v11): `RateLimit-Policy` = policies: name, quota `q`, window seconds `w`, optional quota unit `qu`, partition key `pk`; `RateLimit` = caller state per policy: remaining `r`, optional seconds to reset `t`. Both structured fields (RFC 9651), e.g. `"per-service";q=100;w=60`; values are hints, server may throttle earlier.
Rate limiting optional; rules apply to every service that does it.
- HTTP-100 Every rate limit is contract and MUST be documented (COM-70): policy name; quota, unit, window; partitioned by what; endpoints it applies to; whether rejected requests count against quota.
- HTTP-101 Internal-caller limits SHOULD be partitioned per calling service, identified by token (HTTP-71) where present, else by User-Agent (HTTP-50). Public endpoints partitioned per user, client or IP as appropriate. Single global limit shared by all callers is not a rate limit but capacity protection -> 503.
- HTTP-102 Callers MUST be informed via IETF RateLimit header fields: `RateLimit-Policy` lists policies applying to request; `RateLimit` reports current state per policy; both SHOULD be sent on every response of rate-limited endpoint, MUST on every 429; policy names kebab-case, stable (`per-service`, `per-user-daily`); quota units from draft: `requests` (default), `content-bytes`, `concurrent-requests`; several applicable policies (e.g. per-minute + per-day) each listed. Example:
  `RateLimit-Policy: "per-service";q=600;w=60, "per-service-daily";q=50000;w=86400` / `RateLimit: "per-service";r=412;t=23`
- HTTP-103 Request exceeding quota answered with: status `429 Too Many Requests`; `Retry-After` in seconds, no earlier than end of exhausted policy's window; `RateLimit-Policy` and `RateLimit` fields; Problem Details body (HTTP-40) with `code` `rate_limit_exceeded` and policy name in `details`. Example:
  headers `Content-Type: application/problem+json`, `Retry-After: 23`, `RateLimit-Policy: "per-service";q=600;w=60`, `RateLimit: "per-service";r=0;t=23`; body `{"type":"urn:ons:problem:rate-limit-exceeded","title":"Rate limit exceeded","status":429,"detail":"Quota of 600 requests per 60 s exhausted.","code":"rate_limit_exceeded","details":{"policy":"per-service"}}`
- HTTP-104 Proprietary rate-limit headers (`X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, similar) MUST NOT be introduced; where existing callers depend on them, MAY be sent alongside standard fields until callers migrated.
- HTTP-105 Partition key param `pk` MAY tell caller its partition; MUST be opaque; MUST NOT contain personal data, plain user IDs (UID-2), IP addresses or internal identifiers. Responses MUST NOT reveal anything about other callers' usage.
- HTTP-106 Rate-limit fields are hints, never guarantees; positive remaining quota does not promise acceptance; fields MUST NOT be used for authorisation decisions.
- HTTP-107 Clients SHOULD read RateLimit fields and slow down before quota exhausted (e.g. spread remaining `r` over remaining seconds `t`); MUST NOT send another request to same partition before Retry-After has passed after 429; if both present Retry-After takes precedence over `t`; MUST ignore malformed rate-limit fields instead of failing. High-volume clients (batch jobs, imports, backfills) SHOULD limit own request rate to configured maximum, whether or not server enforces a limit.
- HTTP-108 Parsing/honouring fields client-side and emitting them server-side belong in shared HTTP components (HTTP-1), not implemented anew per service.
See D-14.
