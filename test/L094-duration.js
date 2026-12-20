// L094-duration: time.parse_duration_ns. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The JSON text of `x := <expr>`'s value (numbers exactly as written), or undefined when the query is undefined.
const valueOf = (expr) => {
  const out = rego({ query: `x := ${expr}` });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (expr, expected) => assert.equal(valueOf(expr), expected, expr);
// The error `x := <expr>` raises under strict builtin errors, by code and whole message.
const fails = (expr, code, message) => {
  assert.throws(() => rego({ query: `x := ${expr}`, strict: true }), (err) => {
    assert.equal(err.code, code, expr);
    assert.equal(err.message, message, expr);
    return true;
  });
};
const parse = (text) => `time.parse_duration_ns(${JSON.stringify(text)})`;

test('units, compound, fractional, signed and extended', () => {
  is(parse('100ms'), '100000000');
  is(parse('1ns'), '1');
  is(parse('1us'), '1000');
  is(parse('1µs'), '1000');
  is(parse('1μs'), '1000');
  is(parse('1s'), '1000000000');
  is(parse('1m'), '60000000000');
  is(parse('1h30m'), '5400000000000');
  is(parse('30m1h'), '5400000000000');
  is(parse('1h1h'), '7200000000000');
  is(parse('1.5h'), '5400000000000');
  is(parse('.5s'), '500000000');
  is(parse('1.s'), '1000000000');
  is(parse('1d'), '86400000000000');
  is(parse('1w'), '604800000000000');
  is(parse('1d2h'), '93600000000000');
  is(parse('1y'), '31536000000000000');
  is(parse('0.5y'), '15768000000000000');
  is(parse('-1h'), '-3600000000000');
  is(parse('+1h'), '3600000000000');
  is(parse('0'), '0');
  is(parse('-0'), '0');
  is(parse('+0'), '0');
  is(parse('0s'), '0');
});

test('fractions truncate as Go truncates them', () => {
  is(parse('0.1ns'), '0');
  is(parse('1.9999999999s'), '1999999999');
  is(parse('0.100000000000000000000h'), '360000000000');
});

test('the int64 ends', () => {
  is(parse('9223372036854775807ns'), '9223372036854775807');
  is(parse('-9223372036854775808ns'), '-9223372036854775808');
  is(parse('2562047h47m16.854775807s'), '9223372036854775807');
  is(parse('9223372036854775808ns'), undefined);
  is(parse('-9223372036854775809ns'), undefined);
  is(parse('9223372036854775807ns1ns'), undefined);
  is(parse('293y'), undefined);
});

test('malformed durations are undefined, and Go\'s words under strict errors', () => {
  is(parse('1'), undefined);
  is(parse(''), undefined);
  fails(parse('1'), 'eval_builtin_error',
    'time.parse_duration_ns: time: missing unit in duration "1"');
  fails(parse('1x'), 'eval_builtin_error',
    'time.parse_duration_ns: time: unknown unit "x" in duration "1x"');
  fails(parse(''), 'eval_builtin_error',
    'time.parse_duration_ns: time: invalid duration ""');
  fails(parse('.s'), 'eval_builtin_error',
    'time.parse_duration_ns: time: invalid duration ".s"');
  fails(parse('-'), 'eval_builtin_error',
    'time.parse_duration_ns: time: invalid duration "-"');
  fails(parse('9223372036854775808ns'), 'eval_builtin_error',
    'time.parse_duration_ns: time: invalid duration "9223372036854775808ns"');
  fails(parse('1µ'), 'eval_builtin_error',
    'time.parse_duration_ns: time: unknown unit "\\xc2\\xb5" in duration "1\\xc2\\xb5"');
});

test('a non-string is a type error', () => {
  fails('time.parse_duration_ns(1)', 'eval_type_error',
    'time.parse_duration_ns: operand 1 must be string but got number');
});
