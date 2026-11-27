# Documentation Rules

## Standard files, H1 titles, order

Maintain wherever applicable, in this order:

```toon
project_documents[10]{order,file,h1,applies}:
  1,README.md,Overview,"library|umbrella service root|deployable umbrella app|legacy non-umbrella service"
  2,ARCHITECTURE.md,Architecture,"every project and subproject root, umbrella child, support app, test-only app, integration project, fixture, and project-generating template source"
  3,USAGE_GUIDE.md,Usage,"every independently documented project"
  4,CONTRACTS.md,Contracts,"umbrella service root|legacy non-umbrella service"
  5,DATABASE.md,Database,"independently documented project owning or directly accessing MariaDB structures"
  6,EXAMPLES.md,Examples,"library only"
  7,GUIDELINES.md,Guidelines,"every independently documented project"
  8,RELEASE.md,Release,"independently released library|umbrella service root|legacy non-umbrella service"
  9,CHANGELOG.md,Changelog,"every independently versioned project"
  10,AGENTS.md,null,"every project root; include exact classification, mandatory routing, and complete local .agents/rules"
```

- Exact concise H1s, consistently (ExDoc sidebar).
- No `QUICKSTART.md`: move still-useful material to `README.md`/`USAGE_GUIDE.md`, remove the file in an explicit documentation change.
- No substantial duplication between files; link to the owning document.
- Keep all applicable docs synced with behavior in the same change.

## Required content

### README.md

- Summarizes the project and essential features.
- Concise `## Name origin` section directly below the overview (opening summary under `# Overview`), before any other `##`: origin and meaning of the name, why it fits the project's responsibility.
- Norse mythology / Old Norse naming tradition: identify the figure, object or term accurately, connect it without inventing unsupported mythology. Other source or direct functional name: state that origin explicitly.
- Service in the workspace service catalog: name origin consistent with `services/SERVICE_CATALOG.md`.
- Library: how to add the dependency and reach the first useful result.
- Umbrella or legacy service: concise start, stop, inspection, console, Docker Compose, Mix-task instructions; deployable umbrella app README covers that app's specific commands.

### USAGE_GUIDE.md

- Library: in-depth use. Umbrella service, deployable app, legacy service: detailed startup, shutdown, configuration, operation, useful remote-console procedures.

### DATABASE.md

- Readable entry point for: database purpose, ownership, service boundaries, data-authority classification, owned or externally owned structures, relationships, invariants, canonical creation SQL, manual alteration and verification procedures, recovery ownership and objectives, application-release compatibility.
- Operator-run SQL (creation/alteration definitions, verification/audit queries) in source-owned `.sql` files under project-root `sql/` (operator artefacts, not docs -- never under `docs/`), linked from `DATABASE.md`; no substantial SQL duplication across documents.
- Never credentials in `DATABASE.md` or companions; never claim documented SQL or recovery procedures were applied or tested without explicit operator confirmation.

### CONTRACTS.md

- Single place for a service's contracts (ONS COM-70). Lists every: HTTP endpoint offered to other services or partners; event type published; event type consumed, with its declared binding; internal command and per-key queue; tube consumed or produced.
- Per item: payload schema, owner, known consumers/producers (COM-42); retry and dead-letter behavior, idempotency, rate limits (HTTP-100, `91-ons-http.md`), sensitivity; every documented deviation with reason, constraint, revisit condition (`90-ons-core.md` §1.7).
- Links generated `contracts/openapi.yaml` and `contracts/asyncapi.yaml`, never copies them. `ARCHITECTURE.md` and `USAGE_GUIDE.md` link to `CONTRACTS.md` instead of repeating contract detail.

### EXAMPLES.md

- Library: small focused example per distinct feature + one coherent complete example combining all major features.
- Umbrella service roots, deployable umbrella apps, legacy services: no `EXAMPLES.md`; operational examples go in `USAGE_GUIDE.md`.

### GUIDELINES.md

- Written primarily for human developers; summarizes applicable development, Git Flow, testing, style, boundary, dependency, maintainability rules.

### ARCHITECTURE.md

- Concrete developer-focused guide to the current project, no generic boilerplate; never invent behavior or merely list filenames.
- Covers: classification, responsibility, ownership boundaries, important directories and modules, public and internal interfaces, dependencies, integrations, configuration ownership, quickest useful paths through the code.
- What starts the project, which OTP application callback and supervision tree, children and resources they own, how shutdown works. Passive libraries / no runtime processes: state so explicitly and explain how callers invoke them.
- Complete application-start call flow in execution order: release or dependency boot, `Application.start/2`, config validation, supervisor `start_link` and `init`, each child spec, every process or external resource started, post-start work, shutdown. Name concrete functions; distinguish synchronous calls from process creation and messages.
- Own subsection per owned long-lived OTP process: supervising owner and restart policy, registered name or lookup, `start_link`/`init` flow, initial state and resources, every relevant `handle_call`/`handle_cast`/`handle_info`/`handle_continue`/task/equivalent callback flow, downstream calls and external effects, failure/retry behavior, termination or drain path. Never collapse processes into one generic supervision paragraph.
- Full workspace: after changing application callbacks, supervisors, child specs or process callbacks, run `elixir scripts/asco_sync_architecture_call_flows.exs`; review the source-derived section and add domain meaning, external effects, option-dependent behavior static analysis cannot infer. Standalone project: maintain that section manually (script may be unavailable).
- Communication between parts: calls, processes, messages, HTTP, RabbitMQ, database, cache, storage, telemetry, external-service flows; distinguish compile-time dependencies, runtime collaboration, externally owned systems.
- Applicable concurrency, scaling, failure, retry, consistency, security, observability boundaries; where to change code to extend important behavior.
- Sync whenever startup, supervision, boundaries, communication flows, persistence or major module ownership change.
- Umbrella root: complete system, every child's classification, release ownership, inter-child communication. Every child also has a self-contained local `ARCHITECTURE.md` useful when only that child is opened.

### RELEASE.md, CHANGELOG.md, AGENTS.md

- `RELEASE.md`: exact library release flow or umbrella/legacy service staging-to-production promotion flow: versioning, validation, tagging, artifact identity, registry-retention windows and ownership, rollback compatibility, required manual steps. Umbrella root: coordinated release transaction and mapping of its release tag to all independently deployed sub-app images.
- `CHANGELOG.md`: Keep a Changelog + workspace changelog branch policy.
- `AGENTS.md`: AI execution rules only; never a substitute for human-facing docs.

## ExDoc

- Extras from `project_documents` order, only: `README.md`, `ARCHITECTURE.md`, `USAGE_GUIDE.md`, applicable `CONTRACTS.md`, applicable `DATABASE.md`, applicable `EXAMPLES.md`, `GUIDELINES.md`, applicable `RELEASE.md`. `README.md` = main page. Exclude `CHANGELOG.md`, `AGENTS.md`.
- No wildcard or filesystem-dependent extras ordering.
- Extras order and sidebar titles identical across independently documented projects; omit only: `DATABASE.md` without database responsibility; `EXAMPLES.md` for umbrella service roots, deployable umbrella apps, legacy services; `CONTRACTS.md` for libraries and deployable umbrella apps.
- Umbrella service root: generated pages "API (HTTP)" and "API (RabbitMQ)" (written by `mix asco.contracts.docs`, run first by the root's `docs` alias) follow `CONTRACTS.md`, each only when its document (`contracts/openapi.yaml`, `contracts/asyncapi.yaml`) exists.
- Umbrella root ExDoc also includes every child's applicable docs: one clearly labelled section per child (a single combined child section is forbidden), pages ordered deterministically by child name, then standard doc order; developers never need to build children separately to find their docs.
- Aggregated child pages: stable collision-free filenames and titles naming child and document; never replace the child's own standalone ExDoc config or doc files with umbrella-only copies.
- All ExDoc links resolve and doc generation succeeds before release.

## Templates

- Template sources and generated copies synced for every required doc file and ExDoc setting.
- Generated umbrella roots aggregate docs of every generated or later-added child in ExDoc.
- Generated libraries: complete library doc set incl. `EXAMPLES.md`. Generated umbrella services and independently documented deployable apps: service doc set without `EXAMPLES.md`.
- Generated umbrella services get `CONTRACTS.md` and the generated-contract setup (rule 30, Machine-readable contracts).
- Generated projects owning or directly accessing MariaDB structures get `DATABASE.md` in its ExDoc position.
- Generated projects contain no `QUICKSTART.md`.
