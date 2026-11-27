# Testing Rules

## Test classes

```toon
test_classes[3]{class,external_infrastructure,automatic,location}:
  unit,false,true,test
  "consumer fixture",false,"explicit automatic task allowed",test/fixtures/consumer_app
  integration,true,false,integration
```

- External infrastructure: databases, Redis/KeyDB, RabbitMQ, external HTTP endpoints, object stores, third-party APIs, and dependencies run locally, in Docker, in a test container or on the same host. Never disguise an integration test as unit because the dependency is fast, local, disposable or sandboxed.
- Unit tests replace external boundaries with contract-based fakes/stubs/test implementations, kept at documented boundaries and satisfying the production implementation's public contract.
- Never mock private details or couple tests to internal call sequences.
- Unit tests deterministic, isolated, order-independent; `async: true` only without shared mutable state, process registration, persistent configuration or other global resource.
- Deterministic self-contained doctests and StreamData property tests are unit tests.

## Automatic scope

- Ordinary `mix test`, coverage, pre-commit and automatic CI run unit tests only. Integration tests need an explicit directory, tag, Mix task or manually triggered CI job, plus a documented manual command.
- Never run an integration test automatically -- including during audits, implementation, refactors, bug fixes, final verification.
- Never create, update, repair, regenerate or maintain integration tests unless the user explicitly requests integration-test work; outside that scope preserve them and report known impact without modifying or running them.
- "Add/update tests" means unit tests unless the user explicitly says integration.

## Consumer fixtures and manual integration harnesses

- Consumer-facing verification lives with the library owning the public contract (same repository, same release review); add only the layers from `test_classes` the library needs.
- Every fixture: own routed `AGENTS.md`, Test-only app classification, complete local `.agents/rules/` copies.
- Fixture-/integration-only dependencies stay in the fixture/harness; never transitive deps of the production library.
- Library production compilation only from production source (e.g. `lib/`); never compile, start or install fixtures from dependency installation, app startup, doc generation or a consuming release.
- Ordinary `mix test`, coverage, pre-commit, automatic CI independent of Compose and real external systems; a deterministic consumer fixture may have an explicit automatic task (e.g. `mix test.consumer`).
- Real external-system verification only behind an explicit manual integration command, never part of ordinary tests, pre-commit or automatically triggered CI.
- Fixtures get no releases, Dockerfiles, Helm resources, deployment pipelines, nested Git repos or other production scaffolding.
- Exclude `test/fixtures`, `integration`, Compose assets, fixture deps, local integration state and test sources from package file lists and consuming service releases. A Git dependency may clone them; they are never compiled, started, packaged or included in the consuming runtime release.
- Compose in a manual harness: pinned images, bounded health checks, only required external systems; local-only credentials generated into ignored local storage, without making AI or automatic tests read environment or secret files.
- Connector libraries (Redis, RabbitMQ, Ecto, S3) normally need both a deterministic consumer fixture and a manual integration harness; pure utility/value libraries normally neither.

## Disposable sandbox environments

Sandbox = an `asco_sandbox` suite (e.g. a service's `sandbox/`) that starts its own stack per run and destroys every container and volume afterwards. Only inside such a stack:

- The suite may apply schema DDL to its own disposable database (e.g. via the DB image's first start); never DDL against any database outliving the run (shared, staging, production, a developer's own).
- The suite may commit clearly fake credentials for its own containers (e.g. `sandbox/compose.yaml`); never real ones, accepted by no real system.

All other rules still apply. Sandbox suites run locally only; no CI job runs them.

Every sandbox suite has extensive multi-instance scenarios for every component that runs or may run with more than one instance (replicas of a release, consumer pods, a job that can overlap itself):

- At least three instances at once.
- Deliberate collisions: the same entity (user, creator, object, key) handled by several instances simultaneously; the same message/request delivered to more than one.
- Prove the documented multi-instance contract: exactly-once effects where promised, order where promised, no lost update, no lost or doubled side effect, convergence of shared state (KeyDB, MariaDB) once quiet.
- An instance stopped/killed mid-work while others continue; an instance joining while work is in flight.
- A single-instance component proves a second instance is refused or harmless.

## Unit-test coverage

- Add/update unit tests for every behavior change; test public behavior and documented contracts, not private details.
- Cover success, expected errors, boundary inputs, regressions, relevant concurrency; failure propagation, timeouts, retries, duplicate handling, cleanup, process-exit behavior when part of the contract.
- Deterministic synchronization (messages, monitors, controlled test processes), never timing sleeps.
- Minimal focused fixtures; assertion failures name the violated behavior/contract.
- Never require credentials, environment-specific infrastructure, network or execution order.

## StreamData property testing

- StreamData for property-based unit tests; add as test-only dep when needed and absent.
- Use for meaningful invariants, broad input domains, parsers, normalization, serialization, state transitions, ordering rules, idempotency, concurrency-sensitive properties.
- Combine with focused example and regression tests; properties never replace explicit examples for important behavior and error cases.
- Generators deliberately cover valid, invalid, boundary and structurally important combinations; bounded so properties stay fast enough for every automatic unit run.
- Preserve shrinking: no generator/assertion structures hiding the smallest failing input.
- Reproducible; when diagnosing, include the reported seed and shrunk counterexample.
- No DB, network, broker, filesystem-backed external-service or other integration work inside a property.
- Assert stable domain/API properties; never reimplement the implementation in the test.
