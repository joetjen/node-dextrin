import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'chai';
import fc from 'fast-check';
import { encode, JsonSchema, Yaml } from '../../src/dextrin.js';
import { FIXTURES } from '../support/json-schema-suite.js';
import { createRequire } from 'node:module';

const CLI = fileURLToPath(new URL('../../bin/dextrin.js', import.meta.url));

/**
 * A value with every map's keys in order, so that `deep.equal` compares
 * the order too: a `Map` is `{map: [[key, value], ...]}`.
 * @param {unknown} value @returns {unknown}
 */
function ordered(value) {
  if (value instanceof Map) return { map: Array.from(value, ([k, v]) => [k, ordered(v)]) };
  if (Array.isArray(value)) return value.map(ordered);
  return value;
}

// The YAML reader (T675, dextrin's design/yaml.md, as its
// test/convert/yaml_test.exs): YAML 1.2 read into the values JSON would
// have, keys in written order, and what it refuses -- and a JSON Schema
// written in YAML converted as the same schema in JSON. The
// yaml-test-suite is yaml-suite.spec.js.
describe('the YAML reader', () => {
  /** @param {string} text */
  const yaml = (text) => ordered(Yaml.decode(text));
  /** @param {string} text */
  const json = (text) => ordered(JsonSchema.decodeJson(text));
  /** @param {string} text @returns {string} */
  const refused = (text) => {
    try {
      Yaml.decode(text);
    } catch (err) {
      expect(err).to.be.instanceOf(Yaml.YamlError);
      return /** @type {Error} */ (err).message;
    }
    throw new Error(`read, not refused: ${JSON.stringify(text)}`);
  };

  it('is the same from both entry points', () => {
    expect(createRequire(import.meta.url)('../../src/dextrin.cjs').Yaml).to.equal(Yaml);
  });

  it('reads the example of its own doc', () => {
    const value = /** @type {Map<string, unknown>} */ (Yaml.decode('b: 1\na: [x, 2.5]\n'));
    expect(ordered(value)).to.deep.equal({ map: [['b', 1n], ['a', ['x', 2.5]]] });
  });

  describe('block collections', () => {
    it('a mapping keeps the order its keys are written in', () => {
      expect(yaml('b: 1\na: 2\nc: 3\n')).to.deep.equal(json('{"b": 1, "a": 2, "c": 3}'));
    });

    it('mappings and sequences nest by indentation', () => {
      const text = [
        'type: object',
        'properties:',
        '  id:',
        '    type: integer',
        '  tags:',
        '    type: array',
        '    items:',
        '      - type: string',
        '      - type: [string, "null"]',
        'required:',
        '- id',
        ''
      ].join('\n');
      expect(yaml(text)).to.deep.equal(
        json(
          '{"type": "object", "properties": {"id": {"type": "integer"}, "tags": {"type": "array", "items": [{"type": "string"}, {"type": ["string", "null"]}]}}, "required": ["id"]}'
        )
      );
    });

    it('a sequence of sequences, compact', () => {
      expect(yaml('- - a\n  - b\n- - c\n')).to.deep.equal(json('[["a", "b"], ["c"]]'));
    });

    it('a key with nothing after it is null', () => {
      expect(yaml('a:\nb: 1\n')).to.deep.equal(json('{"a": null, "b": 1}'));
    });
  });

  describe('flow collections', () => {
    it('over several lines, with a trailing comma', () => {
      expect(yaml('a: [1,\n  2, {x: y,\n  z: [],},\n  ]\n')).to.deep.equal(json('{"a": [1, 2, {"x": "y", "z": []}]}'));
    });

    it('a single pair in a sequence is a map of one entry', () => {
      expect(yaml('[a: 1, b]')).to.deep.equal(json('[{"a": 1}, "b"]'));
    });

    it('JSON is YAML', () => {
      const text = '{"a":1,"b":[true,false,null,"x\\u00e9\\ud83d\\ude00"],"c":{"d":-1.5e3}}';
      expect(yaml(text)).to.deep.equal(json(text));
    });
  });

  describe('the core schema', () => {
    it('null, booleans, integers and floats, as 1.2 writes them', () => {
      const text = ['- null', '- Null', '- ~', '-', '- true', '- FALSE', '- 12', '- -0', '- 0o17', '- 0xfF'];
      text.push('- 123456789012345678901234567890', '- 1.5', '- .5', '- -1.', '- 1e3', '- +2.5E-2', '');
      expect(yaml(text.join('\n'))).to.deep.equal([
        ...[null, null, null, null, true, false, 12n, 0n, 15n, 255n],
        ...[123456789012345678901234567890n, 1.5, 0.5, -1, 1000, 0.025]
      ]);
    });

    it('anything else is a string, unlike YAML 1.1', () => {
      expect(yaml(`[yes, on, 2001-12-14, 0b11, 1_000, '12', "true", 012]`)).to.deep.equal(['yes', 'on', '2001-12-14', '0b11', '1_000', '12', 'true', 12n]);
    });

    it('.inf and .nan are refused: JSON has no such numbers', () => {
      expect(refused('a: .inf')).to.match(/^1:4: /);
      expect(refused('a: -.Inf')).to.include('no JSON value');
      expect(refused('[.nan]')).to.match(/^1:2: /);
    });
  });

  describe('scalars', () => {
    it('a plain scalar over several lines is folded', () => {
      expect(yaml('a: one\n  two\n\n  three\nb: x\n')).to.deep.equal(json('{"a": "one two\\nthree", "b": "x"}'));
    });

    it('double quotes take every escape, single quotes double the quote', () => {
      const text = `["a\\tb\\x41\\u00e9\\U0001F600\\/\\N\\_", 'it''s', "x\\\n  y", 'p\n\n  q']`;
      expect(yaml(text)).to.deep.equal(['a\tbAé😀/\u0085\u00a0', "it's", 'xy', 'p\nq']);
    });

    it('a literal block scalar keeps its lines, a folded one folds them', () => {
      const text = ['lit: |', '  one', '    two', '  three', 'fold: >', '  one', '  two', '', '  three', ''].join('\n');
      expect(yaml(text)).to.deep.equal(json('{"lit": "one\\n  two\\nthree\\n", "fold": "one two\\nthree\\n"}'));
    });

    it('chomping and an indentation indicator', () => {
      const text = 'a: |-\n  x\n\nb: >+\n  y\n\nc: |2\n    z\n';
      expect(yaml(text)).to.deep.equal(json('{"a": "x", "b": "y\\n\\n", "c": "  z\\n"}'));
    });

    it('comments are dropped, a # inside a scalar is not one', () => {
      expect(yaml('# top\na: b#c # comment\n# end\n')).to.deep.equal(json('{"a": "b#c"}'));
    });
  });

  describe('keys', () => {
    it('a plain key that is no string is the string as written', () => {
      expect(yaml('200: ok\ntrue: t\n0x1: h\n')).to.deep.equal(json('{"200": "ok", "true": "t", "0x1": "h"}'));
    });

    it('a key written twice is refused at its second place', () => {
      expect(refused('a: 1\nb: 2\na: 3\n')).to.equal('3:1: a key is written once in a mapping: "a"');
      expect(refused('{1: a, "1": b}')).to.match(/^1:8: /);
    });

    it('a mapping or sequence as a key, and ? keys, are refused', () => {
      expect(refused('[a]: b')).to.include('a JSON key is a string');
      expect(refused('? a\n: b\n')).to.match(/^1:1: /);
      expect(refused('{[a]: b}')).to.include('a JSON key is a string');
    });

    it("<< is YAML 1.1's merge key; quoted, it is the string", () => {
      expect(refused('a: &x {b: 1}\nc:\n  <<: *x\n')).to.match(/^3:3: /);
      expect(yaml('"<<": 1')).to.deep.equal(json('{"<<": 1}'));
    });
  });

  describe('anchors and aliases', () => {
    it('an alias is a copy of its node', () => {
      const value = /** @type {Map<string, unknown>} */ (Yaml.decode('a: &s {type: string}\nb: *s\n'));
      expect(ordered(value)).to.deep.equal(json('{"a": {"type": "string"}, "b": {"type": "string"}}'));
      expect(value.get('a')).not.to.equal(value.get('b'));
    });

    it('an alias to an anchor not defined, or not yet complete, is refused', () => {
      expect(refused('a: *nope')).to.match(/^1:4: /);
      expect(refused('&a [*a]')).to.match(/^1:5: /);
    });

    it('aliases copying more than a million nodes are refused', () => {
      const laughs = [1, 2, 3, 4, 5, 6, 7].map((i) => `l${i}: &l${i} [` + Array(10).fill(`*l${i - 1}`).join(', ') + ']').join('\n');
      expect(refused('l0: &l0 [x, x, x, x, x, x, x, x, x, x]\n' + laughs)).to.include('a million');
    });
  });

  describe('tags', () => {
    it("the core schema's tags, and !", () => {
      expect(yaml("[!!str 12, !!int '7', !!float 1, !!bool true, !!null '', ! 12, !!map {}, !!seq []]")).to.deep.equal(['12', 7n, 1, true, null, '12', json('{}'), []]);
    });

    it('%TAG and verbatim tags resolve to them', () => {
      expect(yaml('%TAG !y! tag:yaml.org,2002:\n---\n[!y!str 1, !<tag:yaml.org,2002:int> 2]')).to.deep.equal(['1', 2n]);
    });

    it('any other tag, or a value its tag does not take, is refused', () => {
      expect(refused('a: !!binary aGVsbG8=')).to.match(/^1:4: /);
      expect(refused('a: !local x')).to.include('no JSON value');
      expect(refused('a: !!int abc')).to.match(/^1:4: /);
    });

    it('a scalar with a line break at its end is no number', () => {
      expect(refused('a: !!int |\n  12\n')).to.equal('1:4: the tag !!int does not take "12\\n"');
      expect(refused('a: !!int "12\\n"')).to.equal('1:4: the tag !!int does not take "12\\n"');
      expect(refused('a: !!int "0x1F\\n"')).to.equal('1:4: the tag !!int does not take "0x1F\\n"');
      expect(refused('a: !!float "1.5\\n"')).to.equal('1:4: the tag !!float does not take "1.5\\n"');
      expect(refused('a: !!float ".inf\\n"')).to.equal('1:4: the tag !!float does not take ".inf\\n"');
    });

    it('!!float refuses an integer too large for a float', () => {
      const big = '1' + '0'.repeat(400);
      expect(refused(`a: !!float ${big}`)).to.equal(`1:4: ${big} is too large for a float`);
      expect(yaml(`a: ${big}`)).to.deep.equal(json(`{"a": ${big}}`));
    });
  });

  describe('documents', () => {
    it('one document, with its markers and a %YAML 1.2 directive', () => {
      expect(yaml('%YAML 1.2\n---\na: 1\n...\n')).to.deep.equal(json('{"a": 1}'));
    });

    it('decode refuses a second document; decodeAll reads them all', () => {
      expect(refused('a: 1\n---\nb: 2\n')).to.match(/^2:1: /);
      expect(ordered(Yaml.decodeAll('a: 1\n---\nb: 2\n'))).to.deep.equal([json('{"a": 1}'), json('{"b": 2}')]);
    });

    it('nothing at all is no document', () => {
      expect(refused('# only a comment\n')).to.include('no document');
    });

    it('%YAML 1.1 is refused: it resolves differently', () => {
      expect(refused('%YAML 1.1\n---\na: yes\n')).to.match(/^1:1: /);
    });

    it('a tab in indentation is refused', () => {
      expect(refused('a:\n\tb: 1\n')).to.match(/^2:1: /);
    });

    // Node's own: text is a string, or bytes that must be UTF-8, as the
    // reference's binaries must.
    it('reads bytes as UTF-8 text, and refuses bytes that are not', () => {
      expect(ordered(Yaml.decode(new TextEncoder().encode('a: é\n')))).to.deep.equal({ map: [['a', 'é']] });
      expect(refused(/** @type {any} */ (new Uint8Array([0x61, 0x3a, 0x20, 0xff])))).to.equal('1:1: not UTF-8 text');
    });

    it('counts a column in characters, from 1', () => {
      expect(refused('é: 1\né: 2\n')).to.equal('2:1: a key is written once in a mapping: "é"');
      expect(refused('[é, *x]')).to.equal('1:5: an alias to an anchor not defined: *x');
    });
  });

  describe('the JSON-Schema-Test-Suite', () => {
    const ROOT = join(FIXTURES, 'json-schema-test-suite');
    if (!existsSync(ROOT)) {
      it(`is skipped: the reference's suite is not at ${ROOT}`);
      return;
    }

    /** @param {() => unknown} fn */
    const outcome = (fn) => {
      try {
        return { ok: ordered(fn()) };
      } catch (err) {
        return { error: /** @type {Error} */ (err).message };
      }
    };

    it('every file reads as YAML to what it reads as JSON', function () {
      this.timeout(120_000);
      const files = /** @type {string[]} */ (readdirSync(ROOT, { recursive: true }))
        .filter((f) => f.endsWith('.json'))
        .map((f) => join(ROOT, f));
      const different = files.filter((file) => {
        const text = readFileSync(file, 'utf8');
        const read = outcome(() => Yaml.decode(text));
        return !('ok' in read) || JSON.stringify(read, big) !== JSON.stringify(outcome(() => JsonSchema.decodeJson(text)), big);
      });
      expect(files.length).to.be.above(100);
      expect(different).to.deep.equal([]);
    });
  });

  describe('generated values', () => {
    it('written as block YAML, read back the same', () => {
      fc.assert(
        fc.property(jsonValue, (value) => {
          const text = block(value, 0);
          expect(ordered(Yaml.decode(text)), text).to.deep.equal(ordered(asRead(value)));
        }),
        { numRuns: 300 }
      );
    });

    it('any text is read or refused, never thrown on', () => {
      fc.assert(
        fc.property(yamlIsh, (text) => {
          try {
            Yaml.decodeAll(text);
          } catch (err) {
            if (!(err instanceof Yaml.YamlError)) throw new Error(`${JSON.stringify(text)}: ${err}`);
          }
        }),
        { numRuns: 1000 }
      );
    });
  });

  describe('JSON Schema in YAML', () => {
    const SCHEMA_YAML = [
      'title: Order',
      'type: object',
      'required: [id]',
      'properties:',
      '  id: {type: integer, minimum: 1}',
      '  note:',
      '    type: string',
      '    description: >',
      '      Whatever the buyer',
      '      wrote.',
      ''
    ].join('\n');
    const SCHEMA_JSON =
      '{"title": "Order", "type": "object", "required": ["id"], "properties": {"id": {"type": "integer", "minimum": 1}, "note": {"type": "string", "description": "Whatever the buyer wrote.\\n"}}}';

    /** @param {[string, string] | Array<[string, string]>} sources */
    const convert = (sources) => {
      const { document, inexact } = JsonSchema.toDxns(sources);
      return { text: encode(document, { pretty: true }), inexact };
    };

    it('converts as the same schema in JSON', () => {
      expect(convert(['order.yaml', SCHEMA_YAML])).to.deep.equal(convert(['order.json', SCHEMA_JSON]));
    });

    it('a YAML error names the file, the line and the column', () => {
      expect(() => JsonSchema.toDxns(['bad.yml', 'a: 1\na: 2\n'])).to.throw(JsonSchema.JsonSchemaError, /^bad\.yml:2:1: a key is written once in a mapping: "a"$/);
    });

    it('a $ref may point from YAML to JSON', () => {
      const { text } = convert([
        ['root.yaml', 'properties:\n  m: {$ref: money.json}\n'],
        ['money.json', '{"type": "number"}']
      ]);
      expect(text).to.include('m?: money');
    });

    it('dextrin from-json-schema reads .yaml, and finds it under --schemas', () => {
      const dir = mkdtempSync(join(tmpdir(), 'dextrin-yaml-'));
      try {
        mkdirSync(join(dir, 'defs'));
        writeFileSync(join(dir, 'root.yaml'), 'properties:\n  m: {$ref: defs/money.yml}\n');
        writeFileSync(join(dir, 'defs/money.yml'), 'type: number\n');
        const out = join(dir, 'out.dxns');
        const result = spawnSync(process.execPath, [CLI, 'from-json-schema', join(dir, 'root.yaml'), '--schemas', join(dir, 'defs'), '--out', out], { encoding: 'utf8' });
        expect(result.status, result.stderr).to.equal(0);
        expect(readFileSync(out, 'utf8')).to.include('m?: money');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });
});

/** `JSON.stringify` with bigints. @param {string} _k @param {unknown} v */
function big(_k, v) {
  return typeof v === 'bigint' ? `${v}n` : v;
}

// ---- generated values ------------------------------------------------------------

/**
 * A generated value: `null`, a boolean, an integer (`bigint`), a float, a
 * string, a list, or `{pairs: [[key, value], ...]}` for a mapping.
 * @typedef {null | boolean | bigint | number | string | Gen[] | {pairs: Array<[string, Gen]>}} Gen
 */

const scalarValue = fc.oneof(
  fc.constant(null),
  fc.boolean(),
  fc.bigInt({ min: -(2n ** 70n), max: 2n ** 70n }),
  fc.double({ noNaN: true, noDefaultInfinity: true }),
  fc.string({ unit: "binary", maxLength: 12 }),
  fc.constantFrom('true', 'null', '12', '1.5', 'a: b', '- x', '#c', ' pad ', 'a\nb\n', 'x\n\n')
);

/** @type {fc.Arbitrary<Gen>} */
const jsonValue = fc.letrec((tie) => ({
  value: fc.oneof({ depthSize: 'small', withCrossShrink: true }, scalarValue, tie('list'), tie('pairs')),
  list: fc.array(tie('value'), { maxLength: 4 }),
  pairs: fc
    .uniqueArray(fc.tuple(fc.stringMatching(/^[A-Za-z0-9]{1,6}$/), tie('value')), { selector: (p) => p[0], maxLength: 4 })
    .map((pairs) => ({ pairs }))
})).value;

// Text made of YAML's own pieces, so that most of it gets past the first
// character: tags, block and flow indicators, numbers at their limits,
// escapes, directives, and line breaks where they hurt (as the
// reference's yaml_ish).
const BIG = '1' + '0'.repeat(400);
const PIECES = [
  ...['!!int', '!!float', '!!bool', '!!null', '!!str', '!!map', '!!seq', '!', '!<tag:yaml.org,2002:int>', '&a', '*a'],
  ...['- ', ': ', '? ', ' ', '  ', '\n', '\t', '\r\n', '|', '|-', '|+', '>', '>2', '"', "'", '[', ']', '{', '}', ',', '#'],
  ...['%YAML 1.2\n', '%TAG !y! tag:yaml.org,2002:\n', '---\n', '...\n', '\\u', '\\x', '\\U', '\\uD800', '\\'],
  ...['12', '-0', '0o17', '0x', '0xfF', '1.', '.5', '1e400', '-1e-400', '.inf', '.nan', 'null', 'true', '~', BIG, '\u00e9', '\uFEFF']
];

// A tag on a number-like scalar in each style, its text ending where a
// conversion is likeliest to choke: a line break, an escape, a limit (as
// the reference's tagged_scalar).
const taggedScalar = fc
  .tuple(
    fc.constantFrom('!!int', '!!float', '!!bool', '!!null', '!!str'),
    fc.constantFrom('12', '-0', '0o17', '0x1F', '1.5', '1e3', '1e400', '.inf', '.nan', 'true', 'null', BIG, '0x' + 'f'.repeat(300)),
    fc.constantFrom('', ' ', '\n', '\n\n'),
    fc.constantFrom('plain', 'single', 'double', 'literal', 'folded')
  )
  .map(([tag, number, ending, style]) => {
    if (style === 'plain') return `${tag} ${number}${ending}`;
    if (style === 'single') return `${tag} '${number}${ending}'`;
    if (style === 'double') return `${tag} "${number}${ending.replaceAll('\n', '\\n')}"`;
    if (style === 'literal') return `${tag} |+\n  ${number}${ending}`;
    return `${tag} >\n  ${number}${ending}`;
  });

const yamlIsh = fc
  .array(fc.oneof(fc.oneof(fc.string({ unit: 'grapheme', maxLength: 4 }), fc.constantFrom(...PIECES)), taggedScalar), { maxLength: 24 })
  .map((parts) => parts.join(''));

/** The value the reader answers: a mapping a `Map`. @param {Gen} value @returns {unknown} */
function asRead(value) {
  if (Array.isArray(value)) return value.map(asRead);
  if (value !== null && typeof value === 'object') return new Map(value.pairs.map(([k, v]) => [k, asRead(v)]));
  return value;
}

// Block YAML, as a person would write it: plain where it can be, quoted
// where it must, a literal block for text with line breaks.
/** @param {Gen} value @param {number} indent @returns {string} */
function block(value, indent) {
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]\n';
    return value.map((v) => pad(indent) + '-' + nested(v, indent)).join('');
  }
  if (value !== null && typeof value === 'object') {
    if (value.pairs.length === 0) return '{}\n';
    return value.pairs.map(([k, v]) => pad(indent) + scalar(k) + ':' + nested(v, indent)).join('');
  }
  return scalarBlock(value, indent) ?? scalar(value) + '\n';
}

/** @param {Gen} v @param {number} indent */
function nested(v, indent) {
  if (Array.isArray(v) && v.length > 0) return '\n' + block(v, indent + 2);
  if (v !== null && typeof v === 'object' && !Array.isArray(v) && v.pairs.length > 0) return '\n' + block(v, indent + 2);
  return ' ' + block(v, indent + 2);
}

/** @param {number} n */
function pad(n) {
  return ' '.repeat(n);
}

/** @param {Gen} s @param {number} indent @returns {string | null} */
function scalarBlock(s, indent) {
  if (typeof s !== 'string') return null;
  if (!(s.includes('\n') && /^[a-z]/.test(s) && !/[ \t]\n|[ \t]$|[\r\x00-\x08]/.test(s))) return null;
  const chomp = !s.endsWith('\n') ? '-' : s.endsWith('\n\n') ? '+' : '';
  const lines = s.split('\n');
  const body = chomp === '-' ? lines : lines.slice(0, -1);
  return '|' + chomp + '\n' + body.map((l) => (l === '' ? '\n' : pad(indent) + l + '\n')).join('');
}

/** @param {Gen} s @returns {string} */
function scalar(s) {
  if (s === null) return 'null';
  if (typeof s === 'boolean' || typeof s === 'bigint') return String(s);
  if (typeof s === 'number') return Object.is(s, -0) ? '-0.0' : Number.isInteger(s) && !String(s).includes('e') ? `${s}.0` : String(s);
  if (typeof s === 'string' && /^[A-Za-z_][A-Za-z0-9_ ]*[A-Za-z0-9_]$/.test(s) && !/^(null|Null|NULL|true|True|TRUE|false|False|FALSE)$/.test(s)) return s;
  return JSON.stringify(s);
}
