# Copilot Instructions for Elixir Library

## Scope and Precedence

This file provides local classification and mandatory routing to the complete policy stored under `.agents/rules/`.

- Apply these instructions to this project and all files beneath its directory unless a deeper `AGENTS.md` adds stricter project-specific rules.
- Keep this routing file and `.agents/rules/` synchronized with the canonical workspace policy.
- Local rules may add stricter project-specific requirements but must not weaken shared hard rules or safety boundaries.

## Workspace and Standalone Project Use

- Openable alone: this AGENTS.md + local `.agents/rules/` hold the complete policy and classification; nothing essential depends on ancestors or files outside this project. Deeper independently usable dirs (apps, fixtures, verification) carry their own routed AGENTS.md + rule copies. Missing/stale/unreadable routing or rule file = policy defect.

## Local Project Classification

- Classification: **Library**.
- This project is reusable library code and is not an independently deployed service.

<!-- ASCO_SHARED_POLICY_START -->

## Rule loading (agent-facing, dense on purpose)

- Complete policy = `.agents/rules/*.md` (paths relative to this AGENTS.md). Fenced `toon` blocks are normative (contract in 00).
- Before any action beyond read-only orientation: read 00-foundation.md fully. Then read every file whose scope matches the task (all of them when scopes cross). No reliance on summaries, earlier chats or other projects' policies.
- Missing/unreadable required file: stop, report policy defect. Deeper AGENTS.md may add stricter rules; cancels a rule file only by explicit valid override.

```toon
routing[15]{file,scope}:
  00-foundation.md,every task
  10-integrations-and-configuration.md,"ASCO deps, source-owning libs, Ecto, identifiers, Erlang interop, runtime config, env vars, secrets"
  20-versioning-and-delivery.md,"Git, changelogs, versions, deps, CI, artifacts, Docker, releases, Compose, local scripts"
  30-architecture-and-api.md,"architecture, boundaries, generated sources, public APIs, compatibility, migrations, persistence ownership"
  40-runtime-and-distribution.md,"errors, distributed execution, capacity, RabbitMQ topology, supervision, retries, health checks"
  45-kubernetes-lifecycle.md,"K8s startup, draining, shutdown, probes, rollout lifecycle, lifecycle observability"
  50-observability-and-security.md,"trace context, telemetry, metrics, logging impl, security, authn, transport security, sensitive data"
  60-elixir-code.md,"Elixir impl, refactoring, code review, modules, types, macros, OTP, constants, durations"
  70-testing.md,"tests, fixtures, integration harnesses, property testing, test execution"
  80-documentation.md,"README, architecture docs, ExDoc, guides, doc templates, doc ordering"
  90-ons-core.md,"any HTTP API, RabbitMQ, Beanstalkd, inter-service contract, config layout, env selector, externally visible user id (ONS standard core: conformance, common conventions, adoption, open questions)"
  91-ons-http.md,"HTTP APIs and clients"
  92-ons-rabbitmq.md,"RabbitMQ publishing, consuming, topology, envelopes"
  93-ons-beanstalkd.md,"Beanstalkd tubes, jobs, workers"
  94-ons-service.md,"configuration layout, environments/deployment, externally visible user ids, shared vocabulary, DXN/CASC formats"
```

## Policy maintenance

- Each library, service, umbrella app, fixture or verification project can be opened alone, so each holds this routing, its `.agents/rules/` copies, its classification and local rules; no essential instruction may live outside its root.
- Canonical source: workspace-root `.agents/rules/` (ONS files: compressed copy of `docs/ONS_STANDARDS.md`; the sync check fails when that document changes until 90-94 are updated and the hash in the script is renewed). Project copies and generator templates are synced artifacts.
- After changing routing or any canonical rule: `elixir scripts/asco_sync_agent_policies.exs --write`, then `--check`. Missing, stale, unreferenced or unreadable copy = policy defect.

<!-- ASCO_SHARED_POLICY_END -->
