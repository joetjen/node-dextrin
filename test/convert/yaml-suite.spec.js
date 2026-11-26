import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'chai';
import { JsonSchema, Yaml } from '../../src/dextrin.js';

// The YAML reader against the official yaml-test-suite (T675, dextrin's
// design/yaml.md, as its test/convert/yaml_suite_test.exs, over the same
// vendored copy, test/fixtures/yaml-test-suite): a case with `in.json`
// reads to the same values, keys in the same order; a case with `error`
// is refused; every other case is read or refused, never a crash. The
// cases it refuses on purpose are listed, by reason, in
// test/fixtures/yaml-test-suite-exceptions.txt, the reference's list
// unchanged; a listed case that passes fails this too, so the list stays
// true.
const FIXTURES = fileURLToPath(new URL('../fixtures/', import.meta.url));
const ROOT = join(FIXTURES, 'yaml-test-suite', 'cases');

const EXCEPTIONS = new Set(
  readFileSync(join(FIXTURES, 'yaml-test-suite-exceptions.txt'), 'utf8')
    .split('\n')
    .filter((l) => l !== '' && !l.startsWith('#'))
    .map((l) => l.split(' ')[0])
);

const CASES = /** @type {string[]} */ (readdirSync(ROOT, { recursive: true }))
  .filter((f) => f.endsWith(`${sep}in.yaml`))
  .map((f) => relative(ROOT, dirname(join(ROOT, f))).split(sep).join('/'))
  .sort();

describe('the yaml-test-suite', () => {
  it('passes, but for the listed exceptions', () => {
    const outcomes = CASES.map((id) => /** @type {[string, boolean]} */ ([id, passes(join(ROOT, id))]));
    const failing = outcomes.filter(([id, ok]) => !ok && !EXCEPTIONS.has(id)).map(([id]) => id);
    const fixed = outcomes.filter(([id, ok]) => ok && EXCEPTIONS.has(id)).map(([id]) => id);
    const unknown = [...EXCEPTIONS].filter((id) => !CASES.includes(id));

    expect(CASES.length).to.be.above(300);
    expect(failing, `failing, not listed:\n${failing.join('\n')}`).to.deep.equal([]);
    expect(fixed, `listed, but passing now:\n${fixed.join('\n')}`).to.deep.equal([]);
    expect(unknown, `listed, but no such case:\n${unknown.join('\n')}`).to.deep.equal([]);
  });
});

/**
 * Whether the reader does what the case says.
 * @param {string} dir @returns {boolean}
 */
function passes(dir) {
  const yaml = readFileSync(join(dir, 'in.yaml'));
  /** @type {{ok: unknown[]} | {error: string} | {crash: unknown}} */
  let result;
  try {
    result = { ok: Yaml.decodeAll(yaml) };
  } catch (err) {
    result = err instanceof Yaml.YamlError ? { error: err.message } : { crash: err };
  }
  if (existsSync(join(dir, 'error'))) return 'error' in result;
  if (existsSync(join(dir, 'in.json'))) return 'ok' in result && same(result.ok, jsonAll(readFileSync(join(dir, 'in.json'), 'utf8')));
  return 'ok' in result || 'error' in result;
}

/**
 * Every JSON value in `text`, one after the other, as the converter's
 * JSON reader reads each.
 * @param {string} text @returns {unknown[]}
 */
function jsonAll(text) {
  const values = [];
  let i = 0;
  for (;;) {
    while (i < text.length && /\s/.test(text[i])) i += 1;
    if (i === text.length) return values;
    const end = valueEnd(text, i);
    values.push(JsonSchema.decodeJson(text.slice(i, end)));
    i = end;
  }
}

/**
 * Where the JSON value starting at `i` ends: a string, a bracketed value
 * (strings in it skipped), or a word or number up to white space.
 * @param {string} text @param {number} i @returns {number}
 */
function valueEnd(text, i) {
  let depth = 0;
  let j = i;
  do {
    const c = text[j];
    if (c === '"') {
      j += 1;
      while (text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
    } else if (c === '{' || c === '[') {
      depth += 1;
    } else if (c === '}' || c === ']') {
      depth -= 1;
    } else if (depth === 0) {
      while (j + 1 < text.length && !/[\s{["]/.test(text[j + 1])) j += 1;
    }
    j += 1;
  } while (depth > 0);
  return j;
}

/**
 * Equal as the reference's `==` compares: numbers by value, an integer
 * and a float alike; maps by their keys in order and their values.
 * @param {unknown} a @param {unknown} b @returns {boolean}
 */
function same(a, b) {
  const number = (/** @type {unknown} */ x) => typeof x === 'number' || typeof x === 'bigint';
  if (number(a) && number(b)) return a == b; // eslint-disable-line eqeqeq
  if (a instanceof Map && b instanceof Map) {
    const ka = [...a.keys()];
    const kb = [...b.keys()];
    return ka.length === kb.length && ka.every((k, n) => k === kb[n] && same(a.get(k), b.get(k)));
  }
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, n) => same(x, b[n]));
  return a === b;
}
