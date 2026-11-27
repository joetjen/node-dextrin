# Integrations and Runtime Configuration

## ASCO Library and Integration Boundaries

Scope: `libs/*`, `services/*`, umbrella apps `services/*/apps/*`.

### Source-owning ASCO library first

- Before adding a Hex dep, integration module or infrastructure helper, check `libs/*` for an ASCO library owning the capability; depend on and call it, never its underlying Hex package directly, never duplicate it.

```toon
capability_owners[11]{capability,library}:
  "Redis-compatible KeyDB",asco_redis
  "database access","applicable asco_ecto package-family member"
  "inbound HTTP",asco_http_server
  "outbound HTTP",asco_http_client
  RabbitMQ,asco_rabbitmq
  S3,asco_s3
  telemetry,asco_telemetry
  "health checks",asco_health_check
  "application errors",asco_error
  "JSON encoding, decoding and JSON Schema validation",asco_json
  "DXN encoding, decoding and DXN schema validation",asco_dxn
```

- Read the owner's public API/docs first; never guess function names or bypass its boundary.
- Missing capability: add the smallest reusable capability at the deepest appropriate owning library, then consume it; that library change is a separate component under the confirmation workflow. No project-local workaround to avoid improving the owner.

### Ecto packages and connections

```toon
ecto_packages[7]{package,owns,passive}:
  asco_ecto,"adapter-neutral contracts, common types, query-prefix helpers, canonical telemetry declarations, schema-generator orchestration",true
  asco_ecto_mariadb,"MyXQL and MariaDB connection lifecycle, configuration, health, telemetry, introspection",false
  asco_ecto_clickhouse,"ClickHouse adapter lifecycle, configuration, health, telemetry, introspection",false
  asco_ecto_acng,"ACNG logical schemas",true
  asco_ecto_lcr,"LCR logical schemas",true
  asco_ecto_apint,"APINT logical schemas",true
  asco_ecto_ac,"AC logical schemas",true
```

- `asco_ecto` owns no Repo, pool, application configuration, OTP application, physical database schema or adapter dependency.
- Never route ClickHouse through MariaDB Repos or configuration.
- One logical schema package never installs another logical database's schemas.
- MariaDB pools belong to named physical-cluster groups in `asco_ecto_mariadb`; a group owns one `:write` and one `:read` pool. No extra Repo merely because tables live in another logical database on the same cluster with the same connection policy.
- Every MariaDB schema declares its owning package's physical database as Ecto schema prefix; schemaless/dynamic queries apply the same prefix via `ASCO.Ecto.Query`; never rely on a Repo's implicit default database.
- `:write` for writes, read-after-write, locking, transactions, every consistency-sensitive read; `:read` only for explicitly replica-safe work. No implicit read-to-write fallback.
- Separate named connection group only for a real difference in adapter, physical cluster, credentials/grants, TLS/session policy, availability boundary, capacity policy or required workload isolation.
- Schema packages passive. Adapter/runtime apps start their own configured pools; services and schema packages never add those Repos to another supervision tree.

### MariaDB Unicode and collation

- `asco_ecto_mariadb` owns the connection encoding contract: every MyXQL session uses `utf8mb4` / `utf8mb4_general_ci`; consumers never override those session variables via connection parameters.
- Database and table defaults `utf8mb4_general_ci` so new ordinary text columns inherit it.

```toon
mariadb_string_storage[3]{semantics,storage,collation}:
  "human-readable text with case-insensitive comparison",utf8mb4,utf8mb4_general_ci
  "Unicode text whose identity is case-sensitive",utf8mb4,utf8mb4_bin
  "byte-exact identifiers, hashes, tokens, ETags, or object keys",VARBINARY|BLOB,null
```

- Non-character columns (numeric, temporal, binary, other non-text) get no character set/collation.
- Never use a case-insensitive collation as identity boundary when case changes the object, identifier, route or key.
- No blanket `ALTER TABLE ... CONVERT TO CHARACTER SET` without reviewing row size, indexed byte length, unique-key semantics, foreign keys, dependent apps, malformed input, rebuild/lock impact, recovery, rollback.
- Services never execute DDL against externally owned databases; record required changes as operator-reviewed SQL with preflight and verification for the authorized database owner to apply.

### Product and pool identifiers

- `ASCO.Core.Whitelabel` is the exclusive product-id/pool-id conversion boundary:

```toon
identifier_conversions[2]{from,to,functions}:
  product_id,pool_id,"ASCO.Core.Whitelabel.product_to_pool/1|product_to_pool!/1"
  pool_id,product_id,"ASCO.Core.Whitelabel.pool_to_product/1|pool_to_product!/1"
```

- Never copy, cast, rename or reuse one id as the other; the current identity mapping is an implementation detail, domains are not interchangeable. Assuming equality is a correctness defect even while values are numerically equal.
- Nothing else (library, service, fixture, template) duplicates or bypasses it.
- Existing violations only as explicitly recorded migration debt; fix when each component is migrated and before the coordinated migration is merged or released.

### Erlang interop

- Outside `libs/asco_erl`, no direct Erlang module calls (`:module.function(...)`), except the `asco_error` bootstrap boundary below. Use the `ASCO.Erl` wrapper (`ASCO.Erl.ETS`, `ASCO.Erl.DETS`, `ASCO.Erl.Queue`, `ASCO.Erl.GBSet`, `ASCO.Erl.GBTree`, `ASCO.Erl.Crypto`, `ASCO.Erl.Timer`, `ASCO.Erl.Inet`, others): `ASCO.Erl.ETS.lookup(table, key)`, not `:ets.lookup(table, key)`.
- No wrapper: add a focused idiomatic one to `asco_erl`; no one-off Erlang call in the consumer.

### Source-owner exemptions (capability-specific, not project-wide)

- A library may use the underlying Hex package/Erlang module only for the capability it owns:
  - `asco_redis`: its Redis client; `asco_ecto`: adapter-neutral Ecto and `asco_telemetry`; `asco_ecto_mariadb`: Ecto SQL, MyXQL; `asco_ecto_clickhouse`: `ecto_ch` and its private transport stack; `asco_erl`: Erlang modules while implementing wrappers.
  - `asco_http_listener_bandit`: Bandit, Thousand Island, only implementing the `asco_http_listener` adapter contract.
  - `asco_http_client_finch`: Finch and its private transport stack, only implementing the `asco_http_client` adapter contract.
  - `asco_json`: Jason, JSV, and Dextrin only to parse shared DXNS schema sources; `asco_dxn`: Dextrin.
  - `asco_schemas`: Dextrin only to generate the shared schemas (`mix dextrin.from_typespec`, `mix dextrin.gen.elixir`) and in the modules generated from them, which call Dextrin's runtime; never Jason.
- Every other library and every service encodes/decodes JSON and DXN only via `ASCO.JSON` / `ASCO.DXN`. Credo check `ASCO.Credo.Check.Gateway` (canonical `libs/__template__/tpl/shared/mix/credo/gateway.ex`, synced into each project's `mix/credo/` by `elixir scripts/asco_sync_credo_checks.exs`) refuses `Jason`/`Dextrin` references outside those two libraries and `asco_error`, and `Jason` in `asco_schemas`.
- `asco_error` may call Jason (and Dextrin if it ever encodes DXN) directly to encode errors: `asco_json`/`asco_dxn` depend on `asco_error` (cycle `asco_error -> asco_json -> asco_error`). Shared schema `Error/Error` describes the encoding; proof that encoded errors validate lives in `asco_json` and `asco_dxn`.
- `Jason.Encoder` implementations (`@derive Jason.Encoder`, `defimpl Jason.Encoder`) allowed everywhere (`ASCO.JSON` encodes through Jason); such a project keeps its direct `jason` dep for that alone.
- A library where a gateway dep would create a cycle keeps calling the underlying package, records the cycle in its `ARCHITECTURE.md`, and disables the Credo check for that call with an explanatory `credo:disable-for-next-line` comment.
- `asco_error` may call only `:inet.gethostname/0` and `:logger.add_handler/3` directly as bootstrap (depending on `asco_erl` would create `asco_error -> asco_erl -> asco_error`); each call carries the exception rationale and moves to `asco_erl` if the cycle disappears.
- An owning library still uses other ASCO libraries for capabilities it does not own. Keep underlying dependency details private behind the public API.

## Runtime Configuration and Startup Validation

### Config ownership and access

- Every deployable or support umbrella app, and every library owning application configuration or operational settings, defines a namespaced `<Project>.Config` as the single access boundary.
- Passive library without such configuration: no empty Config module; prefer explicit public options. Test-only app: Config only when configuration behavior is its verification purpose.
- Every production app in an umbrella owns its own Config module and namespace; no umbrella-wide Config bypassing app boundaries.
- Outside the owning Config module, no `Application.get_env/3`, `Application.fetch_env/2`, `Application.fetch_env!/2` or equivalents.
- Expose configuration via named, documented, typed Config functions or a validated config struct; no generic pass-through that leaves keys, types, defaults or failure behavior undocumented.
- Keys and normalization private to the Config module; callers depend on its public contract, not the keyword/map layout.
- Strict lookup for required config; never turn a missing required value into `nil`.
- Validate required config before starting dependent children; afterwards accessors may return documented normalized values directly.
- Config validation errors after config load use the designated `ASCO.Error`-based module.

### Mix build environment

- With a Config module: capture build env at compile time (`@mix_env Mix.env()`); runtime code never calls `Mix.env/0`. Unset `MIX_ENV` → Mix default `:dev`.
- Config provides `mix_env/0`, `development?/0`, `docs?/0`, `production?/0`, `test?/0`. These are build/tooling environments only:

```toon
mix_environments[4]{value,predicate}:
  dev,"development?/0"
  docs,"docs?/0"
  prod,"production?/0"
  test,"test?/0"
```

- No `staging?/0`, no `MIX_ENV=staging` build.
- Build staging and production with `BUILD_ENV=prod` (deriving `MIX_ENV=prod`) and promote the exact same immutable artifact staging → production (ONS ENV-3, ENV-6, ENV-7): identical source commit, deps, compile flags, release contents, digest.
- Never select domain behavior, production code paths or integrations by Mix environment. Mix predicates only for build tooling, doc generation, local dev setup, test support; `docs?/0` never changes shipped runtime behavior.
- Deployment-specific endpoints, credentials, resource names etc. enter via runtime application configuration; same compiled code processes them in staging and production.
- No staging-only or production-only domain behavior; the narrow operational-profile exceptions below stay explicit, source-owned, documented, tested in the same artifact.

### Runtime deployment environment

- Exactly two selectors (ONS ENV-1, D-13):

```toon
environment_selectors[2]{variable,values,decides,set_when}:
  BUILD_ENV,"dev|prod","how the artifact is built","build time"
  RUN_ENV,"dev|staging|prod","which configuration the artifact runs with",start-up
```

- Only these combinations (ENV-2); `MIX_ENV` derived from `BUILD_ENV`, never set independently (ENV-3):

```toon
environment_combinations[3]{where,build_env,mix_env,run_env,configuration_from}:
  "local development",dev,dev,dev,"local untracked environment files with development values"
  staging,prod,prod,staging,"GitLab CI/CD variables scoped to staging"
  production,prod,prod,prod,"GitLab CI/CD variables scoped to production; the image that ran in staging"
```

- `MIX_ENV=test`/`docs` are build-pipeline tooling modes, not `BUILD_ENV` values, never a run environment (ENV-9).
- No further selector. `ASCO_ENV` is a transitional alias of `RUN_ENV`, not a third selector.
- `RUN_ENV` is the runtime deployment identity; never use `MIX_ENV`/`BUILD_ENV` to distinguish dev/staging/prod after compilation (ENV-4).
- Accept exactly this mapping; reject empty, malformed, unsupported values:

```toon
run_environments[3]{external,normalized,predicate}:
  dev,":dev","development_deployment?/0"
  staging,":staging","staging_deployment?/0"
  prod,":prod","production_deployment?/0"
```

- Normalize and select per-environment values only via `ASCO.Core.Deployment` (`normalize/1`, `normalize!/1`, `select/2`, `select!/2`); never reimplement.
- `:dev` = real local/developer deployment of a compiled artifact; runtime identity, not Mix env.
- Local Docker Compose runs the production image (`BUILD_ENV=prod`) as `RUN_ENV=dev` without rebuild, to verify the exact artifact before staging. Not in ENV-2: recorded deviation (§1.7) — reason: verify the promoted artifact locally; constraint: a `BUILD_ENV=dev` image is a different artifact; revisit when Compose no longer runs release images.
- A service requires `RUN_ENV` in every deployment, no in-app default:
  - The identity key reads `${RUN_ENV}` without fallback, so a missing value fails on document load.
  - Only permitted fallback: overlay import `${RUN_ENV:dev}` (ONS A.3); cannot hide a missing identity since the identity key still fails.
  - Helm values, Compose files, local scripts set it explicitly.
- Only the service's CASC document reads `RUN_ENV`; never service or library source.
- `RUN_ENV` arrives as text; normalize to atom once at the service's configuration boundary via `ASCO.Core.Deployment`; store as `run_env` in the root service's app config; Config exposes `run_env/0` (typed `ASCO.Core.Deployment.run_env()`) and the predicates above where they aid readability.
- No ambiguous `staging?/0` in a Config module; don't overload Mix-based `production?/0`. `ASCO.Core.Deployment.staging?/1` / `production?/1` (explicit input) allowed.
- Umbrella: identity reaches every sub-app/library namespace with a documented need. With per-release CASC documents each entry document carries its own copy (namespaces differ per release; a key cannot be built from a variable).
- Reusable libraries never discover the host identity, never read `RUN_ENV`/`ASCO_ENV`; they receive it via documented namespace key `run_env` or explicit option.
- A library whose namespace a CASC document writes directly accepts the identity as text or atom: `dev`, `staging`, `prod`, legacy `stg` while the alias is active; map via `ASCO.Core.Deployment`, reject others as configuration error, never `String.to_atom/1`.
- A library may default an absent identity only where its released contract already does, and only to `prod` (no dev-only behavior). Services always supply it.
- Never infer identity from hostnames, URLs, credentials, Kubernetes namespaces, node names or other incidental values.
- Domain behavior identical in staging and production; deployment profiles only for rare, justified infrastructure-safety or operational-capacity differences, all compiled into and tested from the same `BUILD_ENV=prod` (`MIX_ENV=prod`) artifact.
- GitLab environments `staging`/`production` ↔ `RUN_ENV=staging`/`prod`.

#### Transitional aliases (ONS ENV-3 migration)

Legacy forms keep working until the condition holds:

```toon
run_env_aliases[3]{legacy,canonical,accepted_until}:
  "ASCO_ENV variable","RUN_ENV variable","every chart, Compose file and script sets RUN_ENV and no document reads ASCO_ENV"
  "stg value","staging value","no deployment sets stg"
  "asco_env namespace key","run_env namespace key","every service writes run_env"
```

- While active: deployments set `RUN_ENV` and keep `ASCO_ENV` (`stg` in staging) for unmoved services; a library accepting both `run_env` and `asco_env` treats `stg` = `staging` and rejects a pair naming different environments.
- New code never reads `ASCO_ENV` or produces `stg`, telemetry labels included (emit `staging` for every service at once, rule 50). `ASCO.Core.Deployment.legacy_name/1` remains only for released consumers until aliases are removed.
- Removing an alias is a separate confirmed change.

### Internal operational configuration

- TTLs, timeouts, retry limits, queue limits, retention periods, batch sizes, concurrency limits, thresholds etc. are configuration: each exposed via a named, documented, typed function in the owning Config boundary; never a raw literal or module attribute in consumer/implementation modules.
- Large projects may split cohesive areas (`<Project>.Config.RabbitMQ`, `<Project>.Config.Retention`) inside the Config boundary.
- Deployment-independent internal values may be Config module attributes when compile-time normalization helps and changes should need a rebuild; a Config function may return the attribute directly (stable internal defaults belong there, not beside the consumer).
- A complete deployment-profile map may be a module attribute (all profiles compiled in). Select the active profile at runtime from normalized `RUN_ENV`; never capture the selected profile or any runtime app config in a module attribute.
- No `Application.compile_env/3` for runtime/deployment-selected operational values; compile-time config only when it genuinely changes compilation.
- No env vars merely to carry internal profile values (e.g. staging queue limits): version them in the owning Config module; `RUN_ENV` is only the selector.
- Domain invariants, protocol constants, fixed format ids, math constants stay in their domain module; not configuration, no Config accessors.
- Workspace duration/constant rules apply in Config modules (normalized values, explicit unit suffixes, `ASCO.Utils.Duration` helpers).
- Deterministic unit tests for every Config accessor and every supported deployment profile.

### RabbitMQ topology profile

- Topology limits live in `ASCO.RabbitMQ.Config`; queue message limit is never a service env var.

```toon
rabbitmq_queue_profiles[3]{profile,selector,max_messages,work_queue_expires}:
  development,"RUN_ENV=dev",250,"configurable, default 1 hour; never retry tiers or the buried queue"
  staging,"RUN_ENV=staging (legacy stg)",2500,null
  production,"RUN_ENV=prod",null,null
```

- Select from runtime `run_env`, evaluated identically in every `MIX_ENV=prod` artifact; never gate on a compile-time Mix predicate (a release cannot observe where it runs). Never model staging/development as a Mix env.
- `max_messages` null: `x-max-length` omitted (unlimited by this policy). `work_queue_expires` null: `x-expires` not declared.
- Absent identity selects `production` only as the library's documented transitional default; services always supply `run_env`.
- Changing source-owned limits updates Config docs and unit tests in the same change.
- Declare/omit `x-max-length` from the runtime-selected Config result; never compile the staging/production selection into the library artifact.

### Build-time vs runtime configuration

- Compile-time Elixir config only for values that genuinely affect compilation; a project without such values has no `config/*.exs`. Dev, test, deployment settings live in CASC.
- Never read deployment-specific values or secrets at compile time; an artifact must deploy to more than one runtime environment.
- No deployment-differing values in run-environment overlays; overlays carry only non-sensitive behavior settings (ONS CFG-5).
- Load deployment config from a CASC document via declared `Config.Provider` (in place before any app starts). `config/runtime.exs` = transitional alternative while a service still has one.
- Config scripts/documents only load, normalize, place config into namespaces; no network calls, no databases, Redis, RabbitMQ, HTTP or other external systems.

### Exclusive environment-variable boundary

- Only a CASC document (and `config/runtime.exs` where it still exists) reads OS environment variables. Only `config/runtime.exs` invokes Dotenvy directly; a document's loader may source `.env` on its behalf.
- Configure services with CASC (ONS CFG-1, CFG-2): structure, defaults, non-sensitive behavior settings.
- Deployment-differing values (hosts, peer URLs, usernames, passwords, tokens) come from OS env vars interpolated with `${NAME}`, never a separate build or committed file (CFG-4, CFG-5, ENV-5). Staging/production: GitLab CI/CD variables scoped to `staging`/`production`; credentials also protected and masked.
- Exception, recorded deviation from ENV-5: non-secret hosts and service URLs shared within a cluster come from cluster ConfigMap `asco-config` (reaches the container as env vars; not in the image; per-cluster scope meets ENV-5's intent). Never credentials. Revisit when those values move to scoped CI/CD variables.
- Peer base URL: `<SERVICE>_URL`, no trailing slash, credentials, query or fragment.
- Own listen port `HTTP_PORT`, bind address `HTTP_HOST` where configurable; never `_URL` for a service's own address (HTTP-90).
- The document's own path is the one value not from the document: resolve it in the release declaration (`config_providers:` in `mix.exs`, build tooling) and, for local runs, pass it explicitly into the loading entry point. The designated configuration boundary may read that single path variable when neither is practical; nothing else in service/library source reads the environment.
- `${NAME}` interpolation in CASC only where the value genuinely comes from the deployment platform; part of the same boundary and all rules here; never licenses env reads in source.
- Service/library source never calls `System.get_env/0`, `System.get_env/1`, `System.fetch_env/1`, `System.put_env/2`, Dotenvy functions or equivalents.
- Narrow dependency exception: the third-party OpenTelemetry SDK/exporter may read standard `OTEL_*` internally (not an ASCO boundary). ASCO source configures `asco_opentelemetry` through its validated namespace and never deliberately supplies competing `OTEL_*` values.
- Umbrella loads env vars at one root boundary (its CASC documents, or root `runtime.exs` while it has one); each sub-app reads only its own config via its own Config module.
- Where `runtime.exs` remains: Dotenvy sources the runtime environment and, where the deployment explicitly supports it, `.env`. A CASC loader sourcing `.env` follows the same precedence rule.
- Dotenvy sources explicit, deterministic, ordered lowest → highest precedence, OS environment last (deployment wins). Env-file path resolved explicitly, never dependent on the working directory.
- Never export merged Dotenvy values to the OS environment; place only required normalized values into app config via `Config.Reader` or `config/2`/`config/3`.
- Once populated (provider or `runtime.exs`), all service/library code consumes config only via the owning Config module.

### CASC documents

- A service loading CASC declares a `Config.Provider` on every release.
- Releases don't copy `config/`: ship the document via explicit release overlay; resolve its path from an env var defaulting to the baked-in location (later ConfigMap mount = deployment-only change).
- Local workflows starting apps without a release (e.g. `mix run --no-start`) load the document explicitly at each entry point before starting the apps that read it (`Config.Provider` never runs there).
- Settings an already-started app won't re-read (e.g. `config :logger, level:`) are applied via that app's runtime API after loading; same code handles release and local run.
- Document values non-secret, or secrets marked so they are redacted from `inspect/1` and `to_string/1`. Staging/production secrets stay in the CI variable + runtime-injection flow.
- A document failing to load = startup failure; never boot with incomplete config.
- Whenever writing, adding, updating or changing config, use native CASC types: numbers, booleans, lists, tables, durations, address/CIDR literals (`10.42.0.0/16`), `!int`, `!bool`, `!module(...)` (validated at load; strings defer validation to consumers). String only where native is impossible (genuine text, an atom a document cannot build from an env var), with a comment beside it stating why.
- A library whose namespace a CASC document writes accepts the Erlang value the provider converts each native literal to (e.g. `:inet` address `{10, 42, 0, 7}`, block `{{10, 42, 0, 0}, 16}`), not only text; check the provider's conversion contract before defining such a setting.

### Required values, defaults, validation

- Every env var required by default.
- `RUN_ENV` has no default in any deployment; `${RUN_ENV:dev}` in the overlay import (ONS A.3) is the only permitted fallback and cannot hide a missing identity. Never copy optional-default behavior to other variables without separate explicit rationale.
- Read required vars via the typed raising Dotenvy API; fail immediately when missing, empty where invalid, or malformed. Use Dotenvy typed conversion where it expresses the type.
- Optional only when absence is a deliberate supported state documented beside the contract; explicit default or explicit optional result, never implicit `nil`.
- Domain validation in the owning Config module: allowed values, ranges, non-empty, URI shape, units, cross-setting relationships. Normalize once at the boundary.
- Named types for meaningful values; units in names and docs for durations, sizes, limits.
- Distinguish missing, invalid, unavailable-dependency for actionable operator errors.
- Dotenvy load/convert failure in `runtime.exs`, or an unreadable/unparsable/unresolvable CASC document, is an allowed foundational boot failure before `ASCO.Error` exists; later semantic validation uses the designated error module.

### Startup validation and failure

- Validate complete required config synchronously at startup before dependent work. Missing/invalid → fail immediately and visibly; never start partially configured or defer deterministic errors to the first request/message.
- Errors include application, key, expected contract, safe remediation context; never secret values, credential-bearing URIs, tokens, passwords, merged env maps (errors, logs, inspection, Sentry).
- Let Kubernetes restart after config startup failure; no infinite internal retry for deterministic invalid config.
- External dependency availability is separate from config validity; apply startup, health, retry, backoff policies to it.

### Secrets in configuration

- Staging/production credentials, secrets, deployment-specific URLs via GitLab CI Variables and established runtime injection (Credential and Secret Handling).
- No secrets in source, committed config, defaults, fixtures, generated examples, docs.
- Mark sensitive fields in docs; redact from `Inspect`, logs, errors, telemetry, Sentry context.
- No functional secret as default; a secret stays required unless the whole capability is explicitly optional.
- Place a secret only in the namespace that needs it; don't copy into several.

### Mutability and reload

- App config immutable for an instance's lifetime by default; never mutated from handlers, consumers, jobs, ordinary library functions.
- Real reload need: dedicated owner process with atomic validated reload contract; document consistency, failure, rollback, observability, concurrency. Failed candidate keeps previous valid config.
- Safe under many concurrent Kubernetes starts/reloads; no coordination via pod-local mutable state.

### Library configuration contracts

- Libraries read only their own documented namespace or explicit public options. Services may populate a library's namespace from CASC or root `runtime.exs`, never make it read the service's private namespace.
- Explicit options for request/call-specific variation; app config for stable instance-wide settings.
- Never make an essential dependency look optional to dodge startup validation; required databases, Redis, RabbitMQ etc. stay required config.
- Adapters/clients configurable behind the owning library's contract so unit tests inject deterministic substitutes without env access.

### Documentation and testing

- Document each setting: owner, purpose, type, unit, required/optional, default, sensitivity, valid range, restart needed. Names and safe placeholders only, never real credentials. Examples synced with the Config module and the CASC/`runtime.exs` contract.
- Unit-test accessors, normalization, defaults, validation failures, secret redaction via explicit in-memory app config or function inputs. Unit tests never read the OS environment or env files and restore changed app config on exit.
- Test production and staging behavior through the same `MIX_ENV=prod` code paths with different explicit inputs.
- Integration-test real env loading only when the user explicitly requests integration-test creation or execution.

### Agent environment-file safety

- App support for Dotenvy/`.env` grants no agent access. Environment File Access is absolute: never read env files directly or indirectly via `runtime.exs`, Dotenvy, test helpers, Mix tasks, shell commands, app startup.
- Never run a command that may auto-source an env file unless it has a documented safe mode disabling that and the mode is enabled.
- Projects provide a safe unit-test path from committed non-sensitive test config, explicit inputs or in-memory maps.
- If validation needs a value only obtainable from an env file, stop and ask the user for only that non-sensitive value.
- Never print/inspect the OS environment, a Dotenvy result map or the full application environment.
