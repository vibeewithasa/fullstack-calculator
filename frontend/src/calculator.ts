// The calculator's state model: what each key does. It performs no arithmetic;
// whenever a number has to be computed it returns a request for the backend.
import type { Operation } from './api'
import { isUnsafeInteger, parseOperand } from './validation'

export type BinaryOperation = 'add' | 'subtract' | 'multiply' | 'divide' | 'power'

export type Key =
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '.'
  | 'sign'
  | 'backspace'
  | 'clear'
  | 'equals'
  | 'sqrt'
  | 'percent'
  | BinaryOperation

/** A key, or a number pasted from the clipboard (already validated). */
export type Input = Key | { paste: string }

/** What failed. `attempted` and `key` are set when the backend call failed. */
export type Failure = { message: string; attempted?: string; key?: Key }

/** The number on the display: still being typed, or produced by a calculation. */
type Entry = { kind: 'typed'; text: string } | { kind: 'value'; value: number; label?: string }

export type State = {
  /** null: an operator was pressed and the second number has not been started. */
  entry: Entry | null
  pending: { operation: BinaryOperation; left: number } | null
  /** The last completed binary operation, for pressing equals again. */
  repeat: { operation: BinaryOperation; right: number } | null
  /** The last completed expression, such as "200 − 15% =". */
  completed: string
  /** An unsafe integer took part in this calculation. */
  imprecise: boolean
  error: Failure | null
}

export type Request = {
  operation: Operation
  operands: number[]
  /** How to show and retry the calculation if it fails. */
  retry: { attempted: string; key: Key }
  done: (result: number) => State
}

export type Step = { state: State; request?: Request }

export const INITIAL: State = {
  entry: { kind: 'typed', text: '0' },
  pending: null,
  repeat: null,
  completed: '',
  imprecise: false,
  error: null,
}

const SYMBOLS: Record<BinaryOperation, string> = {
  add: '+',
  subtract: '−',
  multiply: '×',
  divide: '÷',
  power: '^',
}

const format = (value: number) => (value < 0 ? `(${value})` : String(value))

const textOf = (entry: Entry) => (entry.kind === 'typed' ? entry.text : String(entry.value))

/** An operand as written in an expression, such as "√9" or "(-2)". */
const shown = (entry: Entry | null, value: number) =>
  (entry?.kind === 'value' && entry.label) || format(value)

const toggleSign = (text: string) => (text.startsWith('-') ? text.slice(1) : `-${text}`)

export function displayOf({ entry, pending, error }: State): string {
  // After a failure there is no result, and the last number typed is not one.
  if (error) return 'Error'
  if (entry) return textOf(entry)
  return String(pending!.left) // no entry only happens with a pending operator
}

export function expressionOf({ entry, pending, completed, error }: State): string {
  if (error?.attempted) return error.attempted
  const label = entry?.kind === 'value' ? entry.label : undefined
  if (!pending) return completed || (label ?? '')
  const start = `${format(pending.left)} ${SYMBOLS[pending.operation]}`
  return label ? `${start} ${label}` : start
}

/** The state after an input, and the request to send if one is needed. */
export function press(current: State, input: Input): Step {
  if (input === 'clear') return { state: INITIAL }

  // Equals after a failed request retries that request, so a failed percentage
  // or square root is not silently left out of the retry.
  const key = (input === 'equals' && current.error?.key) || input

  // Any key dismisses an error. The calculation is kept, so it can be fixed or retried.
  const state: State = { ...current, error: null }
  const { entry, pending } = state

  if (typeof key === 'object') return { state: pasted(state, key.paste) }

  switch (key) {
    case 'sign':
      if (!entry) return { state: { ...state, entry: { kind: 'typed', text: '-0' } } }
      if (entry.kind === 'typed') {
        return { state: { ...state, entry: { kind: 'typed', text: toggleSign(entry.text) } } }
      }
      return {
        state: {
          ...state,
          entry: { kind: 'value', value: Number(toggleSign(String(entry.value))) },
          completed: '',
        },
      }

    case 'backspace': {
      if (entry?.kind !== 'typed') return { state }
      const text = entry.text.slice(0, -1)
      return {
        state: {
          ...state,
          entry: { kind: 'typed', text: text === '' || text === '-' ? '0' : text },
        },
      }
    }

    case 'add':
    case 'subtract':
    case 'multiply':
    case 'divide':
    case 'power': {
      // No second number yet: just swap the operator.
      if (pending && !entry) {
        return { state: { ...state, pending: { ...pending, operation: key } } }
      }
      return withOperand(state, (value) => {
        const next = (left: number, base: State): State => ({
          ...base,
          entry: null,
          pending: { operation: key, left },
          completed: '',
          imprecise: base.imprecise || isUnsafeInteger(left),
        })
        if (!pending) return { state: next(value, state) }
        // Sequential evaluation: finish what is pending before starting the next.
        const attempted = `${format(pending.left)} ${SYMBOLS[pending.operation]} ${shown(entry, value)}`
        return send(
          state,
          pending.operation,
          [pending.left, value],
          { attempted, key },
          (result, base) => next(result, base),
        )
      })
    }

    case 'equals': {
      const operation = pending?.operation ?? state.repeat?.operation
      // Without a pending operator, equals repeats the last one on a result.
      if (!operation || (!pending && entry?.kind !== 'value')) return { state }
      return withOperand(state, (value) => {
        const left = pending ? pending.left : value
        const right = pending ? value : state.repeat!.right
        const rightLabel = shown(pending ? entry : null, right)
        const attempted = `${format(left)} ${SYMBOLS[operation]} ${rightLabel} =`
        return send(state, operation, [left, right], { attempted, key }, (result, base) => ({
          ...base,
          entry: { kind: 'value', value: result },
          pending: null,
          repeat: { operation, right },
          completed: attempted,
        }))
      })
    }

    case 'sqrt':
    case 'percent':
      return withOperand(state, (value) => {
        // Only + and − take a percentage of the first number; × ÷ ^ use p / 100.
        const ofBase =
          key === 'percent' && (pending?.operation === 'add' || pending?.operation === 'subtract')
        const label = key === 'sqrt' ? `√${format(value)}` : `${format(value)}%`
        const attempted = pending
          ? `${format(pending.left)} ${SYMBOLS[pending.operation]} ${label}`
          : label
        return send(
          state,
          key === 'sqrt' ? 'sqrt' : 'percentage',
          ofBase ? [value, pending.left] : [value],
          { attempted, key },
          (result, base) => ({
            ...base,
            entry: { kind: 'value', value: result, label },
            completed: '',
          }),
        )
      })

    default:
      return { state: typed(state, key, current.error !== null) }
  }
}

/** A pasted number replaces the number being entered; nothing is calculated. */
function pasted(state: State, text: string): State {
  const base = !state.pending && state.entry?.kind === 'value' ? INITIAL : state
  // Editing the digits of 1e+25 would change its size, so it acts like a result.
  const entry: Entry = text.includes('e')
    ? { kind: 'value', value: Number(text) }
    : { kind: 'typed', text }
  return { ...base, entry, completed: '' }
}

/** Digits and the decimal point. `startOver` replaces a number that just failed. */
function typed(state: State, key: string, startOver: boolean): State {
  const { entry, pending } = state
  const editing = entry?.kind === 'typed' && !startOver ? entry.text : null
  // Typing after a finished result begins a new calculation.
  const base = !pending && entry?.kind === 'value' ? INITIAL : state

  let text: string
  if (key === '.') {
    if (editing?.includes('.')) return state
    text = editing === null ? '0.' : `${editing}.`
  } else if (editing === null || editing === '0') {
    text = key
  } else {
    text = editing === '-0' ? `-${key}` : editing + key
  }
  return { ...base, entry: { kind: 'typed', text }, completed: '' }
}

/** Runs `then` with the number a key acts on, or reports why there is none. */
function withOperand(state: State, then: (value: number) => Step): Step {
  // With an operator pending and no second number, keys act on the first one.
  if (!state.entry) return then(state.pending!.left)
  if (state.entry.kind === 'value') return then(state.entry.value)
  const parsed = parseOperand(state.entry.text)
  if ('error' in parsed) return { state: { ...state, error: { message: parsed.error } } }
  return then(parsed.value)
}

/** A step that waits for the backend. The state is kept as it is until it answers. */
function send(
  state: State,
  operation: Operation,
  operands: number[],
  retry: Request['retry'],
  apply: (result: number, base: State) => State,
): Step {
  const base = { ...state, imprecise: state.imprecise || operands.some(isUnsafeInteger) }
  return {
    state,
    request: {
      operation,
      operands,
      retry,
      done: (result) => {
        const next = apply(result, base)
        return { ...next, imprecise: next.imprecise || isUnsafeInteger(result) }
      },
    },
  }
}
