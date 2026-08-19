// ──────────────────────────────────────────────
// Expression Language
//
// A small, safe expression evaluator used by trigger conditions,
// VN transition conditions, and any numeric/text field that wants
// to be dynamic.
//
// Supports:
//   numbers      42, 3.14
//   strings      'hello', "hello"
//   booleans     true, false
//   variables    score, trust, self.hp
//   arithmetic   + - * / %
//   comparison   == != < <= > >=  (also = and <> as aliases)
//   logic        && || !   (also and, or, not)
//   grouping     ( )
//   functions    min(a,b), clamp(x,lo,hi), has('key'), ...
//
// Deliberately NOT supported: assignment, statements, property
// writes, loops, `new`, or anything that can reach the host page.
// There is no use of eval() or Function().
// ──────────────────────────────────────────────

export type ExprValue = number | string | boolean | undefined

// ──────────────────────────────────────────────
// Tokenizer
// ──────────────────────────────────────────────

type TokenType = 'num' | 'str' | 'ident' | 'op' | 'lparen' | 'rparen' | 'comma' | 'eof'

interface Token {
  type: TokenType
  value: string
  pos: number
}

const WORD_OPERATORS: Record<string, string> = {
  and: '&&',
  or: '||',
  not: '!',
}

const MULTI_CHAR_OPS = ['==', '!=', '<>', '<=', '>=', '&&', '||']
const SINGLE_CHAR_OPS = ['+', '-', '*', '/', '%', '<', '>', '!', '=']

export class ExpressionError extends Error {
  pos: number
  constructor(message: string, pos: number) {
    super(message)
    this.name = 'ExpressionError'
    this.pos = pos
  }
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9'
}

function isIdentStart(ch: string): boolean {
  return /[A-Za-z_$]/.test(ch)
}

function isIdentPart(ch: string): boolean {
  return /[A-Za-z0-9_$.]/.test(ch)
}

function tokenize(src: string): Token[] {
  const tokens: Token[] = []
  let i = 0

  while (i < src.length) {
    const ch = src[i]

    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++
      continue
    }

    // Numbers
    if (isDigit(ch) || (ch === '.' && isDigit(src[i + 1] ?? ''))) {
      const start = i
      while (i < src.length && (isDigit(src[i]) || src[i] === '.')) i++
      const raw = src.slice(start, i)
      if ((raw.match(/\./g) ?? []).length > 1) {
        throw new ExpressionError(`Bad number "${raw}"`, start)
      }
      tokens.push({ type: 'num', value: raw, pos: start })
      continue
    }

    // Strings
    if (ch === "'" || ch === '"') {
      const quote = ch
      const start = i
      i++
      let out = ''
      while (i < src.length && src[i] !== quote) {
        if (src[i] === '\\' && i + 1 < src.length) {
          i++
          out += src[i]
        } else {
          out += src[i]
        }
        i++
      }
      if (i >= src.length) {
        throw new ExpressionError('Unterminated text — missing closing quote', start)
      }
      i++ // closing quote
      tokens.push({ type: 'str', value: out, pos: start })
      continue
    }

    // Identifiers and word operators
    if (isIdentStart(ch)) {
      const start = i
      while (i < src.length && isIdentPart(src[i])) i++
      const raw = src.slice(start, i)
      const wordOp = WORD_OPERATORS[raw.toLowerCase()]
      if (wordOp) {
        tokens.push({ type: 'op', value: wordOp, pos: start })
      } else {
        tokens.push({ type: 'ident', value: raw, pos: start })
      }
      continue
    }

    if (ch === '(') { tokens.push({ type: 'lparen', value: ch, pos: i }); i++; continue }
    if (ch === ')') { tokens.push({ type: 'rparen', value: ch, pos: i }); i++; continue }
    if (ch === ',') { tokens.push({ type: 'comma', value: ch, pos: i }); i++; continue }

    // Operators
    const two = src.slice(i, i + 2)
    if (MULTI_CHAR_OPS.includes(two)) {
      tokens.push({ type: 'op', value: two === '<>' ? '!=' : two, pos: i })
      i += 2
      continue
    }
    if (SINGLE_CHAR_OPS.includes(ch)) {
      // A lone "=" is treated as "==" so authors can write score = 5
      tokens.push({ type: 'op', value: ch === '=' ? '==' : ch, pos: i })
      i++
      continue
    }

    throw new ExpressionError(`Unexpected character "${ch}"`, i)
  }

  tokens.push({ type: 'eof', value: '', pos: src.length })
  return tokens
}

// ──────────────────────────────────────────────
// AST
// ──────────────────────────────────────────────

export type Node =
  | { kind: 'literal'; value: ExprValue }
  | { kind: 'var'; name: string }
  | { kind: 'unary'; op: string; operand: Node }
  | { kind: 'binary'; op: string; left: Node; right: Node }
  | { kind: 'call'; name: string; args: Node[] }

// Binding power per binary operator. Higher binds tighter.
const BINDING_POWER: Record<string, number> = {
  '||': 1,
  '&&': 2,
  '==': 3, '!=': 3,
  '<': 4, '<=': 4, '>': 4, '>=': 4,
  '+': 5, '-': 5,
  '*': 6, '/': 6, '%': 6,
}

const UNARY_POWER = 7

// ──────────────────────────────────────────────
// Pratt parser
// ──────────────────────────────────────────────

class Parser {
  private tokens: Token[]
  private idx = 0

  constructor(src: string) {
    this.tokens = tokenize(src)
  }

  private peek(): Token {
    return this.tokens[this.idx]
  }

  private next(): Token {
    return this.tokens[this.idx++]
  }

  private expect(type: TokenType, what: string): Token {
    const tok = this.peek()
    if (tok.type !== type) {
      throw new ExpressionError(`Expected ${what} but found "${tok.value || 'end of text'}"`, tok.pos)
    }
    return this.next()
  }

  parse(): Node {
    const node = this.parseExpression(0)
    const tok = this.peek()
    if (tok.type !== 'eof') {
      throw new ExpressionError(`Unexpected "${tok.value}"`, tok.pos)
    }
    return node
  }

  private parseExpression(minPower: number): Node {
    let left = this.parsePrefix()

    for (;;) {
      const tok = this.peek()
      if (tok.type !== 'op') break
      const power = BINDING_POWER[tok.value]
      if (power === undefined || power < minPower) break
      this.next()
      // All operators here are left-associative, so the right side
      // must bind strictly tighter.
      const right = this.parseExpression(power + 1)
      left = { kind: 'binary', op: tok.value, left, right }
    }

    return left
  }

  private parsePrefix(): Node {
    const tok = this.next()

    switch (tok.type) {
      case 'num':
        return { kind: 'literal', value: Number(tok.value) }

      case 'str':
        return { kind: 'literal', value: tok.value }

      case 'ident': {
        const lower = tok.value.toLowerCase()
        if (lower === 'true') return { kind: 'literal', value: true }
        if (lower === 'false') return { kind: 'literal', value: false }

        // Function call?
        if (this.peek().type === 'lparen') {
          this.next() // consume '('
          const args: Node[] = []
          if (this.peek().type !== 'rparen') {
            for (;;) {
              args.push(this.parseExpression(0))
              if (this.peek().type === 'comma') { this.next(); continue }
              break
            }
          }
          this.expect('rparen', '")"')
          return { kind: 'call', name: lower, args }
        }

        return { kind: 'var', name: tok.value }
      }

      case 'lparen': {
        const inner = this.parseExpression(0)
        this.expect('rparen', '")"')
        return inner
      }

      case 'op':
        if (tok.value === '-' || tok.value === '!') {
          const operand = this.parseExpression(UNARY_POWER)
          return { kind: 'unary', op: tok.value, operand }
        }
        throw new ExpressionError(`Operator "${tok.value}" needs a value before it`, tok.pos)

      default:
        throw new ExpressionError(
          tok.type === 'eof' ? 'Expression is incomplete' : `Unexpected "${tok.value}"`,
          tok.pos
        )
    }
  }
}

// ──────────────────────────────────────────────
// Coercion helpers
// ──────────────────────────────────────────────

export function toBool(v: ExprValue): boolean {
  if (v === undefined || v === null) return false
  if (typeof v === 'boolean') return v
  if (typeof v === 'number') return v !== 0 && !Number.isNaN(v)
  if (v === '') return false
  if (v.toLowerCase() === 'false') return false
  return true
}

export function toNum(v: ExprValue): number {
  if (typeof v === 'number') return v
  if (typeof v === 'boolean') return v ? 1 : 0
  if (v === undefined || v === '') return 0
  const n = Number(v)
  return Number.isNaN(n) ? 0 : n
}

function isNumericLike(v: ExprValue): boolean {
  if (typeof v === 'number' || typeof v === 'boolean') return true
  if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return true
  return false
}

/** Equality that does the intuitive thing for authored data. */
function looseEquals(a: ExprValue, b: ExprValue): boolean {
  if (a === undefined || b === undefined) return a === b
  if (typeof a === 'boolean' || typeof b === 'boolean') return toBool(a) === toBool(b)
  if (isNumericLike(a) && isNumericLike(b)) return toNum(a) === toNum(b)
  return String(a) === String(b)
}

// ──────────────────────────────────────────────
// Built-in functions
// ──────────────────────────────────────────────

export interface EvalContext {
  /** Resolve a variable name to a value. Return undefined if unknown. */
  get: (name: string) => ExprValue
  /** Extra functions on top of the built-ins. */
  functions?: Record<string, (...args: ExprValue[]) => ExprValue>
}

type BuiltIn = (args: ExprValue[], ctx: EvalContext) => ExprValue

const BUILT_INS: Record<string, BuiltIn> = {
  min: (a) => Math.min(...a.map(toNum)),
  max: (a) => Math.max(...a.map(toNum)),
  abs: (a) => Math.abs(toNum(a[0])),
  floor: (a) => Math.floor(toNum(a[0])),
  ceil: (a) => Math.ceil(toNum(a[0])),
  round: (a) => Math.round(toNum(a[0])),
  sqrt: (a) => Math.sqrt(Math.max(0, toNum(a[0]))),
  sign: (a) => Math.sign(toNum(a[0])),
  clamp: (a) => {
    const [v, lo, hi] = [toNum(a[0]), toNum(a[1]), toNum(a[2])]
    return Math.min(Math.max(v, lo), hi)
  },
  random: (a) => {
    if (a.length === 0) return Math.random()
    if (a.length === 1) return Math.random() * toNum(a[0])
    const lo = toNum(a[0]), hi = toNum(a[1])
    return lo + Math.random() * (hi - lo)
  },
  randint: (a) => {
    const lo = Math.ceil(toNum(a[0])), hi = Math.floor(toNum(a[1]))
    return lo + Math.floor(Math.random() * (hi - lo + 1))
  },
  num: (a) => toNum(a[0]),
  str: (a) => String(a[0] ?? ''),
  bool: (a) => toBool(a[0]),
  len: (a) => String(a[0] ?? '').length,
  lower: (a) => String(a[0] ?? '').toLowerCase(),
  upper: (a) => String(a[0] ?? '').toUpperCase(),
  contains: (a) => String(a[0] ?? '').includes(String(a[1] ?? '')),
  /** has('name') — true when the variable exists and is not undefined */
  has: (a, ctx) => ctx.get(String(a[0] ?? '')) !== undefined,
  /** if(cond, whenTrue, whenFalse) */
  if: (a) => (toBool(a[0]) ? a[1] : a[2]),
}

export const BUILT_IN_NAMES = Object.keys(BUILT_INS)

// ──────────────────────────────────────────────
// Evaluator
// ──────────────────────────────────────────────

function evalNode(node: Node, ctx: EvalContext): ExprValue {
  switch (node.kind) {
    case 'literal':
      return node.value

    case 'var': {
      const v = ctx.get(node.name)
      // Only primitives may enter an expression. This stops a resolver
      // from leaking a function or an object into the language.
      const t = typeof v
      if (t === 'number' || t === 'string' || t === 'boolean') return v
      return undefined
    }

    case 'unary': {
      if (node.op === '!') return !toBool(evalNode(node.operand, ctx))
      return -toNum(evalNode(node.operand, ctx))
    }

    case 'binary': {
      // Short circuit before evaluating the right side.
      if (node.op === '&&') {
        return toBool(evalNode(node.left, ctx)) ? toBool(evalNode(node.right, ctx)) : false
      }
      if (node.op === '||') {
        return toBool(evalNode(node.left, ctx)) ? true : toBool(evalNode(node.right, ctx))
      }

      const l = evalNode(node.left, ctx)
      const r = evalNode(node.right, ctx)

      switch (node.op) {
        case '==': return looseEquals(l, r)
        case '!=': return !looseEquals(l, r)
        case '<': return toNum(l) < toNum(r)
        case '<=': return toNum(l) <= toNum(r)
        case '>': return toNum(l) > toNum(r)
        case '>=': return toNum(l) >= toNum(r)
        case '+':
          // Join when either side is real text, otherwise add.
          if (typeof l === 'string' && !isNumericLike(l)) return String(l) + String(r ?? '')
          if (typeof r === 'string' && !isNumericLike(r)) return String(l ?? '') + String(r)
          return toNum(l) + toNum(r)
        case '-': return toNum(l) - toNum(r)
        case '*': return toNum(l) * toNum(r)
        case '/': {
          const d = toNum(r)
          return d === 0 ? 0 : toNum(l) / d
        }
        case '%': {
          const d = toNum(r)
          return d === 0 ? 0 : toNum(l) % d
        }
        default:
          return undefined
      }
    }

    case 'call': {
      const args = node.args.map((a) => evalNode(a, ctx))
      const custom = ctx.functions?.[node.name]
      if (custom) return custom(...args)
      const builtIn = BUILT_INS[node.name]
      if (builtIn) return builtIn(args, ctx)
      throw new ExpressionError(`Unknown function "${node.name}"`, 0)
    }
  }
}

// ──────────────────────────────────────────────
// Compile cache
// ──────────────────────────────────────────────

interface Compiled {
  ast: Node | null
  error: string | null
  vars: string[]
}

const cache = new Map<string, Compiled>()
const MAX_CACHE = 500

function collectVars(node: Node, out: Set<string>) {
  switch (node.kind) {
    case 'var': out.add(node.name); break
    case 'unary': collectVars(node.operand, out); break
    case 'binary': collectVars(node.left, out); collectVars(node.right, out); break
    case 'call': node.args.forEach((a) => collectVars(a, out)); break
  }
}

export function compile(src: string): Compiled {
  const key = src
  const hit = cache.get(key)
  if (hit) return hit

  let result: Compiled
  try {
    const ast = new Parser(src).parse()
    const vars = new Set<string>()
    collectVars(ast, vars)
    result = { ast, error: null, vars: [...vars] }
  } catch (e) {
    result = {
      ast: null,
      error: e instanceof ExpressionError ? e.message : String(e),
      vars: [],
    }
  }

  if (cache.size >= MAX_CACHE) cache.clear()
  cache.set(key, result)
  return result
}

// ──────────────────────────────────────────────
// Public API
// ──────────────────────────────────────────────

export interface EvalResult {
  value: ExprValue
  error: string | null
}

/** Evaluate an expression. Never throws. */
export function evaluate(src: string, ctx: EvalContext): EvalResult {
  if (!src || !src.trim()) return { value: undefined, error: null }

  const compiled = compile(src)
  if (compiled.error || !compiled.ast) {
    return { value: undefined, error: compiled.error ?? 'Invalid expression' }
  }

  try {
    return { value: evalNode(compiled.ast, ctx), error: null }
  } catch (e) {
    return {
      value: undefined,
      error: e instanceof ExpressionError ? e.message : String(e),
    }
  }
}

/**
 * Evaluate as a condition.
 *
 * An empty expression is true, so a rule with no condition always runs.
 * A broken expression is FALSE, never true — a typo must not silently
 * switch a branch on. The error is reported through onError.
 */
export function evaluateCondition(
  src: string | undefined,
  ctx: EvalContext,
  onError?: (message: string) => void
): boolean {
  if (!src || !src.trim()) return true
  const { value, error } = evaluate(src, ctx)
  if (error) {
    onError?.(error)
    return false
  }
  return toBool(value)
}

/** Evaluate to a number. Falls back to fallback on any error. */
export function evaluateNumber(
  src: string | undefined,
  ctx: EvalContext,
  fallback = 0
): number {
  if (!src || !src.trim()) return fallback
  const { value, error } = evaluate(src, ctx)
  if (error || value === undefined) return fallback
  return toNum(value)
}

/** Check an expression without running it. Returns null when valid. */
export function validate(src: string): string | null {
  if (!src || !src.trim()) return null
  return compile(src).error
}

/** List the variable names an expression reads. Useful for the UI. */
export function referencedVars(src: string): string[] {
  if (!src || !src.trim()) return []
  return compile(src).vars
}

/**
 * Expand {{ expression }} placeholders inside a text template.
 * Example: "Score: {{ score }} / {{ total }}"
 */
export function interpolate(template: string, ctx: EvalContext): string {
  if (!template || !template.includes('{{')) return template
  return template.replace(/\{\{([^}]*)\}\}/g, (_match, inner: string) => {
    const { value, error } = evaluate(inner.trim(), ctx)
    if (error) return '?'
    if (value === undefined) return ''
    return String(value)
  })
}

/**
 * Parse an assignment of the form "name = expression".
 * Returns null when the text is not an assignment.
 */
export function parseAssignment(src: string): { name: string; expression: string } | null {
  if (!src) return null
  // Find the first "=" that is not part of ==, !=, <=, >=
  for (let i = 0; i < src.length; i++) {
    if (src[i] !== '=') continue
    const prev = src[i - 1]
    const nextCh = src[i + 1]
    if (prev === '!' || prev === '<' || prev === '>' || prev === '=') continue
    if (nextCh === '=') continue
    const name = src.slice(0, i).trim()
    const expression = src.slice(i + 1).trim()
    if (!name || !/^[A-Za-z_$][A-Za-z0-9_$.]*$/.test(name)) return null
    return { name, expression }
  }
  return null
}
