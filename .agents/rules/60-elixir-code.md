# Elixir Implementation Rules

## Idiomatic Elixir

Default style for production and test code. Correctness, safety, explicit project policies and KISS take priority. Depart from idiomatic Elixir only as a last resort, when the idiomatic form is impossible or materially less simple.

### Required exception rationale

Immediately before code that must violate these guidelines:

```elixir
# Idiomatic Elixir exception
#
# Reason: Explain why the normal idiomatic approach cannot be used.
# Constraint: Identify the technical or KISS-related constraint.
# Revisit when: State what change would allow this exception to be removed.
```

Never for convenience, personal preference or speculative optimization. "Exception comment" below = this `Idiomatic Elixir exception` comment.

### Modules, names, directives

- Module = unit for related functions, types, runtime responsibilities; one primary module per file; established namespace.
- `PascalCase` modules, `snake_case` functions/variables, trailing `?` predicates; trailing `!` only for a function that raises or has a more exceptional contract than its non-bang counterpart.
- `alias` to shorten while keeping call origins visible; `require` only to invoke macros; avoid `import` (if it materially helps readability, restrict with `only:`); `use` only as a deliberate, understood extension point.
- Module attributes for compile-time metadata/constants, never mutable runtime state.
- `@type`/`@typep`/`@opaque` for meaningful domain shapes; public types get `@typedoc`.

### Functions, clauses, pattern matching

- One focused operation per function, consistent return shape.
- Exempt from the 30-line function limit: a schema-generator-produced `changeset/2` with the canonical generated-source marker, when its extra lines are only the generator's declarative cast, required-field and constraint inventories. Hand-written changesets and custom logic keep the limit. `*.gen.ex` from `mix dextrin.gen.elixir`: rule 00.
- Prefer pattern matching in function heads to unpack data and select behavior.
- Same name/arity clauses contiguous, specific -> general, catch-all last.
- Function head when a function with default arguments has multiple clauses.
- `^` when matching an already-bound value; `_name` for meaningful unused values, `_` when irrelevant.
- Descriptive names over abbreviations; no boolean parameters unclear at the call site.

### Guards

- As few as possible; prefer a clear pattern expressing the same constraint.
- Use a guard when a small permitted predicate is needed to distinguish a clause or validate a function boundary.
- No long, compound, clever or duplicated guards; move non-guard validation into a named function.
- `defguard`/`defguardp` only when a permitted guard expression is concretely reused or becomes substantially clearer.
- Never replace one simple guard with more complex control flow just to remove it.

### Control flow

```toon
control_flow[5]{construct,use}:
  "function clauses","top-level shape-based dispatch"
  with,"linear operations returning compatible success/error tuples"
  case,"branching on one result or data shape"
  cond,"multiple unrelated boolean conditions"
  if,"one simple boolean decision"
```

- No `if` as substitute for pattern matching.
- `with ... else` clauses specific; never collapse unrelated failures into an ambiguous catch-all.
- No deep nesting; extract a focused private function when nesting obscures the main path.

### Return values and errors

- `{:ok, value}` / `{:error, reason}` for expected outcomes; one coherent result-shape family per function.
- Project/app-specific errors via the designated `ASCO.Error`-based module.
- Exceptions for programmer errors, violated invariants, genuinely exceptional failures.
- Bang variant only when both raising and non-raising contracts are useful.
- Never broadly rescue only to log and return an imprecise fallback.
- Let supervised processes fail on unexpected unrecoverable faults rather than corrupt state.

### Data structures

```toon
data_structures[5]{structure,use}:
  struct,"stable domain entity with known fields"
  map,"dynamic key/value data or external payload"
  "keyword list","ordered options with atom keys, especially optional arguments"
  tuple,"small fixed record or tagged result"
  list,"sequential data"
```

- No tuple as undocumented large container.
- Build lists by prepending `[item | items]` and reversing once.
- `Map.fetch/2` for required keys; `Map.get/3` when a default is part of the contract.
- `String` functions for UTF-8 text; binary pattern matching for byte-oriented protocols.
- No atoms from untrusted strings.

### Collections, pipelines, recursion

- `Enum` for finite eager transformations; `Stream` only when laziness, large input or fusion has concrete benefit.
- Comprehensions when map+filter into a new collection is clearer than chained calls.
- Recursion when the problem is naturally recursive or needs state collection functions cannot express clearly.
- Primary data as first argument of project APIs when that makes pipelines natural.
- Pipelines for readable transformation sequences; no single-step pipelines, none hiding branching or unrelated side effects.
- Prefer captures (`&Module.function/1`) when clearer than a wrapper fn.

### Behaviours and protocols

- Behaviour = stable callback contract implemented by modules: every callback `@callback`, declare `@behaviour`, implementations `@impl true`.
- Protocol = polymorphism by data type.
- Neither needed -> ordinary functions and explicit modules.
- Thin callback implementations delegating reusable domain logic to ordinary functions.

### Processes, OTP, concurrency

- Process only for a runtime property: shared mutable state, concurrency, failure isolation, scheduling, resource ownership. No GenServer/Agent/Task merely to organize code.
- Named public client API; direct `GenServer.call/3`, `GenServer.cast/2`, Agent interaction only inside the owning module.
- GenServer callbacks focused on state transitions; delegate pure work.
- Long-lived processes under a supervisor; restart strategy, shutdown behavior, child order chosen deliberately.
- Agent only for simple state ownership with a narrow owning-module API.
- Prefer supervised tasks in production; always consume async results; choose timeouts, ordering, `max_concurrency` intentionally.
- No unbounded process creation, no unsupervised fire-and-forget.
- Small messages, explicit request/reply shapes.

### Resource ownership and cleanup

- Explicit ownership of files, sockets, DB connections, timers, processes; prefer APIs that scope resources automatically.
- `try ... after` when cleanup must run regardless of success, error, throw or exit; never `terminate/2` as sole cleanup guarantee.
- External side effects at explicit boundaries; retries, timeouts, idempotency deliberate.

### Macros

- Prefer functions and data. Macro only when compile-time generation, a required DSL, or caller-context access is essential; never solely to avoid a small ordinary function.
- Quoted code small, hygienic, documented, covered by expansion and behavior tests.
- Avoid compile-time application config and unnecessary compile-time dependencies.

### Testing

- ExUnit; test public behavior, not private details; `describe` groups, behavior-focused names.
- Prefer pattern-matching assertions verifying the meaningful result shape.
- Deterministic; external systems isolated behind the source-owning boundary.
- `async: true` only without shared mutable state or global resources.
- Test expected failures as carefully as successes.
- Doctests for deterministic self-contained public examples; the test module must call `doctest`.
- Property tests when broad input invariants matter and examples leave gaps.

### Documentation, comments, performance

- `@moduledoc`, `@doc`, `@typedoc`, `@spec` are API contracts, synced with behavior; docs before the first clause of a multi-clause function.
- Comments explain purpose, intent, constraints, non-obvious decisions; never narrate obvious syntax. Required private-function purpose comment: concise, meaningful.
- Measure before optimizing; simplest correct implementation until evidence shows a bottleneck; document deliberate performance tradeoffs; cover behavior with tests before optimizing.
- Not covered here: follow current official Elixir docs (patterns/guards, module directives, documentation, typespecs, OTP) and official code/design/process/metaprogramming anti-pattern guides.

### Internal constants and module attributes

- Operational config-like values (timeouts, intervals, retry counts, batch/pool sizes, limits, thresholds) live in the owning Config boundary.
- A Config module may hold named attributes for stable deployment-independent values and complete deployment-profile maps, exposed via named typed functions. Implementation/consumer modules call the Config function; never define their own operational config attributes.
- No unexplained config-like literals in function bodies; descriptive attribute names.
- Duration attributes store an already-normalized number with the unit in the name (`_ms`, `_seconds`, `_minutes`); normalize constant durations at compile time, not per use.
- No duration binary in an internal attribute unless a concrete technical constraint requires the string; then an exception comment.
- Values varying by environment, deployment, tenant or runtime conditions: runtime config; never freeze the selected runtime value into a compile-time attribute.
- Domain invariants, protocol constants, fixed format identifiers, mathematical constants: in their source-owning domain modules, no Config accessors.
- No attribute for an obvious single-use domain value without config-like meaning.

```elixir
defmodule MyApp.Config do
  alias ASCO.Utils.Duration
  @request_timeout_ms Duration.milliseconds("5s")

  @doc "Returns the request timeout in milliseconds."
  @spec request_timeout_ms() :: non_neg_integer()
  def request_timeout_ms, do: @request_timeout_ms
end
```

### Durations and time inputs

- Human-readable binaries (`"250ms"`, `"5s"`, `"1m"`, `"2h"`) as input syntax at public APIs and other normalization boundaries when supported.
- Normalize a binary exactly once: at the API boundary, or at compile time for a stable internal constant. Store as numeric attributes with unit suffix; never re-parse a stored binary.
- Prefer target-unit helpers `ASCO.Utils.Duration.milliseconds/1`, `seconds/1`, `minutes/1`, `hours/1`, `days/1`, `weeks/1` for raising conversion at trusted boundaries. Their binary input support is required API; if a needed binary/unit combination is missing, add the smallest capability to `ASCO.Utils.Duration` first.
- `ASCO.Utils.Duration.parse/2` when invalid external input is expected and the caller handles a tagged result; `parse!/2` or a target-unit helper only where invalid input must raise.
- `ASCO.Utils.Duration.convert/3` for an existing number between known units.
- API needs a number -> derive via target-unit helper; never raw values (`5_000`, `60_000`) or expressions (`5 * 60 * 1_000`) for durations outside the source-owning duration utility.
- Raw conversion constants exempt only inside `ASCO.Utils.Duration` or at an unavoidable external boundary (exception comment required).
- Document the unit of every numeric duration parameter, return value, type, attribute; required names like `@request_timeout_ms`, `@retry_delay_seconds`, `@retention_minutes`.
- New/extended APIs accept both numeric and binary durations when useful, unambiguous, domain-supported and KISS; document the numeric unit and accepted binary syntax; represent dual forms in a named type normalized through one internal path (no duplicated behavior). No binary form when ambiguous or materially complicating.
- Reject invalid, negative, unsupported or ambiguous inputs with the designated `ASCO.Error`-based module.
- Same conventions in tests unless a raw literal is the behavior under test.

```elixir
@type duration_input() :: non_neg_integer() | String.t()
```

### Types

- Typespecs broadly where they improve contracts, docs, Dialyzer or domain clarity without overcomplicating.
- Public `t()` for every public struct.
- Named public types for meaningful/recurring domain values, identifiers, options, unions, maps, tagged tuples, duration inputs, results, error contracts.
- `@typep` for meaningful internal types reused by private specs; `@opaque` when callers must not depend on representation.
- Every public `@type`/`@opaque` gets a meaningful `@typedoc`; `@typedoc false` only to intentionally exclude from docs.
- Named types in `@spec`, `@callback`, `@macrocallback` instead of repeating complex shapes.
- Most precise readable type; no `term()` when the contract is known. Units and valid ranges in type names or `@typedoc` when relevant.
- No aliases merely renaming a simple built-in type; no deeply nested, overly generic or speculative types.
- Types synced with behavior, documented returns, designated error shapes.

### Callback annotations

- `@impl` on every behaviour or protocol callback implementation; prefer `@impl true`.
- `@impl SomeBehaviour` only when technically necessary (e.g. real ambiguity with multiple behaviours), never for verbosity/style/docs; each needs an exception comment explaining why `@impl true` is insufficient.
- Keep `@impl`, `@doc` (if applicable), `@spec` and the callback function together.

## Module Code Ordering

### Preamble (exact order)

```toon
module_preamble[7]: "@moduledoc","use and @behaviour","alias, require, restricted import","module attributes and configuration constants","callback declarations","@enforce_keys immediately followed by defstruct","@typedoc and type declarations"
```

Compiler-required ordering still applies.

### Function sections

```toon
function_sections[3]: "Public API","Callback Implementations","Private Functions"
```

Exact headers; omit a section without functions:

```elixir
##
## Public API
##

##
## Callback Implementations
##

##
## Private Functions
##
```

### Logical groups

- Divide every section into logical groups, each with a short visible header:

```elixir
# Account lookup
```

- Group order by domain cohesion or workflow.
- Within a group: distinct functions alphabetical by name, then arity; same function/arity clauses contiguous; clauses specific first, catch-all last.
- Semantic correctness, compiler requirements, macro availability, necessary readability override alphabetical order; a non-alphabetical technical order of distinct functions needs an exception comment (normal specific-to-general clause order does not).
- Keep docs, specs, purpose comments and attributes like `@impl true` attached to their function.
