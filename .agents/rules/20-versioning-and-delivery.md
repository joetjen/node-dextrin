# Versioning, Dependencies, Delivery

## Git Flow and Release Versioning

### Repositories

- Every library, service, umbrella and real generated project lives in Git with Git Flow, initialized before normal development. `main` = production/release history; `develop` = integration. No implementation work directly on `main` or `develop`.
- An umbrella is one Git repository unless a sub-app is intentionally maintained and released separately.
- Generated projects initialize Git and Git Flow by default; no-Git generation only for disposable template verification, never a real project.
- Preserve unrelated user changes and dirty-worktree content when creating/switching branches. SSH remotes (Git access policy).

### Branches

```toon
git_flow_branches[4]{work,source,pattern,merge_targets}:
  "planned feature or ordinary development",develop,"feature/<short-description>",develop
  "non-emergency defect for next normal release",develop,"bugfix/<short-description>",develop
  "release preparation",develop,"release/<semantic-version>","main|develop"
  "urgent production fix",main,"hotfix/<semantic-version>","main|develop"
```

- Descriptions lowercase, concise, hyphen-separated; one cohesive change per feature/bugfix branch.
- Release/hotfix merge-back into `develop` is mandatory; resolve conflicts deliberately.
- Fast-forward `main` to the validated release/hotfix commit so the tagged commit is the validated artifact's commit. If `main` diverged: reconcile it into the release/hotfix branch, build and validate the new commit, retry.
- When git flow or repository protection puts a final merge commit on `main`: never rebuild; its source tree must be byte-identical to the staging-validated release/hotfix commit; CI promotes that commit's staging-tested image; pipeline fails loudly when the candidate image is missing.
- Never release or deploy from feature/bugfix branches; never tag a commit not on `main`.
- Delete finished short-lived branches once merged and preserved.
- Release/hotfix history identifiable via branches, annotated release tags, changelog entries, retained artifact metadata.
- Before implementing, verify the branch matches the work type; if not, include the branch creation/switch in the proposal and get confirmation before changing source.

### Commits

- Cohesive, reviewable, one logical purpose; don't mix separable formatting, refactoring, dependency, documentation, behavioral changes. Tests and docs in the same logical change as their behavior.
- Never commit credentials, generated secrets, local runtime state, build output, dependency dirs, env files.
- No shared-history rewrite or force-push unless the user explicitly authorizes it with understood impact.
- Never move, replace or delete a published release tag.

### Release identity and tag schemes

```toon
release_identity[3]{project,version_source,tag,artifact_owner}:
  library,mix.exs,"vX.Y.Z","tagged library commit"
  "umbrella or legacy service","root VERSION, read by the root mix.exs","YYYY-MM-DD.N","coordinated tagged service commit"
  "infrastructure repository such as ci-templates","repository-defined","repository-defined","owning infrastructure repository"
```

- Library: annotated `vX.Y.Z` from the next release on; earlier bare `X.Y.Z` tags stay — never retag or delete.
- Service: `YYYY-MM-DD.N` (UTC tagging date, per-day counter from `1`); SemVer stays in `VERSION`. Earlier tags of other forms (e.g. Hreinn's `1.0.x`) untouched.
- Infrastructure repos (e.g. `ci-templates`) keep their own scheme.
- `MixHelper` accepts `X.Y.Z` and `vX.Y.Z` as the same version; on equal versions the `v` tag wins; ignores non-SemVer tags (e.g. service date tags).

### Library versions and tags

- SemVer in `mix.exs`, per this policy's public compatibility rules.
- Releases only from a completed `release/<semantic-version>` or `hotfix/<semantic-version>` flow; branch version, `mix.exs` version, changelog heading and tag without `v` must agree.
- Tag = exact SemVer with `v` (`v1.0.0`, `v2.4.3`); no dates or suffixes. Library CI release rule matches `^v\d+\.\d+\.\d+$`; version-named release artifacts use plain `X.Y.Z`.
- New version and tag for every changed release; never reuse/move a version tag.
- Tag from the corresponding `main` commit; annotated, with concise release description; signed when repository signing is configured and the identity is available.
- Publish/deploy only the artifact built from the tagged commit.

### Service internal versions

- Internal SemVer in root `VERSION`, read by root `mix.exs`. Legacy non-umbrella service: root `VERSION` (or root `mix.exs` where none yet) until migration. Umbrella deployed as one service: umbrella root `VERSION`.
- Sub-app versions follow their own public contracts when independently consumed or published.
- Major: breaking service-contract change; minor: backward-compatible functionality or deprecation; patch: backward-compatible fix.
- Bump only on the release/hotfix branch, never on feature/ordinary bugfix branches. Stable base version in a plainly identifiable `@version` or equivalent.
- Release/hotfix branch name, base version, changelog heading agree exactly; the date tag names the base version in its annotation.

### Service release tags and build identity

- Every production service release tagged `YYYY-MM-DD.N` (e.g. `2026-10-19.1`); service CI release rule matches `^\d{4}-\d{2}-\d{2}\.\d+$`. Never SemVer, `v` prefix, branch name, commit hash or padded counter.
- Date tags satisfy ONS ENV-7/ENV-8 (immutable, never-moved tag; the standard's `v1.4.0` is only an example). The tag is a valid image tag; promotion attaches it as immutable alias of the staging-tested digest.
- Annotated tag on the exact validated `main` commit, naming the base version; never moved or reused; signed when signing is configured and identity available.
- Timestamp-enriched effective versions are intentional build traceability: one UTC timestamp captured at the start of a pipeline or coordinated umbrella build transaction, reused for every Mix evaluation and affected image; effective version = base version + that timestamp in valid SemVer prerelease/build-metadata syntax. Never read the current time separately per `mix.exs` evaluation or build stage of one artifact.
- Base version, release branch, changelog heading stay `X.Y.Z`; git tag stays the date tag; the timestamp is build identity, not a different source release. A later build of the same source may get a different effective version.
- Record base version, effective version, commit SHA, UTC build time, image digest, CI pipeline identity in artifact/deployment metadata.
- Non-release staging builds identified by commit SHA and image digest, not a release tag.

### Template starting version

- Generated baseline `0.0.1`: every library/service from `libs/__template__` starts with `0.0.1` in `mix.exs`; every template/generator source emitting a version stays exactly `0.0.1`, not synced to the template repo's own release version. Afterwards versions evolve independently.
- Change the baseline only with an explicit workspace policy change. Keep template-generation unit tests verifying `0.0.1` for every generated project type.

### Service release and hotfix completion

Applies to umbrella service repos and legacy non-umbrella services; libraries follow general Git Flow + Library versions and tags, not image promotion.

1. Feature/bugfix merges to `develop` are validated on staging (builds identified by commit SHA + digest).
2. `release/X.Y.Z` from `develop` only after the intended feature set passed initial staging validation.
3. On the release branch: bump base version in `VERSION`, finalize changelog section, update docs, record manual schema instructions.
4. Build each candidate once, tag uniquely with commit SHA (+ optional RC identity), record artifact manifest, deploy that exact digest to staging. RC fixes go on the release branch and repeat staging validation with the new digest.
5. Before completion verify formatting, compilation, static checks, doc generation, automatic unit tests, required security checks. Integration tests: deliberate manual release-validation step, result recorded where required; never an automatic gate.
6. Fast-forward `main` to the exact staging-validated commit (divergence and final-merge-commit handling as under Branches: byte-identical tree, promote without rebuild, fail when candidate image absent).
7. Create the `YYYY-MM-DD.N` tag only after confirming the validated commit is the current intended `main` commit.
8. `main` and tag pipelines locate the retained validated manifest for that commit and fail when absent; never rebuild a substitute.
9. Add the tag as immutable alias of the exact staging-tested digest; promote that digest to production without rebuild. Never substitute another image with the same commit or base version (different timestamped build = different artifact, needs staging validation).
10. Merge back into `develop`, resolving conflicts deliberately.

- `hotfix/X.Y.Z` from `main` follows the same process, including staging validation and exact-digest promotion.
- Roll back by redeploying a previously validated immutable digest; never rebuild an old release as "the same artifact".

## Dependency Management

### Lock files

- Commit `mix.lock` at the root of every legacy non-umbrella service (until migration) and exactly one at an umbrella service root; sub-apps never keep/commit their own.
- Never commit `mix.lock` for a library (template-generated included); gitignore it; remove accidentally tracked ones via explicit reviewed change.
- Service lock changes belong to the reviewed dependency change causing them; CI fails when resolution would unexpectedly modify a committed service lock.

### Shared project files and sync scripts

- `mix/mix_helper.exs` byte-identical across every project and the canonical shared template sources; update all copies and generated template variants in one change.
- `GUIDELINES.md` / `RELEASE.md` = canonical `libs/__template__/tpl/shared/GUIDELINES.md` / `RELEASE.md`, optionally followed by one final project section: heading `## Project-Specific Guidelines` (`RELEASE.md`: `## Project-Specific Release Procedure`), then marker `<!-- ASCO_PROJECT_SPECIFIC -->` on its own line, then project text. Above marker = canonical; below = project-owned, kept unchanged. Shared changes only in the canonical source; project changes only below the marker.
- `elixir scripts/asco_sync_project_docs.exs` syncs both in every `libs/*`, `services/*`, `services/*/apps/*`; paths after the mode restrict the run.
  - `--check` fails on a missing file, a file differing from canonical text + project section, or project content without the marker.
  - `--write` rewrites as canonical + project section, creates missing files; an unmarked file whose every block occurs in some earlier canonical version is replaced; an unmarked file with other content is reported and left alone.
  - `--adopt` also moves that other content, each block under its original heading, into the project section.
  - A project section empty below the marker is dropped with heading and marker.
- `elixir scripts/asco_sync_agent_policies.exs --write` rewrites every `GUIDELINES.md` carrying `<!-- ASCO_SHARED_GUIDELINES -->` (contained in the canonical guide) the same way; `--check` verifies. In libraries and services both scripts expect the same file. Elsewhere (e.g. `tests/`) a guide syncs only when it carries that marker; never add it to a file whose project content is not below `<!-- ASCO_PROJECT_SPECIFIC -->`.
- Custom Credo checks: canonical in `libs/__template__/tpl/shared/mix/credo/`; byte-identical copies in each shared-layout project's `mix/credo/`, loaded and enabled by `.credo.exs`. `elixir scripts/asco_sync_credo_checks.exs --write` (libraries; `--services` or `--all` for service roots) syncs both, `--check` verifies. Edit only the canonical check.

### Dependency declarations

- Every `deps/0` entry via `hex_dep/3` or `dev_dep/3`; never raw tuples or direct `git_dep/3`, `dir_dep/2` or other source-specific helpers in `mix.exs`.
- Group order, exact:

```toon
dependency_groups[5]: "development dependencies","testing dependencies","optional dependencies","runtime dependencies","ASCO dependencies"
```

- Development: available in `:dev` or `:docs`; testing: exclusively `:test`; optional: `optional: true`; runtime: non-optional Hex used at runtime; ASCO: non-optional ASCO deps via `dev_dep/3`. Alphabetical by atom within groups; keep headings of empty groups.
- Every `mix/mix_helper.exs` defines `dev_dep/3` local-first: local library path if present, else the ASCO SSH Git repo. Its Git fallback inspects SemVer tags, picks the highest matching the requirement, puts that tag in the Mix declaration.
- ASCO deps: `dev_dep/3` with SemVer requirement (`~> 1.2`); never project-specific path selectors, env-var switches, commit-reference helpers; never pin to a commit SHA.
- No floating Git branches or unpinned revisions for build deps. Hex constraints match actually supported compatibility.
- CI and release builds without local checkouts exercise the `dev_dep/3` Git-tag fallback.
- Never silently unlock/update deps in ordinary builds, tests, precommit, doc generation. Upgrades are explicit maintenance changes: lock review (services), compatibility analysis, unit tests, changelog where behavior changes.
- Pin Elixir, Erlang/OTP, build tools, CI templates, container bases explicitly (immutable digests where practical); never floating tags like `latest` for build/runtime inputs.

### Dependency security and provenance

- Only deps with clear owner, maintained source, acceptable license, concrete purpose; prefer the source-owning ASCO library over new direct infrastructure deps.
- CI runs configured vulnerability, retired-package, license, supply-chain checks.
- Unresolved critical/high finding blocks release unless the user explicitly approves a documented exception with owner, mitigation, expiry/review date.
- SBOM or equivalent inventory for service images when supported, retained with release artifacts.
- Metadata links deployed digest to source commit, dependency lock, toolchain, pipeline, captured transaction timestamp, timestamped build version.
- Never execute remotely downloaded scripts in a build; vendor, pin, verify, review build tooling.

### Automatic dependency propagation

- Every library pipeline (and the library template) includes the shared `ci-templates` propagation job.
- After a successful pipeline it runs `mix deps.update <library>` in every service locking the library, commits and pushes the lock, starts the service pipeline:

```toon
propagation_targets[3]{library_event,service_branch,condition}:
  feature/migration,feature/migration,null
  develop,develop,null
  "version tag",develop,"service requirement admits the version"
```

- `main` and production are never updated automatically.
- A propagated lock commit is the reviewed dependency change for that lock, not a silent unlock.
- Every service project allows group `asco/lib/elixir` in its CI/CD job-token inbound scope; the service template and its setup docs state this.
- Recorded temporary exception to the version-tag requirement: while `feature/migration` is not merged into `develop`, `dev_dep/3` may follow the `feature/migration` branch; ends with that merge.

## GitLab CI and Artifact Promotion

### Pipeline gates

- GitLab CI for service-image builds and quality gates.
- Before accepting a release candidate: non-mutating format check, compile with warnings as errors, automatic unit tests, configured static analysis, doc generation.
- Committed generated contracts (`contracts/openapi.yaml`, `contracts/asyncapi.yaml`) must equal a fresh generation; fail otherwise.
- Credo, Dialyzer, Sobelow, dependency checks etc. when configured; fail on actionable findings per project policy.
- CI never rewrites source, docs, locks or generated artifacts to pass a check.
- Integration tests never in automatic pipelines; a manually triggered job allowed, never run automatically or transitively.
- Pin included CI templates and job images to reviewed versions/digests; no `latest`.
- Never skip, weaken or reorder a check for speed; speed only via caching, job consolidation, narrower `needs`.
- Library: dependency audits, licence report, SBOM with provenance in one job (deps compile once); secret detection separate with its own scanner image.
- Library propagation job needs only the gates (precommit, supply-chain job, secret detection), not documentation or Pages.

### Caching

- Cache `deps/`, `_build/` of every Mix env a job uses, Dialyzer PLTs. Caches only save work; never decide pass/fail.

```toon
ci_caches[2]{cache,content,key,fallback_keys}:
  toolchain,"Dialyzer's Erlang and Elixir core PLTs","toolchain identity only: Elixir, OTP and image digest",none
  project,"deps/, the matching _build/<env>/ directories, the project PLT","job class, toolchain identity and ref","the same job class and toolchain on the integration branches"
```

- Key project caches by ref, not lock: propagation changes service locks and resolved library locks on every library change, so lock keys nearly always miss and fallbacks cannot name an earlier lock hash; fallbacks let new refs start from integration-branch caches.
- `deps/` and the `_build/` compiled from it share one cache written by one job. Every restoring job runs `mix deps.get --check-locked` against the pipeline's lock before any other Mix task (refetches changed deps, discards stale builds). Never combine cached `_build/` with `deps/` from another source (e.g. job artifact).
- Producer `policy: pull-push`; readers `policy: pull`. Each job class producing a different `_build/` env owns its project cache.
- Keep protected/unprotected cache separation; never set `cache:unprotect`.
- Never disable Dialyzer's PLT check (`check_plt: false`, `--no-check`); Dialyxir rechecks/updates the project PLT incrementally on lock or app-list changes.

### Stage order

- Service pipelines declare exactly `test`, `build`, `push`, `diff`, `deploy`, in order: `test` quality/security checks; `build` images and docs; `push` makes images deployable (branch image, retain staging candidates, promote release images); `diff` desired vs deployed state; `deploy` rollout and publish.
- A `diff` job needs its `push` job: the shared Argo CD diff job sets image parameters before diffing, so diffing before `push` could point the application at a nonexistent image.
- Library pipelines keep their own stages (checks, then `deploy` running propagation); no deployable image.

### Staging and production flow

- GitLab environment names `staging` and `production` everywhere (repos, CI, deployment config).
- Push or feature merge to `develop` builds and deploys an immutable staging image identified by commit SHA and digest.
- Release/hotfix branch pushes build uniquely identifiable candidates, persist the commit-to-digest manifest, deploy to staging.
- A matching `YYYY-MM-DD.N` tag on the exact validated `main` commit triggers production promotion of the retained staging-tested digest mapping. Production never rebuilds, reruns Docker build or re-resolves deps.
- Staging and production on separate Kubernetes clusters, same image and code paths. `values.yaml` = staging, `values-prod.yaml` = production. Config-only differences deploy the same image with different external values.
- Mutable `latest` updated only after a successful production deployment, pointing to that digest; never referenced from Kubernetes, Helm values, Argo CD or release manifests.
- Deploy by immutable digest when supported; else immutable release/unique tag with digest verified before promotion.

### Registry immutability, retention, rollback

- Commit-SHA, RC and release-tag image tags and their digest mappings immutable; `latest` is the only mutable tag. Configure/verify the registry so immutable tags cannot be silently overwritten.
- Retain every image referenced by staging, production, a supported release or a documented rollback target.
- Retain production release images, SBOMs, provenance, release-to-digest manifests for the release's supported lifetime.
- Retain commit and RC images until the release is completed or explicitly abandoned and its documented diagnostic-retention period elapsed.
- Each service defines its concrete retention window and ownership in `RELEASE.md`; no invented workspace-wide day count without an operational requirement.
- GC preserves all referenced digests even when convenience/candidate tags change or vanish.
- Roll back only to a previously production-approved digest after verifying runtime config and durable-schema compatibility; never rebuild an old commit as rollback artifact.

### Secrets and protected deployment data

- Staging/production usernames, passwords, credentials, tokens, private keys, release cookies, secret values, deployment-specific URLs in protected, scoped GitLab CI Variables.
- Never commit secret values or deployment-specific URLs to `values.yaml`, `values-prod.yaml`, Dockerfiles, Compose files, scripts, docs.
- Never pass secrets via Docker build args, image layers or baked releases.
- Inject runtime secrets at deployment without echoing or placing them in command lines, logs, artifacts, process listings when a safer file/secret-reference mechanism exists.
- Protect production variables, environments, tags, deployment jobs; restrict to authorized branches and users.
- Run GitLab secret detection where available; investigate without exposing the value.

### Umbrella image releases

- One shared base version and release tag for an umbrella released as one service.
- Every independently deployed sub-app: own image repository and immutable digest.
- All affected sub-app images built with the same captured transaction timestamp, validated as one release transaction.
- Record the full immutable mapping release tag + source commit → sub-app digests, SBOMs, provenance; promote and roll back that mapping as one unit.

## Docker, Mix Releases, Local Development

### YAML naming

- `.yaml` for every maintained/generated YAML (Compose, Helm values, Kubernetes manifests, integration config).
- `.yml` only when an external tool or fixed integration contract requires the exact filename; document the reason beside the owning config or in operational docs. Standard exception: `.gitlab-ci.yml`.
- Keep template sources, generated outputs, docs, scripts, CI references, layout audits synced to the canonical extension.

### Dockerfiles and releases

- Own `Dockerfile` for every legacy non-umbrella service (until migration) and every independently released/deployed umbrella sub-app.
- Multi-stage build: release with `BUILD_ENV=prod` (`MIX_ENV=prod` derived) and `mix release`; copy only required runtime artifacts into a minimal runtime image. Same Dockerfile and image for staging and production.
- Label images (non-secret standard metadata where supported) with base version, effective timestamped version, source commit, captured UTC build timestamp, CI pipeline identity.
- Runtime container non-root; explicit file ownership, writable paths, signals, shutdown behavior.
- Direct exec-form foreground command so Kubernetes signals reach the BEAM; no unnecessary shell wrapper.
- At container start: no Mix, dependency fetch, compilation, or DB schema creation/alteration.
- Runtime configuration from CASC via `Config.Provider` (rule 10; `runtime.exs` only where it still exists), consumed via the Config-module boundary.
- Legacy non-umbrella service: Mix release `:service`, executable `/app/bin/service`, until migration.
- Umbrella with independently deployed sub-apps: technically unique internal release name per image; `/app/bin/service` stable wrapper delegating to it, supporting `start`, `stop`, `restart`, `remote`, `rpc`, `eval` where the generated release does.
- Release cookies, node names, credentials, deployment-specific values supplied at runtime, never baked in.
- Unique node identity per concurrently running node; distributed Erlang protected per the internal-network security policy.

### Deployment-source convergence

- Deployment-specific sources (Dockerfiles, GitLab CI, Helm/chart metadata, values files, Compose files, release wrappers, lifecycle scripts, deployment docs) as close to byte-identical as classification and real runtime needs allow.
- One canonical baseline for libraries, one for umbrella service repos and deployable umbrella apps; projects never invent equivalent layouts, commands, variable names, stage names or implementations independently.
- Unavoidable differences via small explicit parameters (app name, release name, ports, dependency set, resource values, environment-scoped references); no copy-then-restructure when parameterization or a shared include preserves the baseline.
- When changing a deployment source, compare existing projects and propagate applicable common improvements to the canonical template and siblings in the same migration wave.
- Document every material deviation from the baseline with its concrete technical reason; project name or historical difference is not a reason.
- A service-local Helm template replacing part of the shared `phphh-blueprint` chart is a temporary documented deviation: record what the blueprint cannot express and the blueprint version removing the need; return to the blueprint once available. Current case: Ask disables the blueprint's web server and consumer and renders its own `deployment.yaml`, `ingress.yaml`, `pdb.yaml`, `podmonitor.yaml`, `vpa.yaml` (`services/ask/apps/ask_http/templates/`, `apps/ask_consumer/templates/`) until the 2.9.0 proposal in `docs/blueprint-2.9.0/PROPOSAL.md` is released.
- Library CI aligned with the library baseline, service CI with the service baseline; build/deploy jobs may differ (no service images for libraries), shared verification, documentation, security, dependency, artifact conventions stay consistent.
- Validate canonical templates by generating disposable projects and comparing normalized generated deployment files with migrated real projects before declaring convergence complete.

### Local scripts

```toon
local_scripts[2]{classification,required,forbidden}:
  "umbrella service repository root|legacy non-umbrella service","bin/start|bin/stop|bin/restart|bin/status|bin/logs|bin/console",null
  library,bin/console,"service start or stop scripts"
```

- Listed scripts executable and repository-relative.
- Lifecycle scripts safe for one ordinary instance; preserve exit statuses; no process discovery via ambiguous `ps`/`grep` matches.
- No unconditional force-kill as normal stop; graceful shutdown first, documented bounded fallback only when necessary.
- Library `bin/console` opens `iex -S mix` with the library loaded.
- Document every script and its arguments in `README.md` and `USAGE_GUIDE.md`.

### Docker Compose wrapper

- Every umbrella service repo and legacy non-umbrella service has an executable root `bin/docker`; libraries never.
- Supports `bin/docker up`, `bin/docker up <app1> <app2> ...`, `bin/docker down`, `bin/docker down <app1> <app2> ...`.
  - `up` without names: all service apps + required local deps, detached. Selective `up`: named apps + their Compose deps.
  - `down` without names: stop and remove the Compose project, preserving named data volumes by default. Selective `down`: only the named app containers; unrelated apps and shared deps keep running.
- Validate every app name before changing Compose state; unknown → clear non-zero exit.
- Paths relative to the repository, not the caller's cwd; forward additional documented Compose options safely.
- Document running multiple replicas (supported `--scale app=count` or equivalent raw Compose command).

### Local external dependencies

- Compose starts required external systems (KeyDB/Redis, RabbitMQ, Beanstalkd, MariaDB), only those the selected apps need.
- Umbrella: plain `bin/docker up` starts every independently deployable app; support apps run inside their owning releases; test-only apps only when the local workflow explicitly includes them.
- Pin local dependency images to intentional versions, useful health checks, explicit startup dependencies.
- `bin/docker` generates or requests local-only credentials kept in an ignored local secret file, Docker secret or persistent local-only volume; never committed, never staging/production credentials in Compose.
- No automatic MariaDB schema creation/alteration via migrations or container startup hooks; document the manual SQL per the schema policy.
