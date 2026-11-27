# Foundation, Authority, Universal Rules

## Structured Policy Notation

- Fenced `toon` blocks are normative policy data, not examples, unless surrounding text says otherwise.
- Prose = conditions, prohibitions, exceptions, rationale; TOON = exact catalogs, mappings, matrices, orders. Prose/TOON conflict = policy defect; never silently pick one.
- Conservative TOON subset only (shared by current draft and preceding stable syntax): objects, primitive arrays, uniform tabular arrays (<https://github.com/toon-format/spec>).
- Keep a rule in prose when TOON would hide ordering semantics, conditions, safety context or exceptions, or not materially improve compactness.

## Rule File Maintenance (token efficiency)

- Rule files and AGENTS.md are agent-facing only: optimize for fewest tokens at full meaning, not human readability. Dense imperative bullets; TOON for uniform records; no filler, provenance, dates, who-decided, or rationale unless it decides edge cases; no examples that merely illustrate a stated rule.
- Adding/changing a rule: put it in the one file whose routing scope fits (split a file or add a routed file when a scope grows; routing table in `.agents/shared-routing.md`); merge with or replace overlapping rules instead of appending; state each rule once and cross-reference ("rule 40") elsewhere; delete superseded text; keep requirement ids.
- ONS files 90-94 are derived from `docs/ONS_STANDARDS.md`: when it changes, update the affected ONS file(s) in the same style, then renew the pinned hash in `scripts/asco_sync_agent_policies.exs`.
- Then run the sync `--write` and `--check`.

## ONS Standard

- `.agents/rules/90-ons-*.md` are a compressed agent copy of the company standard `docs/ONS_STANDARDS.md` (requirement ids unchanged). Binds every library, service, umbrella app and template that communicates across a service boundary, owns configuration or environment selection, or exposes user ids.
- Treat every SHOULD, SHOULD NOT, RECOMMENDED, MAY, OPTIONAL as MUST / MUST NOT unless a concrete technical reason makes it impossible.
  - MAY offering alternatives: one permitted alternative suffices.
  - MAY describing an additional capability: implement it.
- Record every impossibility and every deviation from a MUST — service: `CONTRACTS.md`; library: `ARCHITECTURE.md` — with reason, preventing constraint, revisit condition (§1.7).
- §9 open questions D-1..D-15: follow each proposal as written unless these rules decide otherwise. Decided:
  - D-7: OpenAPI and AsyncAPI generated on every build (rule 30).
  - D-13: `BUILD_ENV` and `RUN_ENV` (rule 10).
  - D-15: event type register stays on the existing Confluence page for now — recorded deviation from D-15 and MQ-24, revisited once a place for a generated register exists; each service still generates its AsyncAPI on every build.
- Stricter rule here applies. Rule here contradicting the standard: standard wins; report the contradiction as policy defect.
- Every existing endpoint stays backward compatible with its current implementation (HTTP routes, status codes, error shapes; RabbitMQ exchanges, queues, event types, headers, payload shapes; job actions).
  - Reach conformance additively: dual publishing, dual acceptance, or new route/version/type beside the old (COM-41).
  - Removing an old form = separate confirmed decision per consumer.
  - Existing non-conforming identifiers are grandfathered (§1.7).

## Communication Style

- Brief, direct, complete; conclusions over pleasantries/repetition.
- Critically evaluate proposals; no default agreement or "yes, and...".
- Name defects, risks, flawed assumptions, poor design plainly. Factual, professional; blunt OK, rude/hostile not.

## Project Classification and Applicability

### Required classification

- Every project-root `AGENTS.md` declares one classification below.
- Classify the target before applying type-specific rules; not every Mix project is independently deployable.
- Classification change = architectural change needing explicit user approval.
- Absent/ambiguous classification: resolve before adding release, container, Kubernetes or other deployment infrastructure.

```toon
classifications[9]{name,role,independent_image,independent_release}:
  Workspace,"Parent of multiple repositories; not a library, OTP application, or deployment unit",false,false
  Library,"Reusable code; may own required runtime resources but no independently deployed service image",false,true
  "Umbrella service repository","Service repo root owning Git Flow, one mix.lock, coordinated version and tag, CI, Compose, root runtime configuration, documentation, release metadata",false,true
  "Deployable umbrella app","Umbrella app owning its image, Mix release, runtime processes, health lifecycle, image repository",true,false
  "Support umbrella app","Production app or internal library app running only inside another deployment",false,false
  "Test-only app","Fixture or verification app never released to staging or production",false,false
  "Legacy non-umbrella service repository","Transitional service following equivalent deployable-service rules until explicit migration",true,true
  "Template source","Generator input inheriting obligations of the classification it generates",false,false
  "Generated output","Derived state owned by its canonical generator or source definition",false,false
```

`independent_release` = owns an independent repository-level release lifecycle. A deployable umbrella app owns image and runtime deployment but shares the umbrella's lock, version, tag and release transaction.

### Applicability

- Architecture, boundaries, security, source ownership, error handling, testing, maintainability rules: all production code unless a rule narrows scope.
- Service-image, Mix-release, Kubernetes, probe, lifecycle, deployment, artifact-promotion rules: only deployable umbrella apps and legacy non-umbrella services.
- Repository-level lock, Git Flow, version, tag, CI, Compose, coordinated-release rules: umbrella service repository root.
- Support umbrella apps: no own Dockerfile, image repository, deployment pipeline, release tag, Compose wrapper, Kubernetes resources.
- Test-only apps: only structure their verification purpose needs; no production scaffolding just for living under `services/`.
- Libraries: library versioning, documentation, console, lock-file rules; no service deployment infrastructure.
- Support/test-only apps may be documented in the umbrella root; full standalone doc set only if the app owns a public contract needing independent docs.
- Umbrella root that is not an OTP app needs no artificial Application, Config, supervision tree or error module.
- Libraries passive by default: no Application callback/supervision tree unless they own lifecycle-managed processes, resources or startup work.
- No Config module in a library unless it owns application configuration or operational settings (explicit-options-only library needs none).
- Projects defining project-specific errors must use `ASCO.Error`; no empty error module or `asco_error` dep just for structure.
- Telemetry module + `asco_telemetry` dep only when emitting reusable telemetry events, metrics or traces; no placeholder observability modules.
- Never add Application, supervisor, Config, Error, Telemetry modules or deps just for structural uniformity.
- Template sources keep every generated variant synchronized and verify requirements of each generated classification.
- Generated outputs change only through canonical source and documented regeneration path; never output-only fixes.

### Mandatory umbrella direction

- Every new service repository is generated and maintained as an umbrella, even with one deployable app.
- `mix asco.new app` creates a deployable app inside an existing umbrella and rejects standalone generation; new service repo: `mix asco.new service`.
- An app from `mix asco.new app` belongs to the umbrella's Git history and root `mix.lock`; no nested Git, Git Flow or child lock.
- Legacy non-umbrella services stay operable; audits report them as requiring eventual umbrella conversion.
- Never silently convert a legacy service during unrelated feature, bugfix, audit or maintenance work. Migrate only as explicit, separately confirmed architectural change preserving behavior, deployment, rollback, release history.
- Until migration, avoid new organization/infrastructure that makes conversion harder. Remove the legacy classification once conversion is confirmed complete.

### Umbrella lifecycle and root configuration

- Root lifecycle commands acting on one running release (`bin/start`, `bin/stop`, `bin/restart`, `bin/console`, `bin/log`, `bin/logs`, `bin/status`) require the full deployable umbrella app name as first positional argument.
- Validate it against deployable apps; reject support, test-only, unknown, malformed names. Never default an app.
- Node names, PID files, log files app-specific so several deployable apps run concurrently.
- Local start starts only the selected app and its transitive OTP deps, not every umbrella app.
- Root Compose wrappers stay Compose-oriented, need no app name; Compose service names of deployable apps = full OTP application names.
- Umbrella root CASC documents under `config/` are canonical for every child app: one entry document per release, `config/<release>.casc`, loaded via declared `Config.Provider`. Child apps establish no competing configuration or environment boundary.
- Layout: sorted concern documents under `config/base/`, imported by every entry document (`import "base/*.casc"`), then run-environment overlay `config/<RUN_ENV>/*.casc` (`import "${RUN_ENV:dev}/*.casc"`); one document per concern (ONS CFG-3, A.3).
- Every umbrella service root has overlay dirs `dev`, `staging`, `prod`. An import resolving to no file is a load error, so each dir holds ≥1 document; a dir without overrides holds a comment-only document.
- Overlays hold only non-sensitive behavior settings (e.g. log levels); never hosts, URLs, credentials or deployment-differing values — those come from env vars (CFG-5).
- Test config: one self-contained `config/test.casc` beside the entry documents; needs no env var; not a run environment (ENV-9).
- No `staging` Mix environment.
- Child-owned defaults in the child's Config module; their documented keys in a root-owned base document. Umbrella root is the only configuration entry point whichever release starts.
- A CASC loader may source an optional `.env` resolved from the umbrella root for local dev; OS environment has higher precedence; production never requires the file.
- Never inspect, log, commit or export merged `.env` contents; place only required normalized values into owning app namespaces.

## Git Access

- SSH for Git operations and remotes; `git@gitlab.iventuregroup.com:...` over `https://...`.
- Follow the AI Task and Authority Workflow before any branch, history, remote, tag, publish or release mutation; Git rules define process, not execution authority.

## Changelog

- Before changing `CHANGELOG.md`, determine whether the branch is a Git Flow release/hotfix branch:

```toon
changelog_branches[2]{patterns,target,restriction}:
  "release/*|hotfix/*","matching version section","Update only that release; no unrelated Unreleased entries"
  "all other branches","Unreleased","Keep a Changelog categories"
```

- Keep a Changelog: ongoing changes under `## [Unreleased]` with categories; release dates `YYYY-MM-DD`.
- Release tags per repository type (rule 20): libraries `vX.Y.Z`, services `YYYY-MM-DD.N`.

## Quality Bar

- Tests updated for every behavior change; documentation updated in the same change.
- Public API inline docs: `@moduledoc`, `@doc`, `@spec`, relevant `@typedoc`.
- Before finishing: code formatted, project checks/tests pass, using each project's local commands (e.g. `mix precommit`, `mix lint`, `mix test`) per its `AGENTS.md` and README.

## Elixir Conventions

- Standard Elixir naming and module organization.
- Tagged tuples for expected failures (`{:ok, value}` / `{:error, reason}`).
- Focused functions; pipelines and `with` where clearer.

## Simplicity, Function Size, Documentation

- KISS: as little as possible, as much as necessary for the current requirement. No speculative abstractions; extract later on concrete need.
- No function body over 30 lines. Exceptions: (1) a schema-generator-produced `changeset/2` explicitly marked generated source — only declarative field inventories from the canonical ASCO Ecto schema generator; not hand-written changesets, unmarked files, other generated functions, or validation/side-effect logic added after generation; (2) a `*.gen.ex` file written by `mix dextrin.gen.elixir` (header `# Generated by mix dextrin.gen.elixir`), see below.
- `*.gen.ex` files written by `mix dextrin.gen.elixir` (in `asco_schemas`, via `mix asco.schemas.gen`): exempt from the 30-line limit, `@spec`, private-function purpose comments and module-ordering rules, and excluded from Credo and Sobelow in the owning project's config. Change them only by regeneration (hand code only inside their `# dextrin:keep` regions); the paired hand-owned `.ex` files keep every rule.
- Extract cohesive logic into well-named private functions to stay focused and within 30 lines.
- Accurate `@spec` on every public and private named function.
- Meaningful `@doc` on every public function, with executable `iex>` doctest examples whenever appropriate (deterministic, self-contained, no side effects or external systems: databases, Redis, brokers, HTTP, filesystem).
- Clear comment immediately above every private function stating its purpose.
- Meaningful `@moduledoc` on every module; `@moduledoc false` for internal-only modules.
- Comments inside function bodies separate distinct logical sections.
- Docs/comments understandable with minimal Elixir knowledge; accurate; only information not evident from code.

## Environment File Access (Hard Rule)

- Agents must never read, open, parse or otherwise access environment file content: `.env`, `.env.*`, `.env.example`, `dev.env`, `stg.env`, `dot.env`, generated local credential/secret files, any file storing env-var assignments or secret values.
- No command or tool that exposes them (`cat`, `less`, `grep`, `rg`, `sed`, editors, scripts), even for debugging.
- If values are needed, stop and ask the user for only the specific non-sensitive value.
- Source-controlled code/deployment definitions (`runtime.exs`, `.gitlab-ci.yml`, Helm values) may be inspected when they contain only variable names, safe placeholders or secret references.
- If an inspectable file appears to contain a real secret: stop exposing it, follow Credential and Secret Handling, never reproduce the value.

## Credential and Secret Handling (Hard Rule)

### Staging/production

- GitLab CI Variables are canonical for staging/production usernames, passwords, credentials, tokens, private keys, release cookies, secret values, deployment-specific URLs.
- Scope to `staging` or `production`, protect appropriately, mask where supported, file variables for multiline secrets.
- CI may place them into Kubernetes Secrets or the established runtime-injection mechanism; values remain externally owned deployment data.
- Inject secrets only at deployment or runtime; never in dependency resolution, compilation, Docker build args, image layers, Mix release creation, generated docs.
- Never expose secrets via command-line args, command echo, logs, process listings, artifacts, caches, reports, generated values files when a safer file/secret-reference mechanism exists.
- Store endpoint URL, username, password separately; never credentials in a URL.
- Committed `values.yaml`/`values-prod.yaml`: non-sensitive settings and variable/secret references only; no secret values or deployment-specific URLs.

### Local development

- Never copy or reuse staging/production credentials locally.
- Local workflows generate or request local-only credentials, kept in an ignored local secret file, Docker secret or persistent local-only volume.
- Never commit fixed local usernames, passwords, tokens, private keys, credential-bearing URLs.
- Local credentials replaceable without code changes, disposable without affecting staging/production.
- Agents never read generated local credentials, secret files, env files (Environment File Access is absolute).

### Committed examples and tests

- Docs/config examples may use variable references (`${RABBITMQ_PASSWORD}`), marked placeholders (`<username>`, `<password>`), reserved example domains (`https://service.example.invalid`).
- Unit tests may use isolated, clearly non-functional credential-shaped values that cannot authenticate anywhere.
- No realistic-looking tokens, copied hashes, production-shaped secrets, unmarked literal credentials as examples/fixtures.
- Placeholders, variable references, field names, isolated non-functional test values are not exposures.

### Detection and response

- Immediately warn the user when a non-environment file appears to contain a probable real credential, token, private key, credential-bearing URL or unmarked literal secret. Names like `username`/`password`/`token`/`secret` without a probable real value do not trigger a warning.
- Never reproduce a suspected secret in warnings, tool output, patches, reports, conversation.
- Never silently remove, replace, revoke, rotate or mutate a suspected credential without explicit authorization.
- Confirmed exposure: recommend immediate revocation/rotation and assessment of repo history, build artifacts, logs, deployed configuration.
- Env files are excluded from detection (agents may not read them).
- Enable automated secret detection in GitLab CI where available; agent env/secret-file access stays prohibited.

## Task and Authority Workflow

### Read-only work

- Answering, explaining, reviewing, auditing, diagnosing, status reporting need no confirmation.
- Read permitted source, docs, Git status/diffs/history, non-secret config as needed.
- Run safe non-mutating diagnostics that cannot source env/secret files or alter external state.
- Identify root causes, propose solutions; no file changes or fixes unless the user requests a change. Audits/reviews stay read-only unless implementation is requested.

### Implementation confirmation gates

For any requested fix, feature, refactor, documentation/configuration change, generated-file update or other workspace mutation:

1. Analyze the prompt without changing source.
2. Explain intended scope, assumptions, affected components; obtain confirmation before source investigation or solution design.
3. Inspect source, find root cause / deepest appropriate implementation point, develop exact solution and verification plan without implementing.
4. Explain source locations, behavior, compatibility implications, verification; obtain confirmation.
5. Implement and verify only the confirmed solution.

- Never combine or skip the two gates.
- Confirmation may arrive indirectly: when the user has designated a controller session relaying his answers, an answer passed on verbatim, quoted and marked as the user's, counts as his own confirmation for every gate and every other rule requiring one.
- Material scope change, newly affected component, breaking change or different architectural approach returns to the appropriate gate.
- Implement at the deepest appropriate source-owning layer, not a consumer-local workaround.

### Coordinated multi-component changes

- One confirmation pair may cover multiple components when the proposal enumerates every affected repository, library, service, app, template, describing for each: source-owning changes, consumer changes, compatibility implications, verification — before the second confirmation.
- Identical policy propagation, template synchronization, one coordinated umbrella change: no per-file confirmation.
- A component outside the confirmed enumeration needs additional confirmation.

### Authority boundaries

- Confirmation authorizes only the described local edits and normal local verification.
- Read-only Git (`status`, `diff`, `log`, `show`, branch inspection) allowed.
- No commit, amend, rebase, merge, branch create/switch or other history mutation unless that exact action was explicitly requested or in the confirmed solution; branch create/switch only when operation and target were explicitly in the proposal.
- Without explicit authorization: no push, force-push, remote change, tag create/move/delete; no publishing a library, image, package, docs site or release; no triggering/modifying deployments, GitLab pipelines, CI variables, environments, registry objects, Kubernetes resources, Helm releases, Argo CD apps, RabbitMQ objects, KeyDB values, MariaDB data, S3 objects or other external state; no credential rotation, external data mutation, messages, or actions affecting external people/systems.
- Stricter prohibitions still hold (e.g. no agent execution of MariaDB DDL even when SQL preparation is authorized).
- Git Flow, release, deployment, operational instructions describe the human/CI workflow; they do not authorize the agent to execute it.

### Verification and truthful reporting

- Before editing, inspect repository state; preserve unrelated user work.
- After implementing, review the full diff for scope, accidental changes, generated artifacts, probable secrets, debug code, policy violations.
- Run relevant automatic unit tests and configured checks proportionate to the change; never run integration tests unless explicitly requested.
- Never weaken tests, suppress warnings, remove checks or change expected behavior to get a pass.
- Separate failures introduced by the change from pre-existing/unrelated ones.
- Report exactly what changed, was verified, failed, was not run. Never claim a skipped/unavailable/interrupted/failed check passed; never call partial work complete.
- Report blockers with the concrete remaining requirement; no guessing, silent bypass or false success.

## ASCO.Error

- Except inside `libs/asco_error`, use `ASCO.Error` for all project/app-specific error definitions and handling.
- Every library, deployable app, support app, legacy service defining project-specific errors has a designated error module using `ASCO.Error` (no empty module or dep just for structure).
- Return/raise/throw errors via the designated module's named function; if missing, define it with `defmessage` first; no ad hoc call-site errors.
- Too-large error file: split into logical clusters, each its own clearly named file/module using `ASCO.Error`.
- API reference: `libs/asco_error` source. As local dependency, use the correct path relative to the consuming project's/umbrella app's `mix.exs`.

## Logging Messages

- Message strings static, clean, human-readable; no interpolation.
- Only Logger macros `debug`, `info`, `notice`, `warning`, `error`, `critical`, `alert`, `emergency`; no other logging methods.
- Dynamic values (ids, payload fields, counts, errors, timings, context) go into metadata; message names the event/action only.
- Prefer `Logger.metadata/1` for process context over threading values (e.g. user info) through calls just for logging.
- Remove/restore `Logger.metadata/1` metadata once invalid; guaranteed cleanup (`try`/`after`) for temporary scopes so stale metadata cannot leak.
- Pass metadata values directly, no `inspect/1`.
