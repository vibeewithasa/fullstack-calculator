import {
  Check,
  CircleAlert,
  Copy,
  Delete,
  Divide,
  Equal,
  Minus,
  Moon,
  Percent,
  Plus,
  Sun,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { displayOf, expressionOf, type Input, type Key } from './calculator'
import { useCalculator } from './useCalculator'
import { useTheme } from './useTheme'
import { isUnsafeInteger, parsePasted, PRECISION_NOTICE } from './validation'

type KeyInfo = { key: Key; label: ReactNode; name?: string; kind?: string }

const FUNCTIONS: KeyInfo[] = [
  { key: 'sqrt', label: '√x', name: 'Square root' },
  { key: 'power', label: 'xʸ', name: 'Power' },
]

const KEYPAD: KeyInfo[] = [
  { key: 'clear', label: 'AC', name: 'All clear', kind: 'utility' },
  { key: 'sign', label: '±', name: 'Toggle sign', kind: 'utility' },
  { key: 'percent', label: <Percent />, name: 'Percent', kind: 'utility' },
  { key: 'divide', label: <Divide />, name: 'Divide', kind: 'operator' },
  { key: '7', label: '7' },
  { key: '8', label: '8' },
  { key: '9', label: '9' },
  { key: 'multiply', label: <X />, name: 'Multiply', kind: 'operator' },
  { key: '4', label: '4' },
  { key: '5', label: '5' },
  { key: '6', label: '6' },
  { key: 'subtract', label: <Minus />, name: 'Subtract', kind: 'operator' },
  { key: '1', label: '1' },
  { key: '2', label: '2' },
  { key: '3', label: '3' },
  { key: 'add', label: <Plus />, name: 'Add', kind: 'operator' },
  { key: 'backspace', label: <Delete />, name: 'Backspace' },
  { key: '0', label: '0' },
  { key: '.', label: '.', name: 'Decimal point' },
  { key: 'equals', label: <Equal />, name: 'Equals', kind: 'equals' },
]

const OPERATORS: Key[] = ['add', 'subtract', 'multiply', 'divide', 'power']

// Targets that keep their own typing and pasting.
const EDITABLE = 'input, textarea, select, [contenteditable]'

const KEYBOARD: Record<string, Key> = {
  ...Object.fromEntries([...'0123456789.'].map((char) => [char, char as Key])),
  '+': 'add',
  '-': 'subtract',
  '*': 'multiply',
  '/': 'divide',
  '^': 'power',
  '%': 'percent',
  '=': 'equals',
  Enter: 'equals',
  Backspace: 'backspace',
  Escape: 'clear',
}

export function App() {
  const { state, loading, full, press } = useCalculator()
  const { theme, toggle } = useTheme()
  // The last attempt to copy, and the value it was for.
  const [copied, setCopied] = useState<{ ok: boolean; value: string } | null>(null)
  const [pasteError, setPasteError] = useState<string | null>(null)
  // Whether the user has entered something, by keyboard or pointer, since the last Tab.
  const typing = useRef(false)
  // Only the latest copy attempt may report, and not after newer input.
  const copyAttempt = useRef(0)

  const value = displayOf(state)
  const expression = expressionOf(state)
  const imprecise = state.imprecise || isUnsafeInteger(Number(value))

  function dismissCopy() {
    copyAttempt.current++
    setCopied(null)
  }

  function run(input: Input) {
    dismissCopy()
    setPasteError(null)
    press(input)
  }

  async function copy() {
    const attempt = ++copyAttempt.current
    let ok = true
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      ok = false
    }
    if (attempt === copyAttempt.current) setCopied({ ok, value })
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Tab') typing.current = false
    // Leave browser shortcuts alone. AltGr is how some layouts type ^ or *.
    const shortcut = event.ctrlKey || event.metaKey || event.altKey
    if (shortcut && !event.getModifierState('AltGraph')) return
    const key = KEYBOARD[event.key]
    if (!key) return

    const target = event.target as HTMLElement
    if (target.closest(EDITABLE)) return
    // Holding a key down repeats digits and backspace, never a calculation. This
    // also stops a focused button from clicking again and again.
    if (event.repeat && (OPERATORS.includes(key) || key === 'percent' || key === 'equals')) {
      event.preventDefault()
      return
    }
    // A button reached with Tab keeps its own Enter. Once the user is entering a
    // calculation, Enter means equals, wherever Tab left the focus.
    if (event.key === 'Enter' && target.closest('button, a') && !typing.current) return

    event.preventDefault()
    typing.current = true
    run(key)
  }

  // The clipboard is read only here, from the user's own paste.
  function onPaste(event: ClipboardEvent) {
    if ((event.target as HTMLElement).closest(EDITABLE)) return
    event.preventDefault()
    const parsed = parsePasted(event.clipboardData?.getData('text/plain') ?? '')
    if ('error' in parsed) {
      dismissCopy()
      setPasteError(parsed.error)
      return
    }
    typing.current = true
    run({ paste: parsed.text })
  }

  const latest = useRef({ onKeyDown, onPaste })
  useEffect(() => {
    latest.current = { onKeyDown, onPaste }
  })
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => latest.current.onKeyDown(event)
    const paste = (event: ClipboardEvent) => latest.current.onPaste(event)
    window.addEventListener('keydown', keydown)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('keydown', keydown)
      window.removeEventListener('paste', paste)
    }
  }, [])

  const copyMessage = copied
    ? copied.ok
      ? `Copied ${copied.value}`
      : 'Could not copy. Select the number and copy it yourself.'
    : ''

  const busyMessage = full
    ? 'Calculating… more keys are ignored until it finishes.'
    : 'Calculating…'
  const errorMessage = [state.error?.message, pasteError].filter(Boolean).join(' ')

  const keyButton = ({ key, label, name, kind }: KeyInfo) => (
    <PadButton
      key={key}
      name={name}
      className={kind}
      pressed={OPERATORS.includes(key) ? state.pending?.operation === key : undefined}
      onClick={(event) => {
        // detail counts pointer clicks; Enter and Space on a button leave it at 0.
        if (event.detail) typing.current = true
        run(key)
      }}
    >
      {label}
    </PadButton>
  )

  return (
    <main>
      <header>
        <h1>Calculator</h1>
        <PadButton
          name={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          className="icon-button"
          onClick={toggle}
        >
          {/* The icon shows the current theme; the label says what pressing does. */}
          <IconSwap icons={[Sun, Moon]} second={theme === 'dark'} />
        </PadButton>
      </header>

      <section className="display" aria-label="Calculator display">
        <p className="expression">{expression}</p>
        {/* Long values get smaller type and wrap; they are never cut. */}
        <p className={value.length > 12 ? 'value long' : 'value'} role="status" aria-label="Value">
          {value}
        </p>
        <div className="below">
          {/* The live regions stay mounted so screen readers announce changes. */}
          <div className="messages">
            <p className="muted" aria-live="polite">
              {loading ? busyMessage : copyMessage}
            </p>
            <p className="error" role="alert">
              {errorMessage && (
                <>
                  <CircleAlert />
                  {errorMessage}
                </>
              )}
            </p>
            <p className="notice" aria-live="polite">
              {imprecise && (
                <>
                  <TriangleAlert />
                  {PRECISION_NOTICE}
                </>
              )}
            </p>
          </div>
          <PadButton
            name="Copy result"
            className="icon-button copy"
            disabled={state.error !== null}
            onClick={copy}
          >
            <IconSwap
              icons={[Copy, Check]}
              second={copied?.ok === true && copied.value === value}
            />
          </PadButton>
        </div>
      </section>

      <div className="keys" aria-busy={loading}>
        <div className="functions">{FUNCTIONS.map(keyButton)}</div>
        <div className="keypad">{KEYPAD.map(keyButton)}</div>
      </div>
    </main>
  )
}

/** Two icons in one fixed slot; CSS rotates and crossfades between them. */
function IconSwap({ icons, second }: { icons: [LucideIcon, LucideIcon]; second: boolean }) {
  const [First, Second] = icons
  return (
    <span className="swap" data-second={second}>
      <First />
      <Second />
    </span>
  )
}

type PadButtonProps = {
  name?: string
  className?: string
  pressed?: boolean
  disabled?: boolean
  onClick: (event: MouseEvent) => void
  children: ReactNode
}

function PadButton({ name, className, pressed, disabled, onClick, children }: PadButtonProps) {
  return (
    <button
      type="button"
      className={className}
      aria-label={name}
      aria-pressed={pressed}
      disabled={disabled}
      // A click must not move focus, or the next Enter would press this button again.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
