// Standalone check of the expression engine.
// Run: npx tsx src/game/expression.test.ts
import {
  evaluate, evaluateCondition, validate, interpolate,
  parseAssignment, referencedVars, toBool, toNum,
} from './expression'
import type { EvalContext } from './expression'

const vars: Record<string, any> = {
  score: 12,
  trust: 3,
  doorOpen: false,
  name: 'Kael',
  hp: 0,
  numericText: '7',
}

const ctx: EvalContext = { get: (n) => vars[n] }

let pass = 0
let fail = 0

function check(expr: string, expected: unknown) {
  const { value, error } = evaluate(expr, ctx)
  const ok = error === null && String(value) === String(expected)
  if (ok) { pass++; return }
  fail++
  console.log(`FAIL  ${expr}\n      expected ${expected}, got ${error ? `error: ${error}` : value}`)
}

function checkError(expr: string) {
  const { error } = evaluate(expr, ctx)
  if (error) { pass++; return }
  fail++
  console.log(`FAIL  ${expr}\n      expected a parse error, got none`)
}

function assert(label: string, actual: unknown, expected: unknown) {
  if (String(actual) === String(expected)) { pass++; return }
  fail++
  console.log(`FAIL  ${label}\n      expected ${expected}, got ${actual}`)
}

// ── Literals ──
check('42', 42)
check('3.5', 3.5)
check('true', true)
check('false', false)
check("'hello'", 'hello')
check('"hello"', 'hello')

// ── Variables ──
check('score', 12)
check('name', 'Kael')
check('missingVar', undefined)

// ── Arithmetic and precedence ──
check('1 + 2 * 3', 7)
check('(1 + 2) * 3', 9)
check('10 - 3 - 2', 5)          // left associative
check('2 * 3 + 4 * 5', 26)
check('10 % 3', 1)
check('-5 + 2', -3)
check('score * 2', 24)
check('trust + 1', 4)
check('10 / 4', 2.5)
check('10 / 0', 0)              // divide by zero is 0, not Infinity

// ── Comparison ──
check('score > 10', true)
check('score < 10', false)
check('score >= 12', true)
check('score == 12', true)
check('score != 12', false)
check('score = 12', true)       // single = is an alias for ==
check('trust <> 3', false)      // <> is an alias for !=
check("name == 'Kael'", true)
check("name != 'Other'", true)
check('numericText == 7', true) // numeric string compares as a number

// ── Undefined handling ──
check('missingVar == 5', false)
check('missingVar != 5', true)
check('missingVar > 0', false)

// ── Logic and short circuit ──
check('true && false', false)
check('true || false', true)
check('!doorOpen', true)
check('not doorOpen', true)
check('score > 10 && trust >= 3', true)
check('score > 100 || trust >= 3', true)
check('score > 10 and trust > 5', false)
check('score > 10 or trust > 5', true)
check('!(score > 10)', false)

// Precedence: && binds tighter than ||
check('false && false || true', true)
check('true || false && false', true)

// Comparison binds tighter than &&
check('score > 10 && trust < 5', true)

// ── Truthiness ──
check('!hp', true)              // 0 is falsy
check('!!score', true)
check('doorOpen || trust > 2', true)

// ── Functions ──
check('min(3, 7)', 3)
check('max(3, 7)', 5 + 2)
check('abs(-4)', 4)
check('floor(3.7)', 3)
check('ceil(3.2)', 4)
check('round(3.5)', 4)
check('sqrt(9)', 3)
check('clamp(15, 0, 10)', 10)
check('clamp(-5, 0, 10)', 0)
check("has('score')", true)
check("has('nothing')", false)
check('if(score > 10, 100, 200)', 100)
check('if(score < 10, 100, 200)', 200)
check('len(name)', 4)
check('upper(name)', 'KAEL')
check("contains(name, 'ae')", true)
check('min(score, trust) + max(score, trust)', 15)

// ── Nested and complex ──
check('clamp(score * 2, 0, 20)', 20)
check('(score + trust) * 2 - 4', 26)
check("name == 'Kael' && (trust >= 3 || score > 100)", true)

// ── String join ──
check("'Score: ' + score", 'Score: 12')

// ── Errors are reported, not swallowed ──
checkError('score +')
checkError('(score')
checkError('score >')
checkError("'unterminated")
checkError('unknownFn(1)')
checkError('* 5')
checkError('score @ 5')

// ── Conditions fail closed ──
assert('broken condition is false', evaluateCondition('score +', ctx), false)
assert('empty condition is true', evaluateCondition('', ctx), true)
assert('undefined condition is true', evaluateCondition(undefined, ctx), true)
assert('valid condition works', evaluateCondition('score > 5', ctx), true)

// ── validate ──
assert('validate ok', validate('score > 5'), null)
assert('validate empty', validate(''), null)
assert('validate catches error', validate('score +') !== null, true)

// ── Interpolation ──
assert('interpolate', interpolate('Score: {{ score }}', ctx), 'Score: 12')
assert('interpolate math', interpolate('Double: {{ score * 2 }}', ctx), 'Double: 24')
assert('interpolate plain', interpolate('no placeholders', ctx), 'no placeholders')
assert('interpolate bad expr', interpolate('{{ score + }}', ctx), '?')
assert('interpolate multi', interpolate('{{score}}/{{trust}}', ctx), '12/3')

// ── Assignment parsing ──
assert('assign simple', JSON.stringify(parseAssignment('trust = 5')),
  JSON.stringify({ name: 'trust', expression: '5' }))
assert('assign expr', JSON.stringify(parseAssignment('trust = trust + 1')),
  JSON.stringify({ name: 'trust', expression: 'trust + 1' }))
assert('assign rejects ==', parseAssignment('trust == 5'), null)
assert('assign rejects >=', parseAssignment('trust >= 5'), null)
assert('assign rejects bare', parseAssignment('trust'), null)

// ── Referenced vars ──
assert('referencedVars', referencedVars('score + trust * 2').sort().join(','), 'score,trust')

// ── Coercion helpers ──
assert('toBool 0', toBool(0), false)
assert('toBool empty', toBool(''), false)
assert('toBool "false"', toBool('false'), false)
assert('toBool undefined', toBool(undefined), false)
assert('toBool "x"', toBool('x'), true)
assert('toNum "5"', toNum('5'), 5)
assert('toNum true', toNum(true), 1)
assert('toNum garbage', toNum('abc'), 0)

// ── No host access ──
// A resolver must never leak a function or object into the language,
// even when the backing store inherits from Object.prototype.
assert('constructor is undefined', evaluate('constructor', ctx).value, undefined)
assert('toString is undefined', evaluate('toString', ctx).value, undefined)
assert('window is undefined var', evaluate('window', ctx).value, undefined)
// "score.foo = 1" parses as the comparison "score.foo == 1", not a write.
assert('no property write', evaluate('score.foo = 1', ctx).value, false)
assert('vars unchanged after that', vars.score, 12)

console.log(`\n${pass} passed, ${fail} failed`)
if (fail > 0) (globalThis as any).process?.exit(1)
