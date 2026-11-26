'use strict';

/**
 * @fileoverview A YAML 1.2 reader with the core schema (T675, dextrin's
 * design/yaml.md), for JSON Schema written in YAML. Mirrors
 * `Dextrin.Convert.Yaml`.
 *
 * It answers the value the same document would have as JSON, in the
 * shape `JsonSchema.decodeJson` answers: a mapping is a `Map` with
 * string keys in the order written, a sequence an `Array`, an integer a
 * `bigint`, a float a `number`, and strings, booleans and `null`.
 *
 * It reads block and flow collections, every scalar style, comments,
 * `---`/`...`, the `%YAML 1.2` and `%TAG` directives, anchors and aliases
 * (an alias is a copy of its node), and the core schema's tags. It
 * refuses what JSON cannot say: a collection or alias as a key, any other
 * tag, `.inf` and `.nan`, YAML 1.1's `<<` merge key; and every error YAML
 * defines. An error is a `YamlError` whose message is
 * `"LINE:COLUMN: message"`, both counted from 1, the column in characters
 * as a person counts them.
 *
 * It is hand-written, as Dextrin's other readers are, and depends on
 * nothing (dextrin's design/yaml.md, "Decisions").
 *
 * **How it is written.** It follows the reference function for function:
 * a reading position (`St`) is a value, never changed in place, so a
 * look ahead is a position thrown away, as the reference's is. Positions
 * count UTF-16 code units, where the reference counts bytes; both stop
 * only at ASCII characters, so each lands on the same character. The
 * reference's loops are recursion; here, where one runs once per
 * character, line or entry, it is a loop, so a long document cannot
 * exhaust the stack.
 */

/** A refusal of YAML text: `"LINE:COLUMN: message"`. */
class YamlError extends Error {
  /** @param {string} message @param {number} line @param {number} column */
  constructor(message, line, column) {
    super(message);
    this.name = 'YamlError';
    /** The line the refusal is at, from 1. */
    this.line = line;
    /** The column the refusal is at, in characters, from 1. */
    this.column = column;
  }
}

/**
 * What the reader answers for one document.
 * (A sequence's items and a mapping's values are `YamlValue`s too; `any`
 * only because a JSDoc type cannot name itself.)
 * @typedef {null | boolean | bigint | number | string | any[] | Map<string, any>} YamlValue
 */

/**
 * A reading position, and what is known at it: the lines, the anchors
 * defined so far, the tag handles, the `%YAML` version, and how many
 * nodes aliases may still copy.
 * @typedef {{lines: string[], count: number, li: number, col: number, anchors: Map<string, Anchor>, handles: Map<string, string>, version: string | null, budget: number}} St
 */

/** @typedef {typeof PENDING | {value: YamlValue, size: number}} Anchor */

/**
 * A node read, before its tag is applied: a scalar's text, its style and
 * where it was; a collection's or an alias's value; or nothing.
 * @typedef {{scalar: string, style: 'plain' | 'quoted' | 'block', at: St} | {value: YamlValue} | typeof EMPTY} Raw
 */

/** @typedef {{core: string} | typeof NONSPECIFIC} Tag */
/** @typedef {{anchor?: string, tag?: [Tag, St] | null}} Props */

/** An anchor whose node is still being read: an alias to it is a cycle. */
const PENDING = Symbol('pending');
/** A node with no content. */
const EMPTY = Symbol('empty');
/** The tag `!`. */
const NONSPECIFIC = Symbol('nonspecific');

/** What `peek` answers at the end of a line: no line holds a line break. */
const EOL = '\n';
/** What `peek` answers past the last line. */
const EOF = '';

// Aliases may copy this many nodes in all, so a few lines cannot stand
// for more nodes than memory holds ("billion laughs").
const MAX_ALIAS_NODES = 1_000_000;

const CORE = 'tag:yaml.org,2002:';
const HANDLES = new Map([
  ['!', '!'],
  ['!!', CORE]
]);
const CORE_KINDS = new Set(['str', 'int', 'float', 'bool', 'null', 'map', 'seq']);

const FLOW_INDICATORS = new Set([',', '[', ']', '{', '}']);
const NOT_PLAIN_START = new Set('-?:,[]{}#&*!|>\'"%@`');

const UTF8_STRICT = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/**
 * Reads `text` as one YAML document. `text` is a string, or bytes that
 * must be UTF-8.
 *
 * Throws a `YamlError`, `"LINE:COLUMN: message"`, for text that is not
 * YAML, that holds no document or more than one, or that says something
 * JSON cannot.
 *
 * @example
 * Yaml.decode('b: 1\na: [x, 2.5]\n')
 * // => Map { 'b' => 1n, 'a' => ['x', 2.5] }
 *
 * @param {string | Uint8Array} text
 * @returns {YamlValue}
 */
function decode(text) {
  const docs = read(text, 1);
  if (docs.length === 0) throw new YamlError('1:1: no document: the text holds only comments and blank lines', 1, 1);
  return docs[0];
}

/**
 * Reads every document in `text`, in order. Throws a `YamlError` as
 * `decode` does.
 * @param {string | Uint8Array} text
 * @returns {YamlValue[]}
 */
function decodeAll(text) {
  return read(text, Infinity);
}

// ---- the stream ------------------------------------------------------------

/** A refusal at a position, thrown inside the reader. */
class Fail {
  /** @param {number} li @param {number} col @param {string} why */
  constructor(li, col, why) {
    this.li = li;
    this.col = col;
    this.why = why;
  }
}

/** @param {St} st @param {string} why @returns {never} */
function fail(st, why) {
  throw new Fail(st.li, st.col, why);
}

/** @param {string | Uint8Array} input @param {number} max @returns {YamlValue[]} */
function read(input, max) {
  /** @type {string} */
  let text;
  if (typeof input === 'string') {
    if (!wellFormed(input)) throw new YamlError('1:1: not UTF-8 text', 1, 1);
    text = input;
  } else {
    try {
      text = UTF8_STRICT.decode(input);
    } catch {
      throw new YamlError('1:1: not UTF-8 text', 1, 1);
    }
  }
  if (text.startsWith('\uFEFF')) text = text.slice(1);
  const lines = text.split('\n').map((l) => l.replace(/\r+$/, ''));
  // The text after the last line break is no line when it is empty: a
  // block scalar kept with + would count it.
  if (lines[lines.length - 1] === '') lines.pop();

  /** @type {St} */
  const st = { lines, count: lines.length, li: 0, col: 0, anchors: new Map(), handles: HANDLES, version: null, budget: MAX_ALIAS_NODES };
  try {
    return stream(st, max);
  } catch (err) {
    if (!(err instanceof Fail)) throw err;
    const column = columnOf(lines, err.li, err.col);
    throw new YamlError(`${err.li + 1}:${column}: ${err.why}`, err.li + 1, column);
  }
}

/** Whether a string has no lone surrogate, so it is text UTF-8 can hold. @param {string} s */
function wellFormed(s) {
  return !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);
}

const GRAPHEMES = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

// The column a person counts: characters (grapheme clusters, as the
// reference's `String.length`), not code units, from 1.
/** @param {string[]} lines @param {number} li @param {number} col */
function columnOf(lines, li, col) {
  if (lines.length === 0) return 1;
  const line = lines[Math.min(li, lines.length - 1)];
  const before = line.slice(0, Math.min(col, line.length));
  let n = 0;
  if (GRAPHEMES) for (const _ of GRAPHEMES.segment(before)) n += 1;
  else n = Array.from(before).length;
  return n + 1;
}

// Documents, one after the other. Directives come before a `---`; a
// document ends at `...`, at the next `---`, or at the end.
/** @param {St} st @param {number} max @returns {YamlValue[]} */
function stream(st, max) {
  /** @type {YamlValue[]} */
  const docs = [];
  for (;;) {
    st = skipSpace(st);
    if (eof(st)) return docs;
    if (marker(st, '...')) {
      st = afterEndMarker(st);
      continue;
    }
    const start = st;
    /** @type {boolean} */
    let seen;
    [st, seen] = directives({ ...st, handles: HANDLES, version: null });
    let explicit = false;
    if (marker(st, '---')) {
      st = { ...st, col: 3 };
      explicit = true;
    } else if (seen) {
      fail(st, 'a directive needs a --- line after it');
    }
    if (docs.length === max) fail(start, 'a second document: one file is one schema (decodeAll reads several)');
    /** @type {YamlValue} */
    let value;
    [value, st] = node(st, -1, explicit ? 'doc' : 'none');
    st = skipSpace(st);
    docs.push(value);
    if (eof(st)) return docs;
    if (marker(st, '...')) {
      st = afterEndMarker(st);
      continue;
    }
    if (marker(st, '---')) continue;
    fail(st, "more content after the document's value");
  }
}

/** @param {St} st @returns {St} */
function afterEndMarker(st) {
  st = skipInline({ ...st, col: 3 });
  const c = peek(st);
  if (c === EOL) return nextLine(st);
  if (c === EOF) return st;
  if (c === '#') return nextLine(st);
  return fail(st, 'only a comment may follow ... on its line');
}

/** @param {St} st @returns {[St, boolean]} */
function directives(st) {
  let seen = false;
  while (!eof(st) && st.col === 0 && peek(st) === '%') {
    const words = line(st)
      .replace(/[ \t]+#[^\n]*$/, '')
      .split(/[ \t]/)
      .filter((w) => w !== '');
    st = directive(st, words);
    st = skipSpace(nextLine(st));
    seen = true;
  }
  return [st, seen];
}

/** @param {St} st @param {string[]} words @returns {St} */
function directive(st, words) {
  const [word, ...args] = words;
  if (word === '%YAML') {
    if (st.version) fail(st, 'a second %YAML directive');
    if (args.length !== 1) return fail(st, '%YAML takes one version, as in %YAML 1.2');
    const [version] = args;
    const m = /^1\.([0-9]+)$/.exec(version);
    if (m === null) return fail(st, `%YAML ${version}: this reader reads YAML 1.2`);
    if (m[1].length > 1 || m[1] >= '2') return { ...st, version };
    return fail(st, `YAML ${version} resolves yes, on and octals differently: this reader reads YAML 1.2`);
  }
  if (word === '%TAG') {
    if (args.length !== 2) return fail(st, '%TAG takes a handle and a prefix, as in %TAG !e! tag:example.com,2000:');
    const [handle, prefix] = args;
    if (!/^!([0-9A-Za-z-]*!)?$/.test(handle)) fail(st, `${handle} is no tag handle: !, !! or !name!`);
    if (st.handles.get(handle) !== HANDLES.get(handle)) fail(st, `a second %TAG directive for ${handle}`);
    return { ...st, handles: new Map(st.handles).set(handle, prefix) };
  }
  // Reserved directives are ignored, as YAML says.
  return st;
}

// ---- block nodes -----------------------------------------------------------

// A node whose parent is indented `n`, after `ctx`: `none` (it starts a
// line), `doc` (after `---`), `key` (after `key:`) or `seq` (after `- `).
// A node on a later line must be indented more than its parent, but a
// mapping's value may be a sequence at the key's column.
/** @param {St} st @param {number} n @param {'none' | 'doc' | 'key' | 'seq'} ctx @returns {[YamlValue, St]} */
function node(st, n, ctx) {
  st = skipSpace(st);
  if (ended(st)) return [null, st];
  if (fresh(st)) {
    if (st.col > n) return content(st, n, ctx, 'fresh');
    if (st.col === n && ctx === 'key' && dash(st)) {
      noTab(st);
      return blockSeq(st, n);
    }
    return [null, st];
  }
  return content(st, n, ctx, 'inline');
}

// What a block mapping or sequence may start: everything at the start of
// a line and after `- `; only a scalar or a flow collection after `key:`,
// `---`, or properties on the same line.
/** @param {St} st @param {number} n @param {string} ctx @param {'fresh' | 'inline'} where @returns {[YamlValue, St]} */
function content(st, n, ctx, where) {
  const start = st;
  /** @type {Props} */
  let p;
  [p, st] = props(st, false);
  const open = where === 'fresh' || ctx === 'seq';
  if (isEmpty(p)) return dispatch(st, n, open ? 'all' : 'scalar', null);
  [p, st] = moreProps(p, skipSpace(st), n);
  if (ended(st)) return withProps(st, p, (s) => [EMPTY, s]);
  if (fresh(st) && (st.col > n || (st.col === n && ctx === 'key' && dash(st)))) {
    noAlias(st);
    return withProps(st, p, (s) => raw(s, n, 'all'));
  }
  if (fresh(st)) return withProps(st, p, (s) => [EMPTY, s]);
  // The properties are the first key's: `&a key: value`.
  if (open && implicitKey(st, n)) return blockMapping(start, start.col);
  noAlias(st);
  return withProps(st, p, (s) => raw(s, n, 'scalar'));
}

/** @param {Props} p */
function isEmpty(p) {
  return !('anchor' in p) && !('tag' in p);
}

// Properties may take several lines before their node: `&anchor` on one,
// `!!str` on the next. Those that start a line with a key after them are
// the key's.
/** @param {Props} p @param {St} st @param {number} n @returns {[Props, St]} */
function moreProps(p, st, n) {
  while (!ended(st) && fresh(st) && st.col > n && (peek(st) === '&' || peek(st) === '!') && !keyWithProps(st, n)) {
    const [more, afterProps] = props(st, false);
    if ('anchor' in more && 'anchor' in p) fail(st, 'a node has one anchor');
    if ('tag' in more && 'tag' in p) fail(st, 'a node has one tag');
    p = { ...p, ...more };
    st = skipSpace(afterProps);
  }
  return [p, st];
}

/** @param {St} st @param {number} n */
function keyWithProps(st, n) {
  const [, afterProps] = props(st, false);
  const ahead = skipInline(afterProps);
  const c = peek(ahead);
  return c !== EOL && c !== EOF && implicitKey(ahead, n);
}

/** @param {St} st */
function noAlias(st) {
  if (peek(st) === '*') {
    const [, afterName] = name(advance(st, 1), true);
    if (keyFollows(afterName)) fail(st, 'an alias as a key: a JSON key is a string');
    fail(st, 'an alias has no anchor or tag of its own');
  }
}

/** @param {St} st @param {number} n @param {'all' | 'scalar'} allow @param {null} tag @returns {[YamlValue, St]} */
function dispatch(st, n, allow, tag) {
  return withProps(st, { tag }, (s) => raw(s, n, allow));
}

// The node at `st`, before its tag is applied.
/** @param {St} st @param {number} n @param {'all' | 'scalar'} allow @returns {[Raw, St]} */
function raw(st, n, allow) {
  const c = peek(st);
  switch (c) {
    case '&':
    case '!':
      // Only a key's properties are left here (moreProps).
      if (allow === 'all' && keyWithProps(st, n)) return mappingHere(st, allow);
      return fail(st, 'a block mapping cannot start on this line: put it on the next one');
    case '-':
      return dash(st) ? seqHere(st, allow) : plainNode(st, n, allow);
    case '|':
    case '>':
      return blockScalar(st, n);
    case '[':
    case '{': {
      const [v, afterFlow] = flow(st, n);
      if (keyFollows(afterFlow)) fail(st, COMPLEX_KEY);
      return [{ value: v }, afterFlow];
    }
    case '*': {
      const [v, afterAlias] = readAlias(st);
      if (keyFollows(afterAlias)) fail(st, 'an alias as a key: a JSON key is a string');
      return [{ value: v }, afterAlias];
    }
    case '?':
      if (indicator(st)) fail(st, EXPLICIT_KEY);
      return plainNode(st, n, allow);
    case '"':
    case "'": {
      const [text, afterQuote] = quoted(st, n);
      if (keyFollows(afterQuote)) return mappingHere(st, allow);
      return [{ scalar: text, style: 'quoted', at: st }, afterQuote];
    }
    default:
      return plainNode(st, n, allow);
  }
}

/** @param {St} st @param {'all' | 'scalar'} allow @returns {[Raw, St]} */
function seqHere(st, allow) {
  if (allow !== 'all') return fail(st, 'a block sequence cannot start on this line: put it on the next one');
  if (fresh(st)) noTab(st);
  else noTabBefore(st);
  const [v, after] = blockSeq(st, st.col);
  return [{ value: v }, after];
}

/** @param {St} st @param {'all' | 'scalar'} allow @returns {[Raw, St]} */
function mappingHere(st, allow) {
  if (allow !== 'all') return fail(st, 'a block mapping cannot start on this line: put it on the next one');
  if (fresh(st)) noTab(st);
  else noTabBefore(st);
  const [v, after] = blockMapping(st, st.col);
  return [{ value: v }, after];
}

/** @param {St} st @param {number} n @param {'all' | 'scalar'} allow @returns {[Raw, St]} */
function plainNode(st, n, allow) {
  plainStart(st, false);
  if (scan(line(st), st.col, false)[1] === 'colon') return mappingHere(st, allow);
  const [text, afterPlain] = plain(st, n, false);
  return [{ scalar: text, style: 'plain', at: st }, afterPlain];
}

// Whether a key starts at `st` on this line: a scalar and `:`.
/** @param {St} st @param {number} n @returns {boolean} */
function implicitKey(st, n) {
  const c = peek(st);
  if (c === '"' || c === "'") return keyFollows(quoted(st, n)[1]);
  if (['[', '{', '*', '|', '>', '&', '!', EOL, EOF].includes(c)) return false;
  return scan(line(st), st.col, false)[1] === 'colon';
}

/** @param {St} st @param {number} m @returns {[Map<string, YamlValue>, St]} */
function blockMapping(st, m) {
  /** @type {Map<string, YamlValue>} */
  const map = new Map();
  for (;;) {
    const [key, at, afterKey] = blockKey(st, m);
    if (map.has(key)) fail(at, `a key is written once in a mapping: ${inspect(key)}`);
    /** @type {YamlValue} */
    let value;
    [value, st] = node(afterKey, m, 'key');
    map.set(key, value);
    st = skipSpace(st);
    if (ended(st)) return [map, st];
    if (!fresh(st)) fail(st, 'more on this line after the value');
    if (st.col === m) {
      noTab(st);
      continue;
    }
    if (st.col < m) return [map, st];
    fail(st, 'this line is indented more than the keys of its mapping');
  }
}

// A block mapping's key: properties, then a scalar on one line, then `:`.
// Answers the key, where it was, and the position after `:`.
/** @param {St} st @param {number} m @returns {[string, St, St]} */
function blockKey(st, m) {
  /** @type {Props} */
  let p;
  [p, st] = props(st, false);
  st = skipInline(st);
  const at = st;
  /** @type {Raw} */
  let nodeRead;
  const c = peek(st);
  if (c === '"' || c === "'") {
    const [text, afterQuote] = quoted(st, m);
    if (afterQuote.li !== st.li) fail(st, 'a key fits on one line');
    nodeRead = { scalar: text, style: 'quoted', at: st };
    st = afterQuote;
  } else if (c === '[' || c === '{') {
    return fail(st, COMPLEX_KEY);
  } else if (c === '*') {
    return fail(st, 'an alias as a key: a JSON key is a string');
  } else if (c === EOL || c === EOF) {
    return fail(st, 'a key fits on one line with its properties');
  } else {
    if (c === '?' && indicator(st)) fail(st, EXPLICIT_KEY);
    plainStart(st, false);
    const [e, why] = scan(line(st), st.col, false);
    if (why !== 'colon') fail(st, 'a key needs a : after it');
    nodeRead = { scalar: slice(st, e), style: 'plain', at: st };
    st = { ...st, col: e };
  }
  const key = keyOf(nodeRead, at);
  const read = nodeRead;
  [, st] = withProps(st, p, (s) => [read, s]);
  st = skipInline(st);
  if (peek(st) === ':' && indicator(st)) return [key, at, advance(st, 1)];
  return fail(st, 'a key needs a : after it, and a space after the :');
}

/** @param {Raw} raw @param {St} at @returns {string} */
function keyOf(raw, at) {
  if (raw === EMPTY) return '';
  if ('scalar' in raw) {
    if (raw.scalar === '<<' && raw.style === 'plain') fail(at, `<< is YAML 1.1's merge key, which YAML 1.2 does not have: quote it to mean the string "<<"`);
    return raw.scalar;
  }
  /* c8 ignore next */
  throw new TypeError('a key is a scalar');
}

/** @param {St} st @param {number} m @returns {[YamlValue[], St]} */
function blockSeq(st, m) {
  /** @type {YamlValue[]} */
  const items = [];
  for (;;) {
    /** @type {YamlValue} */
    let value;
    [value, st] = node(advance(st, 1), m, 'seq');
    items.push(value);
    st = skipSpace(st);
    if (ended(st)) return [items, st];
    if (!fresh(st)) fail(st, 'more on this line after the entry');
    if (st.col === m && dash(st)) {
      noTab(st);
      continue;
    }
    if (st.col <= m) return [items, st];
    fail(st, 'this line is indented more than the entries of its sequence');
  }
}

// ---- properties, anchors and aliases ---------------------------------------

// An anchor and a tag, in either order, each at most once.
/** @param {St} st @param {boolean} flow @param {Props} [acc] @returns {[Props, St]} */
function props(st, flow, acc = {}) {
  const c = peek(st);
  if (c === '&') {
    if ('anchor' in acc) fail(st, 'a node has one anchor');
    const [anchor, afterName] = name(advance(st, 1), flow);
    if (anchor === '') fail(st, 'an anchor needs a name');
    return nextProp(afterName, flow, { ...acc, anchor });
  }
  if (c === '!') {
    if ('tag' in acc) fail(st, 'a node has one tag');
    const [t, afterTag] = tag(st, flow);
    return nextProp(afterTag, flow, { ...acc, tag: [t, st] });
  }
  return [acc, st];
}

/** @param {St} st @param {boolean} flow @param {Props} acc @returns {[Props, St]} */
function nextProp(st, flow, acc) {
  const c = peek(st);
  if (c === ' ' || c === '\t') {
    const ahead = skipInline(st);
    const d = peek(ahead);
    return d === '&' || d === '!' ? props(ahead, flow, acc) : [acc, st];
  }
  if (c === EOL || c === EOF) return [acc, st];
  if (flow && (c === ',' || c === ']' || c === '}')) return [acc, st];
  return fail(st, 'a space after an anchor or a tag');
}

/** @param {St} st @param {boolean} flow @returns {[string, St]} */
function name(st, flow) {
  const e = nameEnd(line(st), st.col, flow);
  return [slice(st, e), { ...st, col: e }];
}

/** @param {string} text @param {number} i @param {boolean} flow */
function nameEnd(text, i, flow) {
  while (i < text.length) {
    const c = text[i];
    if (c === ' ' || c === '\t') return i;
    if (flow && FLOW_INDICATORS.has(c)) return i;
    i += 1;
  }
  return i;
}

// Registers the node's anchor (pending while the node is read, so an
// alias inside it is a cycle) and applies its tag.
/** @param {St} st @param {Props} p @param {(st: St) => [Raw, St]} fun @returns {[YamlValue, St]} */
function withProps(st, p, fun) {
  const anchor = p.anchor;
  if (anchor !== undefined) st = { ...st, anchors: new Map(st.anchors).set(anchor, PENDING) };
  /** @type {Raw} */
  let rawNode;
  [rawNode, st] = fun(st);
  const value = finish(rawNode, p.tag ?? null);
  if (anchor !== undefined) st = { ...st, anchors: new Map(st.anchors).set(anchor, { value, size: size(value) }) };
  return [value, st];
}

/** @param {St} st @returns {[YamlValue, St]} */
function readAlias(st) {
  const [alias, afterName] = name(advance(st, 1), true);
  if (alias === '') fail(st, 'an alias needs a name');
  const anchor = st.anchors.get(alias);
  if (anchor === undefined) return fail(st, `an alias to an anchor not defined: *${alias}`);
  if (anchor === PENDING) return fail(st, `an alias inside the node its anchor names (a cycle): *${alias}`);
  const budget = afterName.budget - anchor.size;
  if (budget < 0) fail(st, 'aliases copying more than a million nodes: the document is too large');
  return [copy(anchor.value), { ...afterName, budget }];
}

/** @param {YamlValue} value @returns {number} */
function size(value) {
  if (value instanceof Map) {
    let n = 1;
    for (const v of value.values()) n += 1 + size(v);
    return n;
  }
  if (Array.isArray(value)) {
    let n = 1;
    for (const v of value) n += size(v);
    return n;
  }
  return 1;
}

// An alias is a copy of its node, never the node itself: the value is a
// tree, as the reference's immutable one is.
/** @param {YamlValue} value @returns {YamlValue} */
function copy(value) {
  if (value instanceof Map) return new Map(Array.from(value, ([k, v]) => [k, copy(v)]));
  if (Array.isArray(value)) return value.map(copy);
  return value;
}

// ---- tags ------------------------------------------------------------------

/** @param {St} st @param {boolean} flow @returns {[Tag, St]} */
function tag(st, flow) {
  const text = line(st);
  const col = st.col;
  if (text.startsWith('!<', col)) {
    const rest = text.slice(col + 2);
    const e = rest.indexOf('>');
    if (e < 0) return fail(st, 'a verbatim tag !<...> is not closed');
    return [resolveTag(rest.slice(0, e), st), { ...st, col: col + 2 + e + 1 }];
  }
  const e = nameEnd(text, col, flow);
  return [tagOf(slice(st, e), st), { ...st, col: e }];
}

/** @param {string} token @param {St} st @returns {Tag} */
function tagOf(token, st) {
  if (token === '!') return NONSPECIFIC;
  const m = /** @type {RegExpExecArray} */ (/^(!(?:[0-9A-Za-z-]*!)?)([\s\S]*)$/.exec(token));
  const [, handle, suffix] = m;
  const prefix = st.handles.get(handle) || fail(st, `the tag handle ${handle} is not defined`);
  if (suffix === '') fail(st, `a tag ${handle} needs a suffix`);
  return resolveTag(prefix + uriDecode(suffix), st);
}

/** @param {string} t @param {St} st @returns {Tag} */
function resolveTag(t, st) {
  if (t.startsWith(CORE) && CORE_KINDS.has(t.slice(CORE.length))) return { core: t.slice(CORE.length) };
  return fail(st, `the tag ${t}: no JSON value means it, and JSON Schema reads none`);
}

// Percent-decoding as the reference's `URI.decode`: `%XX` is that byte; a
// `%` without two hexadecimal digits stays as written.
/** @param {string} s */
function uriDecode(s) {
  if (!s.includes('%')) return s;
  const encoder = new TextEncoder();
  /** @type {number[]} */
  const bytes = [];
  for (let i = 0; i < s.length; ) {
    if (s[i] === '%' && /^[0-9a-fA-F]{2}$/.test(s.slice(i + 1, i + 3))) {
      bytes.push(parseInt(s.slice(i + 1, i + 3), 16));
      i += 3;
    } else {
      const cp = /** @type {number} */ (s.codePointAt(i));
      const ch = String.fromCodePoint(cp);
      bytes.push(...encoder.encode(ch));
      i += ch.length;
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

// A node's value: a plain scalar resolved by the core schema, any other
// scalar a string, and a tag checked against what it tags.
/** @param {Raw} node @param {[Tag, St] | null} t @returns {YamlValue} */
function finish(node, t) {
  if (node === EMPTY) {
    if (t === null) return null;
    return finish({ scalar: '', style: 'plain', at: t[1] }, t);
  }
  if ('value' in node) {
    const v = node.value;
    if (t === null || t[0] === NONSPECIFIC) return v;
    const [{ core: kind }, at] = t;
    if (kind === 'map' && v instanceof Map) return v;
    if (kind === 'seq' && Array.isArray(v)) return v;
    return fail(at, `the tag !!${kind} does not take this collection`);
  }
  const text = node.scalar;
  if (t === null) return node.style === 'plain' ? resolve(text, node.at) : text;
  if (t[0] === NONSPECIFIC) return text;
  const [{ core: kind }, at] = t;
  if (kind === 'str') return text;
  if (kind === 'map' || kind === 'seq') return fail(at, `the tag !!${kind} does not take the scalar ${inspect(text)}`);
  const value = resolve(text, at);
  if (kind === 'int' && typeof value === 'bigint') return value;
  if (kind === 'float' && (typeof value === 'number' || typeof value === 'bigint')) return toFloat(value, text, at);
  if (kind === 'bool' && typeof value === 'boolean') return value;
  if (kind === 'null' && value === null) return null;
  return fail(at, `the tag !!${kind} does not take ${inspect(text)}`);
}

// An integer past the largest float is refused, as a float written that
// large is.
/** @param {number | bigint} v @param {string} text @param {St} at */
function toFloat(v, text, at) {
  const f = Number(v);
  if (!Number.isFinite(f)) return fail(at, `${text} is too large for a float`);
  return f;
}

const NULLS = new Set(['', '~', 'null', 'Null', 'NULL']);
const TRUES = new Set(['true', 'True', 'TRUE']);
const FALSES = new Set(['false', 'False', 'FALSE']);

// YAML 1.2's core schema (10.3.2). Every pattern here ends at the end of
// the text (JavaScript's `$` without the `m` flag, the reference's `\z`),
// so a quoted or block scalar under a tag that ends in a line break is no
// number.
/** @param {string} text @param {St} at @returns {YamlValue} */
function resolve(text, at) {
  if (NULLS.has(text)) return null;
  if (TRUES.has(text)) return true;
  if (FALSES.has(text)) return false;
  if (/^[-+]?[0-9]+$/.test(text)) return BigInt(text);
  if (/^0o[0-7]+$/.test(text)) return BigInt(text);
  if (/^0x[0-9a-fA-F]+$/.test(text)) return BigInt(text);
  if (/^[-+]?(\.[0-9]+|[0-9]+(\.[0-9]*)?)([eE][-+]?[0-9]+)?$/.test(text)) return float(text, at);
  if (/^([-+]?\.(inf|Inf|INF)|\.(nan|NaN|NAN))$/.test(text)) return fail(at, `${text} has no JSON value: JSON has no infinite numbers and no NaN`);
  return text;
}

/** @param {string} text @param {St} at */
function float(text, at) {
  const [, sign, int, frac, exp] = /** @type {RegExpExecArray} */ (/^([-+]?)([0-9]*)\.?([0-9]*)(.*)$/.exec(text));
  const f = Number(`${sign === '-' ? '-' : ''}${int === '' ? '0' : int}.${frac === '' ? '0' : frac}${exp}`);
  if (!Number.isFinite(f)) return fail(at, `${text} is too large for a float`);
  return f;
}

// ---- scalars ---------------------------------------------------------------

/** @param {St} st @param {boolean} flow */
function plainStart(st, flow) {
  const c = peek(st);
  if ((c === '-' || c === '?' || c === ':') && safeNext(st, flow)) return;
  if (NOT_PLAIN_START.has(c)) fail(st, `a plain scalar cannot start with ${c}: quote it`);
}

/** @param {St} st @param {boolean} flow */
function safeNext(st, flow) {
  const c = peek(advance(st, 1));
  if (c === EOL || c === EOF || c === ' ' || c === '\t') return false;
  if (flow && FLOW_INDICATORS.has(c)) return false;
  return true;
}

// A plain scalar, over as many lines as are indented more than `n`: each
// line break between two lines is a space, each empty line a line break.
/** @param {St} st @param {number} n @param {boolean} flow @returns {[string, St]} */
function plain(st, n, flow) {
  const [e, why] = scan(line(st), st.col, flow);
  const text = slice(st, e);
  st = { ...st, col: e };
  if (why !== 'eol') return [text, st];
  const acc = [text];
  for (;;) {
    const next = continuation(st.li + 1, st, n);
    if (next === null) return [acc.join(''), st];
    const [li, col, empties] = next;
    const text2 = st.lines[li];
    const [e2, why2] = scan(text2, col, flow);
    if (e2 === col) return [acc.join(''), st];
    acc.push(empties === 0 ? ' ' : '\n'.repeat(empties), text2.slice(col, e2));
    st = { ...st, li, col: e2 };
    if (why2 !== 'eol') return [acc.join(''), st];
  }
}

// The next line a plain scalar continues on, with the empty lines before
// it: null when the scalar ends.
/** @param {number} li @param {St} st @param {number} n @returns {[number, number, number] | null} */
function continuation(li, st, n) {
  let empties = 0;
  for (; li < st.count; li += 1) {
    const text = st.lines[li];
    const lead = leading(text, 0, ' ');
    const start = leading(text, lead, '\t', ' ') + lead;
    if (start === text.length) {
      empties += 1;
      continue;
    }
    if (markerLine(text)) return null;
    if (lead <= n) return null;
    if (text[start] === '#') return null;
    return [li, start, empties];
  }
  return null;
}

// Where a plain scalar's text ends on `text` from `i`, without the white
// space before the end, and why: `eol`, `colon` (a key), `comment`, or
// `flow` (a flow indicator).
/** @param {string} text @param {number} i @param {boolean} flow @returns {[number, 'eol' | 'colon' | 'comment' | 'flow']} */
function scan(text, i, flow) {
  let last = i;
  for (;;) {
    if (i >= text.length) return [last, 'eol'];
    const c = text[i];
    if (c === ':') {
      if (i + 1 === text.length) return [last, 'colon'];
      const d = text[i + 1];
      if (d === ' ' || d === '\t') return [last, 'colon'];
      if (flow && FLOW_INDICATORS.has(d)) return [last, 'colon'];
    }
    if ((c === ' ' || c === '\t') && text[i + 1] === '#') return [last, 'comment'];
    if (c === ' ' || c === '\t') {
      i += 1;
      continue;
    }
    if (flow && FLOW_INDICATORS.has(c)) return [last, 'flow'];
    i += 1;
    last = i;
  }
}

/** @param {St} st @param {number} n @returns {[string, St]} */
function quoted(st, n) {
  return peek(st) === '"' ? double(advance(st, 1), n, st) : single(advance(st, 1), n, st);
}

// `acc` is the text so far; `ws` the white space not yet known to be
// inside the line (it is dropped at a line break).
/** @param {St} st @param {number} n @param {St} start @returns {[string, St]} */
function double(st, n, start) {
  /** @type {string[]} */
  const acc = [];
  let ws = '';
  for (;;) {
    const c = peek(st);
    if (c === EOF) return fail(start, 'a double-quoted scalar is not closed');
    if (c === EOL) {
      /** @type {number} */
      let empties;
      [empties, st] = fold(st, n, start);
      acc.push(folded(empties));
      ws = '';
    } else if (c === '"') {
      acc.push(ws);
      return [acc.join(''), advance(st, 1)];
    } else if (c === '\\') {
      acc.push(ws);
      ws = '';
      /** @type {string} */
      let piece;
      [piece, st] = escape(advance(st, 1), n, start, st);
      acc.push(piece);
    } else if (c === ' ' || c === '\t') {
      ws += c;
      st = advance(st, 1);
    } else {
      /** @type {string} */
      let ch;
      [ch, st] = char(st);
      acc.push(ws, ch);
      ws = '';
    }
  }
}

/** @type {Map<string, string>} */
const ESCAPES = new Map([
  ['0', '\u0000'],
  ['a', '\u0007'],
  ['b', '\u0008'],
  ['t', '\u0009'],
  ['\t', '\u0009'],
  ['n', '\u000A'],
  ['v', '\u000B'],
  ['f', '\u000C'],
  ['r', '\u000D'],
  ['e', '\u001B'],
  [' ', ' '],
  ['"', '"'],
  ['/', '/'],
  ['\\', '\\'],
  ['N', '\u0085'],
  ['_', '\u00A0'],
  ['L', '\u2028'],
  ['P', '\u2029']
]);

/** @param {St} st @param {number} n @param {St} start @param {St} at @returns {[string, St]} */
function escape(st, n, start, at) {
  const c = peek(st);
  if (c === EOL) {
    // An escaped line break: nothing for it, and the next line's leading
    // white space dropped.
    const [empties, after] = fold(st, n, start);
    return ['\n'.repeat(empties), after];
  }
  if (c === 'x' || c === 'u' || c === 'U') {
    const digits = c === 'x' ? 2 : c === 'u' ? 4 : 8;
    const [code, afterHex] = hex(advance(st, 1), digits, at);
    const [cp, after] = surrogate(code, afterHex, at);
    return [String.fromCodePoint(cp), after];
  }
  const char = ESCAPES.get(c);
  if (char === undefined) {
    const written = String.fromCodePoint(/** @type {number} */ (line(st).codePointAt(st.col)));
    return fail(at, `no such escape in a double-quoted scalar: \\${written}`);
  }
  return [char, advance(st, 1)];
}

/** @param {St} st @param {number} digits @param {St} at @returns {[number, St]} */
function hex(st, digits, at) {
  const text = line(st).slice(st.col, st.col + digits);
  if (text.length === digits && /^[0-9a-fA-F]+$/.test(text)) return [parseInt(text, 16), advance(st, digits)];
  return fail(at, `an escape needs ${digits} hexadecimal digits`);
}

// A UTF-16 surrogate pair written as two \u escapes is one character, as
// JSON reads it; a lone surrogate is no character.
/** @param {number} code @param {St} st @param {St} at @returns {[number, St]} */
function surrogate(code, st, at) {
  if (code >= 0xd800 && code <= 0xdbff) {
    const text = line(st);
    const digits = text.slice(st.col + 2, st.col + 6);
    if (text.startsWith('\\u', st.col) && digits.length === 4 && /^[+-]?[0-9a-fA-F]+$/.test(digits)) {
      const low = parseInt(digits, 16);
      if (low >= 0xdc00 && low <= 0xdfff) return [0x10000 + (code - 0xd800) * 0x400 + (low - 0xdc00), advance(st, 6)];
    }
    return fail(at, 'a lone UTF-16 surrogate is no character');
  }
  if ((code >= 0xdc00 && code <= 0xdfff) || code > 0x10ffff) return fail(at, `${code.toString(16).toUpperCase()} is no character`);
  return [code, st];
}

/** @param {St} st @param {number} n @param {St} start @returns {[string, St]} */
function single(st, n, start) {
  /** @type {string[]} */
  const acc = [];
  let ws = '';
  for (;;) {
    const c = peek(st);
    if (c === EOF) return fail(start, 'a single-quoted scalar is not closed');
    if (c === EOL) {
      /** @type {number} */
      let empties;
      [empties, st] = fold(st, n, start);
      acc.push(folded(empties));
      ws = '';
    } else if (c === "'") {
      if (peek(advance(st, 1)) === "'") {
        acc.push(ws, "'");
        ws = '';
        st = advance(st, 2);
      } else {
        acc.push(ws);
        return [acc.join(''), advance(st, 1)];
      }
    } else if (c === ' ' || c === '\t') {
      ws += c;
      st = advance(st, 1);
    } else {
      /** @type {string} */
      let ch;
      [ch, st] = char(st);
      acc.push(ws, ch);
      ws = '';
    }
  }
}

/** @param {number} empties */
function folded(empties) {
  return empties === 0 ? ' ' : '\n'.repeat(empties);
}

// From the end of a line inside a quoted scalar to the next line with
// text, which must be indented more than `n`: the empty lines between, and
// the position after the next line's leading white space.
/** @param {St} st @param {number} n @param {St} start @returns {[number, St]} */
function fold(st, n, start) {
  let empties = 0;
  for (;;) {
    st = nextLine(st);
    if (eof(st)) return fail(start, 'a quoted scalar is not closed');
    const text = line(st);
    if (markerLine(text)) return fail(st, 'a document marker inside a quoted scalar');
    const lead = leading(text, 0, ' ');
    const first = leading(text, lead, '\t', ' ') + lead;
    if (first === text.length) {
      st = { ...st, col: text.length };
      empties += 1;
      continue;
    }
    if (lead <= n) return fail({ ...st, col: first }, "a quoted scalar's lines are indented more than its parent");
    return [empties, { ...st, col: first }];
  }
}

/** @param {St} st @param {number} n @returns {[Raw, St]} */
function blockScalar(st, n) {
  const [style, chomp, explicit, afterHeader] = header(st);
  st = afterHeader;
  const indent = explicit !== null ? Math.max(n, 0) + explicit : detect(st.li + 1, st, n);
  const [lines, after] = blockLines(st.li + 1, st, indent);
  st = after;
  let trailing = 0;
  while (trailing < lines.length && lines[lines.length - 1 - trailing] === '') trailing += 1;
  const body = lines.slice(0, lines.length - trailing);
  let text = style === 'literal' ? body.join('\n') : foldBlock(body);
  if (body.length === 0) text = chomp === 'keep' ? '\n'.repeat(trailing) : '';
  else if (chomp === 'clip') text += '\n';
  else if (chomp === 'keep') text += '\n' + '\n'.repeat(trailing);
  return [{ scalar: text, style: 'block', at: st }, st];
}

/** @param {St} st @returns {['literal' | 'folded', 'clip' | 'strip' | 'keep', number | null, St]} */
function header(st) {
  const style = peek(st) === '|' ? 'literal' : 'folded';
  /** @type {'clip' | 'strip' | 'keep'} */
  let chomp = 'clip';
  /** @type {number | null} */
  let explicit = null;
  st = advance(st, 1);
  for (;;) {
    const c = peek(st);
    if (c === '-' && chomp === 'clip') chomp = 'strip';
    else if (c === '+' && chomp === 'clip') chomp = 'keep';
    else if (c >= '1' && c <= '9' && c.length === 1 && explicit === null) explicit = c.charCodeAt(0) - 48;
    else break;
    st = advance(st, 1);
  }
  const afterHeader = skipInline(st);
  const c = peek(afterHeader);
  if (c === EOL || c === EOF) return [style, chomp, explicit, afterHeader];
  if (c === '#' && afterHeader.col > st.col) return [style, chomp, explicit, afterHeader];
  return fail(afterHeader, "only a comment may follow a block scalar's header");
}

// The content's indentation, from its first line with text: more than the
// parent's, and no less than any empty line before it.
/** @param {number} li @param {St} st @param {number} n @returns {number} */
function detect(li, st, n) {
  let longest = 0;
  for (; li < st.count; li += 1) {
    const text = st.lines[li];
    const lead = leading(text, 0, ' ');
    if (lead === text.length) {
      longest = Math.max(longest, lead);
      continue;
    }
    if (lead <= n || (lead === 0 && markerLine(text))) return n + 1;
    if (longest > lead) fail({ ...st, li, col: 0 }, 'an empty line at the start of a block scalar is indented more than its first line');
    return lead;
  }
  return Math.max(n + 1, longest);
}

// The block scalar's lines: those indented `indent` or more (without it),
// and the empty ones between, as "".
/** @param {number} li @param {St} st @param {number} indent @returns {[string[], St]} */
function blockLines(li, st, indent) {
  /** @type {string[]} */
  const acc = [];
  for (; li < st.count; li += 1) {
    const text = st.lines[li];
    const lead = leading(text, 0, ' ');
    if (indent === 0 && markerLine(text)) break;
    if (lead >= indent) acc.push(text.slice(indent));
    else if (lead === text.length) acc.push('');
    else if (blank(text)) fail({ ...st, li, col: lead }, "a tab in a block scalar's indentation");
    else break;
  }
  return [acc, { ...st, li, col: 0 }];
}

// The white space the reference's `String.trim/1` removes.
const TRIMMED = /^[\t\n\v\f\r \u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]*$/;

/** Whether `text` is white space only, as `String.trim/1` sees it. @param {string} text */
function blank(text) {
  return TRIMMED.test(text);
}

// Folding (8.1.3): a line break between two lines of text is a space, and
// every empty line a line break; around a more indented line, the line
// breaks are kept.
/** @param {string[]} lines */
function foldBlock(lines) {
  /** @type {string[]} */
  const out = [];
  /** @type {'more' | 'text' | null} */
  let prev = null;
  let empties = 0;
  for (const text of lines) {
    if (text === '') {
      empties += 1;
      continue;
    }
    const kind = text.startsWith(' ') || text.startsWith('\t') ? 'more' : 'text';
    const sep = prev === null ? '\n'.repeat(empties) : prev === 'text' && kind === 'text' ? folded(empties) : '\n'.repeat(empties + 1);
    out.push(sep, text);
    prev = kind;
    empties = 0;
  }
  return out.join('');
}

// ---- flow collections ------------------------------------------------------

/** @param {St} st @param {number} n @returns {[YamlValue, St]} */
function flow(st, n) {
  return peek(st) === '[' ? flowSeq(skipFlow(advance(st, 1), n, st), n, st) : flowMap(skipFlow(advance(st, 1), n, st), n, st);
}

/** @param {St} st @param {number} n @param {St} open @returns {[YamlValue[], St]} */
function flowSeq(st, n, open) {
  /** @type {YamlValue[]} */
  const items = [];
  for (;;) {
    const c = peek(st);
    if (c === ']') return [items, advance(st, 1)];
    if (c === ',') fail(st, 'an empty entry in a flow sequence');
    if (c === '?' && indicator(st, true)) fail(st, EXPLICIT_KEY);
    /** @type {YamlValue} */
    let item;
    [item, st] = flowSeqEntry(st, n, open);
    st = skipFlow(st, n, open);
    items.push(item);
    const d = peek(st);
    if (d === ',') st = skipFlow(advance(st, 1), n, open);
    else if (d === ']') return [items, advance(st, 1)];
    else fail(st, 'a flow sequence needs a , or a ] here');
  }
}

// An entry, or a single pair `key: value`, which is a map of one entry.
/** @param {St} st @param {number} n @param {St} open @returns {[YamlValue, St]} */
function flowSeqEntry(st, n, open) {
  const [value, afterValue] = flowNode(st, n, open);
  const ahead = skipFlow(afterValue, n, open);
  if (peek(ahead) !== ':') return [value, afterValue];
  if (ahead.li !== st.li) fail(ahead, 'a key fits on one line with its :');
  let [key, s] = flowKey(st, n, open);
  s = skipFlow(advance(skipFlow(s, n, open), 1), n, open);
  /** @type {YamlValue} */
  let v = null;
  const c = peek(s);
  if (c !== ',' && c !== ']') [v, s] = flowNode(s, n, open);
  return [new Map([[key, v]]), s];
}

/** @param {St} st @param {number} n @param {St} open @returns {[Map<string, YamlValue>, St]} */
function flowMap(st, n, open) {
  /** @type {Map<string, YamlValue>} */
  const map = new Map();
  for (;;) {
    const c = peek(st);
    if (c === '}') return [map, advance(st, 1)];
    if (c === ',') fail(st, 'an empty entry in a flow mapping');
    if (c === '?' && indicator(st, true)) fail(st, EXPLICIT_KEY);
    const at = st;
    /** @type {string} */
    let key;
    [key, st] = flowKey(st, n, open);
    if (map.has(key)) fail(at, `a key is written once in a mapping: ${inspect(key)}`);
    st = skipFlow(st, n, open);
    /** @type {YamlValue} */
    let value = null;
    const d = peek(st);
    if (d === ':') {
      st = skipFlow(advance(st, 1), n, open);
      const e = peek(st);
      if (e !== ',' && e !== '}') [value, st] = flowNode(st, n, open);
    } else if (d !== ',' && d !== '}') {
      fail(st, 'a flow mapping needs a :, a , or a } here');
    }
    st = skipFlow(st, n, open);
    map.set(key, value);
    const e = peek(st);
    if (e === ',') st = skipFlow(advance(st, 1), n, open);
    else if (e === '}') return [map, advance(st, 1)];
    else fail(st, 'a flow mapping needs a , or a } here');
  }
}

/** @param {St} st @param {number} n @param {St} open @returns {[string, St]} */
function flowKey(st, n, open) {
  /** @type {Props} */
  let p;
  [p, st] = props(st, true);
  if (!isEmpty(p)) st = skipFlow(st, n, open);
  const at = st;
  /** @type {Raw} */
  let nodeRead;
  const c = peek(st);
  if (c === '"' || c === "'") {
    const [text, afterQuote] = quoted(st, n);
    nodeRead = { scalar: text, style: 'quoted', at };
    st = afterQuote;
  } else if (c === '[' || c === '{') {
    return fail(st, COMPLEX_KEY);
  } else if (c === '*') {
    return fail(st, 'an alias as a key: a JSON key is a string');
  } else if (c === ':' || c === ',' || c === '}' || c === ']') {
    if (isEmpty(p)) fail(st, 'a key with no text: a JSON key is a string, write it in quotes');
    nodeRead = EMPTY;
  } else {
    plainStart(st, true);
    const [text, afterPlain] = plain(st, n, true);
    nodeRead = { scalar: text, style: 'plain', at };
    st = afterPlain;
  }
  const key = keyOf(nodeRead, at);
  const read = nodeRead;
  [, st] = withProps(st, p, (s) => [read, s]);
  return [key, st];
}

/** @param {St} st @param {number} n @param {St} open @returns {[YamlValue, St]} */
function flowNode(st, n, open) {
  /** @type {Props} */
  let p;
  [p, st] = props(st, true);
  if (!isEmpty(p)) st = skipFlow(st, n, open);
  return withProps(st, p, (s) => {
    const c = peek(s);
    if (c === '[' || c === '{') {
      const [v, after] = flow(s, n);
      return [{ value: v }, after];
    }
    if (c === '"' || c === "'") {
      const [text, afterQuote] = quoted(s, n);
      return [{ scalar: text, style: 'quoted', at: s }, afterQuote];
    }
    if (c === '*') {
      if (!isEmpty(p)) fail(s, 'an alias has no anchor or tag of its own');
      const [v, after] = readAlias(s);
      return [{ value: v }, after];
    }
    if ((c === ',' || c === ']' || c === '}') && !isEmpty(p)) return [EMPTY, s];
    if (c === ':' && !isEmpty(p)) return safeNext(s, true) ? plainFlow(s, n) : [EMPTY, s];
    if (c === EOF) return fail(s, 'a flow collection is not closed');
    return plainFlow(s, n);
  });
}

/** @param {St} st @param {number} n @returns {[Raw, St]} */
function plainFlow(st, n) {
  plainStart(st, true);
  const [text, afterPlain] = plain(st, n, true);
  return [{ scalar: text, style: 'plain', at: st }, afterPlain];
}

// White space, line breaks and comments inside a flow collection. Its
// lines are indented more than the block it is in.
/** @param {St} st @param {number} n @param {St} open @returns {St} */
function skipFlow(st, n, open) {
  for (;;) {
    const c = peek(st);
    if (c === EOF) return fail(open, 'a flow collection is not closed');
    if (c === EOL) {
      st = nextLine(st);
      flowLine(st, n);
    } else if (c === ' ' || c === '\t') {
      st = advance(st, 1);
    } else if (c === '#' && (st.col === 0 || wsBefore(st))) {
      st = { ...st, col: line(st).length };
    } else {
      return st;
    }
  }
}

/** @param {St} st @param {number} n */
function flowLine(st, n) {
  if (eof(st)) return;
  const text = line(st);
  const lead = leading(text, 0, ' ');
  const first = leading(text, lead, '\t', ' ') + lead;
  if (first === text.length) return;
  if (text[first] === '#') return;
  if (markerLine(text)) fail(st, 'a document marker inside a flow collection');
  if (lead <= n) fail({ ...st, col: first }, "a flow collection's lines are indented more than its parent");
}

// ---- positions -------------------------------------------------------------

/** @param {St} st */
function line(st) {
  return st.lines[st.li];
}

/** @param {St} st */
function eof(st) {
  return st.li >= st.count;
}

/** @param {St} st @returns {St} */
function nextLine(st) {
  return { ...st, li: st.li + 1, col: 0 };
}

/** @param {St} st @param {number} k @returns {St} */
function advance(st, k) {
  return { ...st, col: st.col + k };
}

/** @param {St} st @param {number} e */
function slice(st, e) {
  return line(st).slice(st.col, e);
}

// The character at `st` (one code unit; only ASCII ones are ever
// compared), `EOL` at the end of a line, `EOF` past the last.
/** @param {St} st @returns {string} */
function peek(st) {
  if (eof(st)) return EOF;
  const text = line(st);
  return st.col >= text.length ? EOL : text[st.col];
}

/** @param {St} st @returns {[string, St]} */
function char(st) {
  const ch = String.fromCodePoint(/** @type {number} */ (line(st).codePointAt(st.col)));
  return [ch, advance(st, ch.length)];
}

// Spaces, tabs and comments, over as many lines as it takes.
/** @param {St} st @returns {St} */
function skipSpace(st) {
  for (;;) {
    const c = peek(st);
    if (c === EOF) return st;
    if (c === EOL) st = nextLine(st);
    else if (c === ' ' || c === '\t') st = advance(st, 1);
    else if (c === '#' && (st.col === 0 || wsBefore(st))) st = nextLine(st);
    else return st;
  }
}

// Spaces and tabs on this line only.
/** @param {St} st @returns {St} */
function skipInline(st) {
  while (peek(st) === ' ' || peek(st) === '\t') st = advance(st, 1);
  return st;
}

/** @param {St} st */
function wsBefore(st) {
  const c = line(st)[st.col - 1];
  return c === ' ' || c === '\t';
}

// Whether only white space comes before `st` on its line.
/** @param {St} st */
function fresh(st) {
  return /^[ \t]*$/.test(line(st).slice(0, st.col));
}

/** @param {St} st */
function noTab(st) {
  const i = line(st).slice(0, st.col).indexOf('\t');
  if (i >= 0) fail({ ...st, col: i }, 'a tab in indentation: YAML indents with spaces');
}

// A compact collection after `- ` is indented by the spaces before it, so
// no tab may be among them.
/** @param {St} st */
function noTabBefore(st) {
  const gap = /** @type {RegExpExecArray} */ (/[ \t]*$/.exec(line(st).slice(0, st.col)))[0];
  if (gap.includes('\t')) fail(st, 'a tab before a block collection: YAML indents with spaces');
}

/** @param {St} st */
function ended(st) {
  return eof(st) || (st.col === 0 && markerLine(line(st)));
}

/** @param {St} st @param {string} m */
function marker(st, m) {
  return !eof(st) && st.col === 0 && line(st).startsWith(m) && markerLine(line(st));
}

/** @param {string} text */
function markerLine(text) {
  const m = text.slice(0, 3);
  if (m !== '---' && m !== '...') return false;
  return text.length === 3 || text[3] === ' ' || text[3] === '\t';
}

// A `-` that starts a sequence entry: a space, a tab or the end after it.
/** @param {St} st */
function dash(st) {
  return peek(st) === '-' && indicator(st);
}

/** @param {St} st @param {boolean} [flow] */
function indicator(st, flow = false) {
  const c = peek(advance(st, 1));
  if (c === EOL || c === EOF || c === ' ' || c === '\t') return true;
  return flow && FLOW_INDICATORS.has(c);
}

// Whether `:` follows on this line, as after a key.
/** @param {St} st */
function keyFollows(st) {
  st = skipInline(st);
  return !eof(st) && peek(st) === ':' && indicator(st);
}

// How many of `text`'s characters from `from` are `char` (or `also`).
/** @param {string} text @param {number} from @param {string} c @param {string} [also] */
function leading(text, from, c, also) {
  let i = from;
  while (i < text.length && (text[i] === c || text[i] === also)) i += 1;
  return i - from;
}

const COMPLEX_KEY = 'a mapping or a sequence as a key: a JSON key is a string';
const EXPLICIT_KEY = 'an explicit key (? key): write the key before its :, on one line';

// ---- messages --------------------------------------------------------------

// A string as the reference's messages write it (Elixir's `inspect`): in
// double quotes, with its escapes -- or, for a string with a character
// Elixir does not print, as its bytes, `<<97, 1>>`.
const NOT_PRINTED = /[\u0000-\u0006\u000E-\u001A\u001C-\u001F\u0080-\u009F\uFFFE\uFFFF]/;
const ESCAPED = new Map([
  ['\u0007', '\\a'],
  ['\b', '\\b'],
  ['\t', '\\t'],
  ['\n', '\\n'],
  ['\v', '\\v'],
  ['\f', '\\f'],
  ['\r', '\\r'],
  ['\u001B', '\\e'],
  ['"', '\\"'],
  ['\\', '\\\\'],
  ['\u007F', '\\d']
]);
const UNICODE_ESCAPED = /^[\u00A0\u034F\u061C\u2000-\u200F\u2028-\u202E\u205F-\u2064\u2066-\u2069\uFEFF\uFFF9-\uFFFC]$/;

/** @param {string} s @returns {string} */
function inspect(s) {
  if (NOT_PRINTED.test(s)) return `<<${Array.from(new TextEncoder().encode(s)).join(', ')}>>`;
  let out = '"';
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    const e = ESCAPED.get(c);
    if (e !== undefined) out += e;
    else if (c === '#' && s[i + 1] === '{') out += '\\#';
    else if (UNICODE_ESCAPED.test(c)) out += `\\u${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
    else out += c;
  }
  return out + '"';
}

module.exports = { decode, decodeAll, YamlError };
