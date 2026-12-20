// L094-duration: time.parse_duration_ns. Its row is in DESIGN.md "Leaves".
//
// Go's time.ParseDuration, with OPA's three extra units: d is 24h, w is 7d and y is 365d (leap days
// ignored). A duration is an optionally signed sequence of decimal numbers, each with an optional
// fraction and a unit suffix ("300ms", "-1.5h", "2h45m", "1d2h"); a bare "0", signed or not, is the
// one unitless form. Components may repeat and come in any order. The magnitude is accumulated as
// Go accumulates it, in a uint64 that may reach 2^63, so -9223372036854775808ns is representable
// and +9223372036854775808ns is not; a fraction contributes float64(f) * (float64(unit) / scale),
// truncated, with f and scale stopping at the precision Go's leadingFraction keeps. Failures are
// Go's words: invalid duration, missing unit in duration, unknown unit "..." in duration, each
// quoting the whole input.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const NAME = 'time.parse_duration_ns';
const MAGNITUDE = 1n << 63n;
const SECOND = 1000000000n;
const MINUTE = 60n * SECOND;
const HOUR = 60n * MINUTE;
const DAY = 24n * HOUR;
const UNITS = new Map([
  ['ns', 1n],
  ['us', 1000n],
  ['µs', 1000n], // U+00B5, the micro sign
  ['μs', 1000n], // U+03BC, Greek small mu
  ['ms', 1000000n],
  ['s', SECOND],
  ['m', MINUTE],
  ['h', HOUR],
  ['d', DAY],
  ['w', 7n * DAY],
  ['y', 365n * DAY],
]);

/** Go's time package quote: printable ASCII as itself, every other byte of UTF-8 as \xNN. */
function timeQuote(text) {
  let out = '"';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x20 && cp <= 0x7f) {
      out += (ch === '"' || ch === '\\' ? '\\' : '') + ch;
    } else if (cp < 0x80) {
      out += `\\x${cp.toString(16).padStart(2, '0')}`;
    } else {
      const bytes = cp < 0x800
        ? [0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)]
        : cp < 0x10000
          ? [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)]
          : [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
      for (const byte of bytes) out += `\\x${byte.toString(16).padStart(2, '0')}`;
    }
  }
  return `${out}"`;
}

const fail = (orig, message) => {
  throw builtinError(NAME, `time: ${message} ${timeQuote(orig)}`);
};
const invalid = (orig) => fail(orig, 'invalid duration');
const isDigit = (ch) => ch >= '0' && ch <= '9';

/** The [0-9]* at `pos` as a bigint and the place after it, or null when it passes 2^63 (Go's leadingInt). */
function leadingInt(text, pos) {
  let x = 0n;
  while (isDigit(text[pos])) {
    if (x > MAGNITUDE / 10n) return null;
    x = x * 10n + BigInt(text.charCodeAt(pos) - 48);
    if (x > MAGNITUDE) return null;
    pos += 1;
  }
  return { value: x, pos };
}

/**
 * The fraction digits at `pos` as Go's leadingFraction reads them: {value, scale, pos} with the
 * fraction value / scale, accumulation stopping (but digits still consumed) once another digit
 * would pass the precision a uint64 keeps.
 */
function leadingFraction(text, pos) {
  let x = 0n;
  let scale = 1;
  let overflow = false;
  while (isDigit(text[pos])) {
    if (!overflow) {
      if (x > (MAGNITUDE - 1n) / 10n) overflow = true;
      else {
        const y = x * 10n + BigInt(text.charCodeAt(pos) - 48);
        if (y > MAGNITUDE) overflow = true;
        else {
          x = y;
          scale *= 10;
        }
      }
    }
    pos += 1;
  }
  return { value: x, scale, pos };
}

/** One number-and-unit component at `pos`: its magnitude in nanoseconds and the place after it. */
function readComponent(text, pos, orig) {
  if (!isDigit(text[pos]) && text[pos] !== '.') invalid(orig);
  const whole = leadingInt(text, pos);
  if (whole === null) invalid(orig);
  const pre = whole.pos > pos;
  pos = whole.pos;
  let fraction = 0n;
  let scale = 1;
  let post = false;
  if (text[pos] === '.') {
    const frac = leadingFraction(text, pos + 1);
    fraction = frac.value;
    scale = frac.scale;
    post = frac.pos > pos + 1;
    pos = frac.pos;
  }
  if (!pre && !post) invalid(orig);
  const unitStart = pos;
  while (pos < text.length && text[pos] !== '.' && !isDigit(text[pos])) pos += 1;
  if (pos === unitStart) fail(orig, 'missing unit in duration');
  const unitText = text.slice(unitStart, pos);
  const unit = UNITS.get(unitText);
  if (unit === undefined) fail(orig, `unknown unit ${timeQuote(unitText)} in duration`);
  if (whole.value > MAGNITUDE / unit) invalid(orig);
  let value = whole.value * unit;
  if (fraction > 0n) {
    value += BigInt(Math.trunc(Number(fraction) * (Number(unit) / scale)));
    if (value > MAGNITUDE) invalid(orig);
  }
  return { value, pos };
}

/** The nanoseconds of duration `text`, or throws Go's parse error as a builtin error. */
function parseDuration(text) {
  let pos = 0;
  let neg = false;
  if (text[pos] === '-' || text[pos] === '+') {
    neg = text[pos] === '-';
    pos += 1;
  }
  if (text.slice(pos) === '0') return 0n;
  if (pos >= text.length) invalid(text);
  let total = 0n;
  while (pos < text.length) {
    const component = readComponent(text, pos, text);
    total += component.value;
    if (total > MAGNITUDE) invalid(text);
    pos = component.pos;
  }
  if (neg) return -total;
  if (total >= MAGNITUDE) invalid(text);
  return total;
}

defineBuiltin(NAME, { fn: ([value]) => num(parseDuration(operandOf(NAME, 1, value, 'string'))) });
