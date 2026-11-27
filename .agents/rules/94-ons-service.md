ONS standard §7 + Appendix A (compressed agent copy of docs/ONS_STANDARDS.md; read with 90-ons-core.md).

# §7 Service-wide conventions (apply to every service, not only communication)

## §7.1 Configuration

Cooper = configuration language, files in CASC format (`.casc`); libraries for Elixir (incl. release config), Node (Fastify, NestJS), PHP (Laravel, Symfony). Layering, later overrides earlier: 1 base layer, defaults, one file per concern (database, RabbitMQ, logging, ...); 2 environment layer, overrides per run environment (`dev`,`staging`,`prod`, §7.3); 3 entry file per deployable application with what only it needs.

- CFG-1 Services SHOULD be configured with Cooper (CASC files); recommendation, not requirement. A service not using Cooper still follows CFG-3 to CFG-6 with its framework's mechanism.
- CFG-2 New services SHOULD start with Cooper. Existing services SHOULD move to Cooper when their configuration is reworked anyway.
- CFG-3 Config files live in the service's `config/` dir, layered: `config/base/<concern>.casc`, `config/<run environment>/*.casc` (selected by `RUN_ENV`, ENV-1), one entry file per deployable application.
- CFG-4 Secrets MUST NOT be written into config files. A config file refers to a secret by env var (e.g. `${AC_DB_PASSWORD}`); value supplied at runtime from the secret store (COM-61).
- CFG-5 Values differing between deployments (hosts, peer service URLs per HTTP-90, usernames, passwords, tokens) come from env vars, never from a separate build (ENV-5). Environment layers hold only non-sensitive behaviour settings (e.g. log levels).
- CFG-6 A service MUST validate its complete configuration at start-up and refuse to start if invalid or incomplete. Missing setting reported at deployment time, not at first request needing it.

See D-12.

## §7.2 Externally visible user ids

Plain id = number stored in DBs (e.g. `134609`); encoded id = same id transformed to a string not revealing the number (e.g. hex), decodable and well-formedness-checkable. Purpose: prevent enumeration; obfuscation is not access control.

- UID-1 A user id is externally visible if it can reach anyone outside internal systems, incl.: URLs, paths, query params of public endpoints and pages; request/response bodies of public APIs; anything delivered to browsers and apps (HTML, JavaScript, WebSocket messages); emails, push notifications, generated documents; file names and paths in publicly reachable storage (CDN, public buckets); data sent to third parties (payment providers, partners, analytics, external logging).
  Workspace decision 2026-10-30: Sentry and S3 count as internal (Sentry access-restricted like Grafana/Loki; S3 object keys incl. backup copies are internal storage); plain user ids may appear in Sentry events and S3 keys. URLs/paths a public endpoint or the CDN serves from S3 stay externally visible under UID-1.
- UID-2 Externally visible user ids MUST be encoded with the company's standard user-id encoding. Plain user ids MUST NOT appear in any UID-1 place. External string form of a user reference: `<pool_id>-<encoded id>`; in a path the encoded id is the `{user_id}` segment (HTTP-13).
- UID-3 Plain user ids are used inside services (storage, internal logic, internal logs) and between strictly internal services (everything in §3–§6). Internal contracts MUST carry plain ids, never encoded, so every internal service sees exactly one representation.
- UID-4 Encoding/decoding happen at the boundary: the service exposing data outside encodes user ids in everything it sends out and decodes them in everything it receives before passing on internally. A service forwarding internal data outside (e.g. backend serving a frontend) is such a boundary.
- UID-5 A malformed or undecodable encoded user id MUST be answered like a non-existent user (404). The error MUST NOT reveal whether decoding failed or the user does not exist.
- UID-6 Encoding MUST NOT replace authorisation. Every request referring to a user MUST be checked for whether the caller may access that user's data, whatever the id form.
- UID-7 The standard user-id encoding is the encoding already in use across our services; obfuscation, not protection (UID-6); kept deliberately (established widely; existing external links and integrations depend on it).
- UID-8 The encoding algorithm is implemented once per stack in the shared components (D-5). Services MUST NOT implement their own encoding.

## §7.3 Environments and deployment

Build environment = how artifact is built (deps, optimisation, dev tooling). Run environment = where it runs -> which config (DB, peers, credentials). Tag = movable name; digest `sha256:…` = immutable content hash. Build once, promote unchanged.

- ENV-1 Every service recognises exactly two environment selectors:

```toon
selectors[2]{variable,values,decides,set_when}:
  BUILD_ENV,"dev, prod",how the image is built,at build time
  RUN_ENV,"dev, staging, prod",which configuration the service runs with,at start-up
```

- ENV-2 Only these combinations exist:

```toon
combinations[3]{where,BUILD_ENV,RUN_ENV,configuration_from}:
  local development,dev,dev,"local, untracked environment files with development values"
  staging,prod,staging,GitLab CI/CD variables scoped to staging
  production,prod (same image as in staging),prod,GitLab CI/CD variables scoped to production
```

- ENV-3 Framework-specific environment selectors are derived from `BUILD_ENV`/`RUN_ENV`, never set independently (build selector e.g. `MIX_ENV`, `NODE_ENV` follows `BUILD_ENV`; runtime selector e.g. Laravel `APP_ENV` follows `RUN_ENV`). A service MUST NOT introduce further, differently named environment selectors. Existing selectors with other values (e.g. `stg`) migrate to the values above.
- ENV-4 `BUILD_ENV` MUST NOT change behaviour that differs between staging and production; all such differences decided at runtime by `RUN_ENV` and configuration.
- ENV-5 Images MUST NOT contain environment-specific values: no URLs, hosts, usernames, passwords, tokens or other credentials; all come from env vars at start-up. For staging and production maintained as GitLab CI/CD variables scoped to the respective GitLab environment; credentials additionally protected and masked.
- ENV-6 Deploying to staging builds the image exactly once with `BUILD_ENV=prod`, pushes it to the registry under an immutable tag identifying the commit (e.g. commit SHA), deploys with `RUN_ENV=staging` and staging variables.
- ENV-7 Deploying to production MUST NOT rebuild the image. Pipeline takes the image currently running in staging, identified by digest, tags it with the release tag (e.g. `v1.4.0`), deploys that same image with `RUN_ENV=prod` and production variables. Pipeline MUST verify the digest deployed to production is the digest that ran in staging.
- ENV-8 Release tags are never moved or reused. Rollback redeploys the image of an earlier release tag; rebuilds nothing.
- ENV-9 Running the test suite is not a run environment. Test frameworks may use their own test mode during the build pipeline; no deployed service ever runs in it.

See D-13.

## §7.4 Shared vocabulary

Overloaded term = word with >1 meaning (e.g. `user`: every account vs only customers not creators). Synonym candidates to settle: amateur/creator, customer/member, pool/product/portal/whitelabel.

- VOC-1 The company maintains one glossary of business and technical terms, in a single place, under version control, with named owners; changes by reviewed merge requests.
- VOC-2 Every term with a business meaning appearing in a contract (field names, event types, path segments, job actions, contract documentation) MUST be defined in the glossary, at the latest when the introducing contract is merged.
- VOC-3 Each glossary term has exactly one meaning. A currently overloaded term is split: one meaning for it, every other meaning gets its own term. New contracts MUST use the precise term (e.g. customer or creator where only those are meant), the general term only where all are meant.
- VOC-4 Synonyms recorded in the glossary as deprecated, each pointing to the agreed term. New contracts MUST use the agreed term. Existing names grandfathered (§1.7).
- VOC-5 Technical roles are not business terms. Envelope fields `user` and `partner` (MQ-30) denote subject and counterpart of an event and can refer to any kind of account; whether it is e.g. customer or creator is a separate attribute, not implied by the field name. Glossary records this distinction explicitly.
- VOC-6 Alongside the glossary: an event type register listing every RabbitMQ event type with meaning, trigger, owning service(s), link to payload schema in owner's contract docs (COM-70). A new type is registered before first published; a type already registered with a different meaning MUST NOT be reused (MQ-24).
- VOC-7 The same register lists every Beanstalkd tube and job action, with work requested, producers, consuming service (JOB-1). A new action is registered before first produced.

See D-15.

# Appendix A Format examples (illustrations, not rules)

A.1 DXN text (`.dxn`, `application/vnd.dxn`): `%{ ... }` = map; `key:` = keyword key (names, not free text); commas between entries optional, line breaks separate; `#` comment; values exactly typed: integer vs float, `@uuid "…"` = UUID not string.

```text
%{type: "user.friend.request.accepted" timestamp_ms: 1759665600123
  user: %{pool_id: 2, id: "134609"} partner: %{pool_id: 2, id: "88812"}
  payload: %{request_id: @uuid "01926a3c-7b1e-7f3a-9c5d-2e8f4b6a1d0c"}}
```

A.2 DXN binary (`.dxnb`, `application/vnd.dxnb`): header `44 58 01` = `DX` + format version 1; rest is CBOR (RFC 8949); keyword = DXN tag 202 (`d8 ca`) + text name; UUID = tag 37 (`d8 25`) + 16 raw bytes; integers native CBOR (e.g. 8-byte `1b ...`). With a schema (`.dxns`) fields are encoded by position without names.

A.3 CASC (`.casc`), layout per CFG-3:

```text
config/base/<concern>.casc        # database.casc, logger.casc, services.casc
config/{dev,staging,prod}/overrides.casc   # per RUN_ENV; staging/prod may be empty but must exist
config/<app>.casc                 # entry file per deployable application
```

Entry file:

```text
#@version = 1.0
import "base/*.casc"
import "${RUN_ENV:dev}/*.casc"
http { port = !int("${HTTP_PORT:4000}") }
```

Syntax: `#@version = 1.0` must be first statement of every file; `#` + space = comment; `key { … }` block, blocks from different files deep-merged, later import overrides same key only; `${NAME}` env var, `${NAME:default}` fallback, value always string, convert with `!int(…)`, `!bool(…)` etc.; `5s` duration; bare `info`/`debug` = atoms not strings; `*key = ...` marks secret (value unchanged, redacted when displayed in logs/errors); secrets only via env vars e.g. `*password = "${DB_PASSWORD}"` (CFG-4); peer URLs from `<SERVICE>_URL` vars e.g. `base_url = "${UTM_URL}"` (HTTP-90, CFG-5).
