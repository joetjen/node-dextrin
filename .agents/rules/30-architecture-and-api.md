# Architecture and Public API Evolution

## Boundaries (correctness requirement)

- Separation of concerns and clear internal/external boundaries are fundamental correctness requirements.
- One focused responsibility per module, application, library, service.
- Business/domain logic separate from transport, persistence, telemetry, infrastructure.
- Implementation details private behind the owner's documented public API; never access another component's private state, storage, transport or underlying dependency directly.
- Implement behavior at the deepest appropriate source-owning layer.

### Shared code

- Code shared by several services: dedicated workspace library with clear public API. Project-specific code stays in its project.
- Umbrella: code shared by several sub-apps: dedicated internal umbrella library/app.
- Consumers call the owner; never copy/reimplement. Avoid duplicated logic where practical.
- Extract only genuinely shared behavior; superficial similarity does not justify speculative abstraction.

### Umbrella app naming

- Name `<service>_<part>`; `<service>` = umbrella repository name; part = role or (where catalog allows) purpose.
- Reserved role suffix mandatory for every app with that role; such an app takes no other name; no other app may end in a reserved suffix.
- `_http`: every inbound HTTP endpoint, JSON API and browser UI (Phoenix, LiveView). Never `_web`.
- `_worker`: long-running background work arriving neither by HTTP nor RabbitMQ (Beanstalkd jobs, internal schedules, polling, orchestration, data-sync loops).
- One app per reserved role per service; needing two requires an explicit split decision recorded in its ARCHITECTURE.md.
- Finite release run as Kubernetes CronJob/Job: named for its job as a noun (`scanner`, `deleter`, `maintenance`), no role suffix.
- Domain/adapter support app: named for domain, partner or capability (`creators`, `zwei_loewen`, `image`); no reserved suffix; never vague (`utils`, `common`, `shared`, `lib`) as whole part or as a word in it (`checks_common`).
- Module namespace = service module + part module name (`thor_http` → `Thor.HTTP`, `hreinn_deleter` → `Hreinn.Deleter`); acronyms use the generator's casing.
- Telemetry component of a deployable app = its part (rule 50): `http`, `consumer`, `worker`, or job name.
- Generators use these names: `mix asco.new service` creates `<service>_core`, `<service>_ecto`, `<service>_http`, `<service>_consumer`. `mix asco.new app` accepts a deployable app only with reserved deployable suffix (`_http`, `_consumer`, `_worker`) or a job purpose name; refuses vague names.

```toon
umbrella_app_names[8]{role,name,classification,reserved,scope}:
  "business logic","<service>_core","Support umbrella app",true,"domain logic, shared domain types, service error contract; no transport or persistence"
  persistence,"<service>_ecto","Support umbrella app",true,"repos, queries, service database contract"
  "HTTP listener","<service>_http","Deployable umbrella app",true,"every inbound HTTP endpoint, JSON API, browser UI (Phoenix, LiveView)"
  "RabbitMQ consumer","<service>_consumer","Deployable umbrella app",true,"long-running consumption of RabbitMQ deliveries"
  "background worker","<service>_worker","Deployable umbrella app",true,"long-running background work not via HTTP or RabbitMQ: Beanstalkd jobs, internal schedules, polling, orchestration"
  "scheduled or one-off job","<service>_<job>","Deployable umbrella app",false,"finite release run as Kubernetes CronJob or Job, named for its job as a noun"
  "domain or adapter support","<service>_<domain>","Support umbrella app",false,"one domain area, external partner or capability used by several apps"
  verification,"<service>_sandbox","Test-only app",true,"production-readiness suite under sandbox/, never released"
```

### Cross-boundary contracts

- Every internal/external boundary: strict, explicit, well-documented contract covering inputs, outputs, validation, success/error results, side effects, timeouts, retry expectations, idempotency, compatibility, versioning.
- Enforce in code where reasonable; prefer boundary modules, behaviours/callbacks, named types, schemas, validation, protocols, explicit message/event structures.
- Test contracts from the consumer-visible perspective. Never depend on undocumented behavior or another component's internals.

### Infrastructure boundaries

- Do not hardwire business/domain logic to a concrete infrastructure library when a focused abstraction is reasonable.
- Redis, RabbitMQ, databases, HTTP services and other essential infrastructure may stay mandatory dependencies; no artificial optionality.
- Access essential infrastructure through its source-owning ASCO library's public contract; implementation must stay replaceable by another satisfying the same contract without rewriting consuming business logic.
- KISS: only abstractions protecting a concrete ownership/integration boundary.

## Generated sources and templates

### Ownership

- Every generator documents canonical inputs, outputs, generation command, overwrite behavior, and whether each output is committed or ignored.
- Every committed ASCO Ecto schema from the canonical schema generator keeps its explicit generated-source marker (enables narrowly scoped generated-code policy exceptions); never add it to hand-written source.
- Determine ownership before editing a generated-looking file; never infer it from name, directory, extension or original generator creation.
- A once-generated file becomes maintained source only with explicitly documented ownership transfer.
- Generated output is derived state, not an independent source location.

### Editing and regeneration

- Change canonical template/schema/generator/source definition first, then regenerate. Never an output-only fix.
- Regenerate via the documented owning command; canonical change and every committed generated output in the same change.
- Never add an ignored generated output to Git to preserve a local/packaged copy.
- Never edit `_build`, generated ExDoc output, compiled assets, packaged template copies or other ignored build output directly.
- Canonical source or safe regeneration command unidentifiable: stop and request direction; no guessing or hand-editing.
- Generator never overwrites an existing user-maintained file unless overwrite was explicitly requested and confirmed.
- Template change governs future generated projects only; existing libraries/services are separate consumers, never rewritten automatically without confirmed scope.

### Determinism and verification

- Deterministic for identical inputs, except explicitly documented artifact metadata (e.g. captured build timestamp).
- Review the complete regenerated diff; reject unrelated churn, unstable ordering, machine-specific paths, local state, accidental secrets.
- Generator unit tests for every supported project classification and relevant option combination.
- Verify by generating disposable projects in temp dirs: structure, formatting, documentation config, version baseline, lock policy, applicable automatic unit tests.
- No-Git/no-install generator modes only for disposable verification projects.
- Never source an environment or secret file during generator verification.

### ASCO template

- Canonical file-based template tree: `libs/__template__/tpl`.
- Copies under `priv/generator/tpl`, `_build` or packaged archives are Generated output; never maintain independently.
- Content emitted directly by `libs/__template__/mix/tasks/asco/new.ex` is owned by that generator code until deliberately moved into a canonical template asset.
- Prefer template asset over large embedded string when it materially improves ownership/maintainability; no speculative rewrite for uniformity.
- Template `AGENTS.md` renders the correct target classification (library, umbrella root, deployable app, support app, test-only app); never leaves Template source or Generated output as the generated project's classification.
- Keep generated variants synchronized with every policy applicable to their target classification.

### Machine-readable contracts

- Every umbrella service root generates from code (ONS COM-71, D-7), via the Mix task of the owning generator library; never write/edit by hand:
  - OpenAPI 3.1 for offered HTTP APIs, from `asco_http_server` routes + per-operation schema declarations;
  - AsyncAPI 3 for published/consumed events and internal commands, from `asco_rabbitmq` topology and event definitions.
- Commit as `contracts/openapi.yaml` and `contracts/asyncapi.yaml` in umbrella root (Generated output). Every build regenerates; `mix precommit` and CI fail on diff vs regenerated; CI never rewrites them; CI publishes them with the documentation.
- `CONTRACTS.md` links them and stays the human-readable contract; not replaced.
- Service template sets this up for every generated service.
- Until the generator library exists, a missing document is a recorded conformance gap, not permission to hand-write one.

## Public API compatibility

### Public contract

- Keep public APIs minimal; expose nothing (function, type, field, callback, option, behavior) without a concrete consumer need.
- Public = anything another library, application, service, deployment component or external client can reasonably depend on.
- Elixir libs/apps contract: documented functions/macros, callbacks, protocols, public structs/fields, public types, options, defaults, return shapes, error shapes, exceptions, side effects, observable process behavior.
- Services add: HTTP methods, paths, parameters, headers, status codes, payloads, auth behavior, RabbitMQ exchanges, queues, routing keys, message envelopes, event schemas, acknowledgements, retry behavior, config keys, health endpoints, telemetry events, emitted metadata.
- Documented ordering, timing, idempotency, pagination, limits, consistency guarantees are contract.
- Mark internals explicitly `@moduledoc false`/`@doc false`; naming alone is insufficient.
- Never expose an underlying dependency's structs, errors, config shapes or types through a source-owning library's public API; translate to ASCO-owned types and error contracts at the boundary.
- Document every public contract so a consumer needs no implementation reading.

### Compatibility assessment

- Assess compatibility before changing any public contract; for shared library APIs search workspace consumers and inspect the dependency tree.
- Potentially breaking: removal, renaming, argument reordering, arity change, tightened input, changed defaults/side effects/error shapes/return shapes; adding a tagged-tuple variant, callback, required option, enforced struct field, exception or message type (exhaustive matching).
- Changing meaning of an existing field/value is breaking even if representation is unchanged.
- "All known consumers can be updated in the workspace" never justifies a breaking change.
- Breaking public-contract change needs explicit user approval; before implementing, describe affected consumers, migration steps, compatibility period, rollback implications.

### SemVer

- Follow SemVer 2.0.0 (<https://semver.org/>) for versioned libraries/packages; declare and document the public API the version represents.
- Mapping after `1.0.0`:

```toon
semantic_version_changes[3]{change,bump}:
  "backward-compatible bug fix",patch
  "backward-compatible functionality or deprecation",minor
  "backward-incompatible public API change",major
```

- `0.y.z` = development stage; still document breaking changes and avoid unnecessary incompatibility.
- Never modify a released version's contents or move a release tag.
- Dependency requirements narrow enough for real compatibility, broad enough to avoid needless lock.
- Changelog records added, changed, deprecated, removed, fixed, security-relevant public behavior; breaking changes explicitly identified, not hidden under `Changed`.

### Deprecation and removal

- Prefer deprecation + migration over immediate removal.
- Elixir: `@deprecated` plus `@doc` with replacement and migration guidance; stays functional through documented compatibility period.
- Changelog `Deprecated` entry at start, `Removed` at removal.
- Stable libraries: keep deprecated API ≥1 minor release, remove only in a major.
- Service contracts: keep old contract until all known consumers migrated and ≥1 complete deployment cycle ran with both forms.
- Keep unit tests for deprecated behavior until removal. No new consumers of deprecated APIs.
- Remove compatibility code only after verifying no supported consumer depends on it.

### HTTP and message evolution

- Prefer additive, backward-compatible payload/message changes.
- Consumers tolerate unknown additive fields unless strict rejection is an intentional, documented security requirement.
- Within one contract version producers never remove, rename, repurpose, or change type/meaning of a field, nor make an optional field required.
- Serialized cross-service contracts that can evolve independently: explicit documented schema/contract version.
- Breaking representation change: new endpoint, media type, message type, routing key or explicit contract version; old and new side by side during migration.
- Transport envelope separate from domain payload; preserve standard metadata (W3C Trace Context) across versions.
- Unsupported versions: explicit behavior, return/report a designated ASCO error.
- Never infer contract version from deployment version, timestamp, payload shape or field presence when explicit versioning is practical.
- Owning service's `CONTRACTS.md` documents ownership, compatibility guarantees, retirement conditions of every externally exchanged schema.

### Rolling deployment compatibility

- Old and new instances run concurrently during Kubernetes rolling deployments.
- Every deployment compatible with the immediately preceding deployed version at all service, message, configuration, persistence boundaries; longer window when consumers deploy independently or messages may stay queued beyond one deployment cycle.
- Throughout the window: new producers ↔ old consumers and new consumers ↔ old producer output work.
- Correctness never requires atomic simultaneous multi-service deployment.
- New required behavior in phases: add support → deploy compatible consumers → produce new form → manual backfill/transform when required → remove old form only after the window.
- Keep rollback possible until the old version and its data representation are deliberately unsupported.
- Remove compatibility behavior only after verifying rollout completion and consumer migration, not when the new deployment starts.

### Persistence and schema evolution

- Expand-and-contract for DB schemas and other durable representations:
  - expand: add backward-compatible structures, never remove/change ones the running version uses;
  - deploy code safe with old and new representations;
  - backfill manually: restartable, batched, idempotent, observable;
  - switch reads/writes only once the compatible representation exists everywhere required;
  - contract: remove old structures only when old app versions can no longer run and rollback no longer needs them.
- Never combine an incompatible destructive schema change with the app change that first stops using the old schema.
- Never create, alter, backfill or remove DB structures/data during normal app startup.
- No Ecto migrations or other automatic schema-migration framework; never create, generate, update, maintain or execute files under `priv/repo/migrations`.
- Services, releases, Mix tasks, CI, startup code and tests never execute MariaDB DDL. MariaDB databases, tables, columns, indexes, constraints, triggers, views, stored routines are created/altered manually by an authorized human operator.
- AI agents may prepare and document proposed SQL after the required confirmation workflow; never execute it against a database.
- Never assume documented SQL was applied; require explicit operator confirmation when external schema state matters.
- Every service owning MariaDB structures maintains canonical, version-controlled SQL schema documentation:
  - entry point `DATABASE.md` whenever applicable; local `AGENTS.md` may add stricter organization but never replace/rename it;
  - operator-run SQL in `.sql` files under `sql/`, linked from `DATABASE.md`;
  - executable SQL creating each owned database, table, index, constraint;
  - engine, charset, collation, column types, nullability, defaults, keys, relationships, relevant invariants;
  - per alteration: exact ordered forward SQL, optional manual backfill SQL, verification queries, rollback SQL when rollback is safe; prerequisites, expected locks, operational impact, compatibility window, execution order, expected duration;
  - no real usernames, credentials, passwords; clearly marked placeholders.
- Ecto schemas stay synchronized with the manual SQL contract; they never replace physical schema docs.
- Code and SQL docs change together; record manual SQL as an explicit deployment prerequisite/step.

### Stored time data

- Store every timestamp/time value only as UTC: UTC `DateTime` (e.g. `DateTime.utc_now/0`) or Unix timestamp with unit in field/column name (`_ms`, `_seconds`). Applies to every database, cache, other persisted representation a service writes.
- Cross-service contracts (HTTP bodies, message/job payloads): each new point in time as RFC 3339 UTC string with `Z`. Message envelope keeps integer `timestamp_ms`.
- Never introduce a new Unix-seconds contract field. Millisecond fields carry real ms precision where the producer has it, never seconds × 1000 (ONS COM-32, §3.3, `90-ons-core.md`).
- Convert persisted Unix-seconds at the contract boundary; never expose unchanged.
- Never write local wall time into a column (even one typed/labelled UTC); never carry over a legacy convention doing so; report it as a defect.
- Convert to local zone only at a presentation/partner boundary that explicitly requires it; never persist the converted value.
- Conversions use the IANA tz database `asco_utils` installs; never silently fall back to UTC or another zone on failure.

### Data authority, recovery, destructive operations

- Classify every external data store/durable stream: authoritative, derived/rebuildable, cache, transient coordination, transport.
- Authoritative data: document owning service, operational backup owner, retention, recovery procedure/runbook reference, required RPO and RTO; unknown objectives recorded as unresolved requirements, never invented.
- Locations: operational recovery contracts → `USAGE_GUIDE.md`; schema-specific prerequisites → `DATABASE.md` or its linked operator-run `sql/*.sql`; release-specific destructive steps → `RELEASE.md`.
- Replication, read replicas, persistent volumes, KeyDB AOF/RDB, durable RabbitMQ queues are not backups by themselves.
- KeyDB or RabbitMQ never sole authoritative record without an explicit durability and recovery contract justifying it.
- Before proposing a destructive schema operation, purge, irreversible backfill or incompatible rollback: document required verified recovery point, verification query, blast radius, authorization, rollback/restore procedure.
- AI agents may document recovery commands/procedures after confirmation; never execute backups, restores, purges or destructive DB operations against external infrastructure.
- Untested backup = unverified. Responsible operator does periodic restore tests; record date, scope, result, discovered limitations in the operational runbook.
- Restored data must fit the app version, documented SQL contract and immutable image selected for recovery.
- Backup failure, excessive backup age, failed restore verification: observable, assigned to an operational owner, not automatically coupled to app liveness.
- Sensitive-data access, encryption, retention, deletion requirements apply to backups as to live data.
- No workspace-wide backup interval, retention, RPO or RTO; derive each from the dataset's business contract.

### Compatibility verification

- Unit tests for public contracts and backward-compatible behavior; regression test per compatibility defect.
- Evolving contract: test old and new serialized representations with versioned fixtures.
- Verify deprecated APIs still satisfy their documented contract.
- Changing a shared library: compile and test affected in-workspace consumers.
- Never create, update or execute integration tests unless explicitly requested; identify affected manual integration suites.
- Update public docs, examples, types, changelog, migration guidance in the same change.
