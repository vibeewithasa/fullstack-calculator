import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import page from '../index.html?raw'
import { REQUEST_TIMEOUT_MS } from './api'
import { App } from './App'
import { MAX_QUEUED } from './useCalculator'
import { THEME_KEY } from './useTheme'
import { MAX_PASTE_LENGTH, PRECISION_NOTICE } from './validation'

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation(fakeBackend)
  vi.stubGlobal('fetch', fetchMock)
  localStorage.clear()
  delete document.documentElement.dataset.theme
})

function reply(body: unknown, status = 200) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
}

/** Stands in for the Go API. The app itself never calculates. */
async function fakeBackend(_url: unknown, init?: RequestInit) {
  const { operation, operands } = JSON.parse(String(init?.body)) as {
    operation: string
    operands: [number, number?]
  }
  const [a, b = NaN] = operands
  if (operation === 'divide' && b === 0) {
    return reply({ error: { message: 'Cannot divide by zero.' } }, 422)
  }
  if (operation === 'sqrt' && a < 0) {
    return reply({ error: { message: 'Cannot take the square root of a negative number.' } }, 422)
  }
  const results: Record<string, number> = {
    add: a + b,
    subtract: a - b,
    multiply: a * b,
    divide: a / b,
    power: a ** b,
    sqrt: Math.sqrt(a),
    percentage: operands.length === 1 ? a / 100 : (a * b) / 100,
  }
  return reply({ result: results[operation] })
}

const sent = () =>
  fetchMock.mock.calls.map((call) => {
    const { operation, operands } = JSON.parse(String(call[1]?.body)) as {
      operation: string
      operands: number[]
    }
    return [operation, ...operands]
  })

const value = () => screen.getByRole('status', { name: 'Value' }).textContent
const expression = () => document.querySelector('.expression')!.textContent
const alert = () => screen.getByRole('alert')
const button = (name: string) => screen.getByRole('button', { name })
/** Whether a button's icon slot is showing its second icon. */
const swapped = (name: string) => button(name).querySelector<HTMLElement>('.swap')!.dataset.second

const idle = () => waitFor(() => expect(screen.queryByText('Calculating…')).not.toBeInTheDocument())

function setup() {
  const view = render(<App />)
  const user = userEvent.setup()
  /** Types on the physical keyboard, then waits for the backend. */
  const keys = async (text: string) => {
    await user.keyboard(text)
    await idle()
  }
  /** Clicks keypad buttons by accessible name, then waits for the backend. */
  const tap = async (...names: string[]) => {
    for (const name of names) await user.click(button(name))
    await idle()
  }
  return { ...view, user, keys, tap }
}

describe('required calculation sequences', () => {
  it.each([
    ['8+5=', '13', [['add', 8, 5]]],
    ['12*3=', '36', [['multiply', 12, 3]]],
    ['2^8=', '256', [['power', 2, 8]]],
    [
      '5+3=*2=',
      '16',
      [
        ['add', 5, 3],
        ['multiply', 8, 2],
      ],
    ],
    [
      '5+2===',
      '11',
      [
        ['add', 5, 2],
        ['add', 7, 2],
        ['add', 9, 2],
      ],
    ],
    [
      '2+3*4=',
      '20',
      [
        ['add', 2, 3],
        ['multiply', 5, 4],
      ],
    ],
    ['15%', '0.15', [['percentage', 15]]],
    [
      '200*15%=',
      '30',
      [
        ['percentage', 15],
        ['multiply', 200, 0.15],
      ],
    ],
    [
      '200+15%=',
      '230',
      [
        ['percentage', 15, 200],
        ['add', 200, 30],
      ],
    ],
    [
      '200-15%=',
      '170',
      [
        ['percentage', 15, 200],
        ['subtract', 200, 30],
      ],
    ],
    [
      '200/10%=',
      '2000',
      [
        ['percentage', 10],
        ['divide', 200, 0.1],
      ],
    ],
    [
      '9-4/5=',
      '1',
      [
        ['subtract', 9, 4],
        ['divide', 5, 5],
      ],
    ],
  ])('%s shows %s', async (typed, expected, requests) => {
    const { keys } = setup()

    await keys(typed)

    expect(value()).toBe(expected)
    expect(sent()).toEqual(requests)
  })

  it('works by clicking, with square root and power', async () => {
    const { tap } = setup()

    await tap('1', '4', '4', 'Square root')
    expect(value()).toBe('12')
    expect(expression()).toBe('√144')

    await tap('All clear', '2', 'Power', '8', 'Equals')
    expect(value()).toBe('256')
    expect(expression()).toBe('2 ^ 8 =')

    await tap(
      'All clear',
      '9',
      'Add',
      '1',
      'Subtract',
      '2',
      'Multiply',
      '3',
      'Divide',
      '4',
      'Equals',
    )
    expect(value()).toBe('6')
  })

  it('shows the pending operation and the completed percentage expression', async () => {
    const { keys } = setup()

    await keys('200-')
    expect(expression()).toBe('200 −')
    expect(value()).toBe('200')

    await keys('15%')
    expect(expression()).toBe('200 − 15%')
    expect(value()).toBe('30')

    await keys('=')
    expect(expression()).toBe('200 − 15% =')
    expect(value()).toBe('170')
  })

  it('shows and reuses whatever the backend answers', async () => {
    // Deliberately not arithmetic: a result computed in the browser would differ.
    fetchMock.mockImplementation(async () => reply({ result: 42 }))
    const { keys } = setup()

    await keys('2+3*4=')
    expect(value()).toBe('42')

    await keys('+10%=')

    expect(sent()).toEqual([
      ['add', 2, 3],
      ['multiply', 42, 4],
      ['percentage', 10, 42],
      ['add', 42, 42],
    ])
  })

  it('sends a plain JSON POST', async () => {
    const { keys } = setup()

    await keys('1+2=')

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      '/api/calculate',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"operation":"add","operands":[1,2]}',
      }),
    )
  })
})

describe('incomplete and repeated operations', () => {
  it('replaces the operator until the second number is started', async () => {
    const { keys } = setup()

    await keys('6+-*')
    expect(expression()).toBe('6 ×')
    expect(sent()).toEqual([])

    await keys('7=')
    expect(sent()).toEqual([['multiply', 6, 7]])
  })

  it.each([
    ['5+=', [['add', 5, 5]]],
    ['200+%', [['percentage', 200, 200]]],
  ])('%s uses the first number as the missing second one', async (typed, requests) => {
    const { keys } = setup()

    await keys(typed)

    expect(sent()).toEqual(requests)
  })

  it('applies square root to the number being entered, keeping the pending operation', async () => {
    const { keys, tap } = setup()

    await keys('2+9')
    await tap('Square root')
    expect(expression()).toBe('2 + √9')
    expect(value()).toBe('3')

    await keys('=')
    expect(value()).toBe('5')
    expect(expression()).toBe('2 + √9 =')
  })

  it('takes square root of the first number when no second one was entered', async () => {
    const { keys, tap } = setup()

    await keys('9+')
    await tap('Square root')
    await keys('=')

    expect(sent()).toEqual([
      ['sqrt', 9],
      ['add', 9, 3],
    ])
  })

  it('applies a repeated percentage to the number on the display', async () => {
    const { keys } = setup()

    await keys('15%%')
    expect(value()).toBe('0.0015')
    expect(expression()).toBe('0.15%')

    await keys('{Escape}200+15%%')
    expect(sent().slice(2)).toEqual([
      ['percentage', 15, 200],
      ['percentage', 30, 200],
    ])
    expect(value()).toBe('60')
  })

  it('converts a percentage to a decimal before power', async () => {
    const { keys } = setup()

    await keys('4^50%=')

    expect(sent()).toEqual([
      ['percentage', 50],
      ['power', 4, 0.5],
    ])
    expect(value()).toBe('2')
  })

  it('handles negative and over-one-hundred percentages', async () => {
    const { keys, tap } = setup()

    await keys('50+10')
    await tap('Toggle sign', 'Percent')
    expect(expression()).toBe('50 + (-10)%')
    await keys('={Escape}40*150%=')

    expect(sent()).toEqual([
      ['percentage', -10, 50],
      ['add', 50, -5],
      ['percentage', 150],
      ['multiply', 40, 1.5],
    ])
  })

  it('does nothing when equals has nothing to do', async () => {
    const { keys, tap } = setup()

    await keys('=7=')
    await tap('Square root')
    expect(sent()).toEqual([['sqrt', 7]])

    // A typed number after a result is a new calculation: nothing to repeat.
    await keys('{Escape}5+2=10=')
    expect(value()).toBe('10')
    expect(sent()).toHaveLength(2)
  })

  it('repeats the last operation on a result changed by a unary key', async () => {
    const { keys, tap } = setup()

    await keys('3+1=')
    await tap('Square root')
    await keys('=')

    expect(sent().at(-1)).toEqual(['add', 2, 1])
  })
})

describe('entering and editing numbers', () => {
  it('builds one decimal number without duplicate points or leading zeros', async () => {
    const { keys } = setup()

    await keys('007')
    expect(value()).toBe('7')
    await keys('.5.2')
    expect(value()).toBe('7.52')
    await keys('{Escape}.5')
    expect(value()).toBe('0.5')
  })

  it('starts the second number with a point', async () => {
    const { keys } = setup()

    await keys('1+.5=')

    expect(sent()).toEqual([['add', 1, 0.5]])
  })

  it('removes entered digits with backspace, but leaves results alone', async () => {
    const { keys, tap } = setup()

    await keys('123{Backspace}')
    expect(value()).toBe('12')
    await tap('Backspace', 'Backspace', 'Backspace')
    expect(value()).toBe('0')

    await keys('6*7={Backspace}')
    expect(value()).toBe('42')

    // After an operator there is no entered digit to remove.
    await keys('+{Backspace}')
    expect(value()).toBe('42')
    expect(expression()).toBe('42 +')
  })

  it('toggles the sign of an entry, a result and a number about to be typed', async () => {
    const { keys, tap } = setup()

    await tap('5', 'Toggle sign')
    expect(value()).toBe('-5')
    await tap('Toggle sign')
    expect(value()).toBe('5')
    await tap('Toggle sign', 'Backspace')
    expect(value()).toBe('0')

    await keys('{Escape}8+1=')
    await tap('Toggle sign')
    expect(value()).toBe('-9')

    await keys('*')
    await tap('Toggle sign')
    expect(value()).toBe('-0')
    await keys('2=')
    expect(sent().at(-1)).toEqual(['multiply', -9, -2])
  })

  it('keeps a typed minus zero while the digit is added', async () => {
    const { tap } = setup()

    await tap('Toggle sign', '3')

    expect(value()).toBe('-3')
  })

  it('starts a new calculation when a digit follows a result', async () => {
    const { keys } = setup()

    await keys('5+2=4')

    expect(value()).toBe('4')
    expect(expression()).toBe('')
    await keys('=')
    expect(sent()).toHaveLength(1)
  })

  it('clears everything with AC', async () => {
    const { keys, tap } = setup()

    await keys('5+2=*3')
    await tap('All clear')

    expect(value()).toBe('0')
    expect(expression()).toBe('')
    await keys('=')
    expect(sent()).toHaveLength(1)
  })
})

describe('keyboard', () => {
  it('supports Enter, Backspace and Escape', async () => {
    const { keys } = setup()

    await keys('12{Backspace}+4{Enter}')
    expect(value()).toBe('5')
    await keys('{Escape}')
    expect(value()).toBe('0')
  })

  it('leaves browser shortcuts and other controls alone', () => {
    render(<App />)
    const field = document.body.appendChild(document.createElement('input'))

    for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) {
      fireEvent.keyDown(document.body, { key: '5', [modifier]: true })
    }
    fireEvent.keyDown(document.body, { key: 'a' })
    fireEvent.keyDown(field, { key: '5' })

    expect(value()).toBe('0')
    field.remove()
  })

  it('accepts characters typed with AltGr', () => {
    render(<App />)

    fireEvent.keyDown(document.body, { key: '8' })
    fireEvent.keyDown(document.body, {
      key: '^',
      ctrlKey: true,
      altKey: true,
      modifierAltGraph: true,
    })

    expect(expression()).toBe('8 ^')
  })

  it('does not repeat a calculation while a key is held down', async () => {
    const { keys } = setup()
    await keys('1+1=')

    for (const key of ['Enter', '=', '%', '+', '*']) {
      fireEvent.keyDown(document.body, { key, repeat: true })
    }
    await idle()

    expect(sent()).toHaveLength(1)
  })

  it('keeps focus where it was on click, so Enter does not press the button again', async () => {
    const { keys, tap } = setup()

    await tap('7')
    expect(document.body).toHaveFocus()
    await keys('{Enter}')

    expect(value()).toBe('7')
  })

  it('lets a button reached with Tab handle Enter and Space itself', async () => {
    const { user, keys } = setup()

    await user.tab()
    expect(button('Switch to dark theme')).toHaveFocus()
    await keys('{Enter}')
    expect(document.documentElement.dataset.theme).toBe('dark')

    await user.tab() // Copy
    await user.tab() // Square root
    await user.tab() // Power
    await user.tab() // All clear
    await user.tab() // Toggle sign
    await user.tab() // Percent
    await user.tab() // Divide
    await user.tab()
    expect(button('7')).toHaveFocus()
    await keys('{Enter}')
    expect(value()).toBe('7')
    await keys(' ')
    expect(value()).toBe('77')
  })

  it('treats Enter as equals once a calculation is being typed on a focused key', async () => {
    const { user, keys } = setup()

    act(() => button('7').focus())
    await user.keyboard('{Enter}')
    await keys('+3{Enter}')

    expect(value()).toBe('10')
    expect(sent()).toEqual([['add', 7, 3]])
  })

  async function tabTo(user: ReturnType<typeof userEvent.setup>, name: string) {
    for (let i = 0; i < 30 && document.activeElement !== button(name); i++) await user.tab()
    expect(button(name)).toHaveFocus()
  }

  it.each(['7', '2', 'Switch to dark theme', 'Copy result'])(
    'treats Enter as equals after keys are clicked while Tab focus is on %s',
    async (focused) => {
      const { user, keys, tap } = setup()

      await tabTo(user, focused)
      await tap('2', 'Add', '3')
      expect(button(focused)).toHaveFocus()
      await keys('{Enter}')

      expect(value()).toBe('5')
      expect(sent()).toEqual([['add', 2, 3]])
      expect(document.documentElement.dataset.theme).toBeUndefined()
    },
  )

  it('gives Enter back to the focused button when the user returns to Tab', async () => {
    const { user, keys, tap } = setup()

    await tap('2')
    await tabTo(user, '7')
    await keys('{Enter}')
    await keys('{Enter}') // keyboard activation is not pointer input
    expect(value()).toBe('277')

    await tap('1')
    await keys('{Enter}') // equals, with nothing pending
    expect(value()).toBe('2771')

    await keys(' ') // Space still presses the focused button
    expect(value()).toBe('27717')
  })
})

describe('waiting for the backend', () => {
  it('applies keys pressed meanwhile, in order', async () => {
    const first = Promise.withResolvers<Response>()
    fetchMock.mockReturnValueOnce(first.promise)
    const { user } = setup()

    await user.keyboard('2+3+4=')

    expect(fetchMock).toHaveBeenCalledOnce()
    expect(screen.getByText('Calculating…')).toBeInTheDocument()
    expect(expression()).toBe('2 +')
    expect(value()).toBe('3')

    await act(async () => first.resolve(reply({ result: 5 })))
    await idle()

    expect(value()).toBe('9')
    expect(sent()).toEqual([
      ['add', 2, 3],
      ['add', 5, 4],
    ])
  })

  it('still counts an equals that follows other waiting keys', async () => {
    const response = Promise.withResolvers<Response>()
    fetchMock.mockReturnValueOnce(response.promise)
    const { user } = setup()

    await user.keyboard('1+1=+3=')
    await act(async () => response.resolve(reply({ result: 2 })))
    await idle()

    expect(value()).toBe('5')
  })

  it('cancels on clear, and ignores the late answer', async () => {
    const response = Promise.withResolvers<Response>()
    fetchMock.mockReturnValueOnce(response.promise)
    const { user, keys } = setup()

    await user.keyboard('8/2=+1')
    await keys('{Escape}')
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true)

    await keys('6')
    await act(async () => response.resolve(reply({ result: 4 })))

    expect(value()).toBe('6')
    expect(expression()).toBe('')
    expect(sent()).toHaveLength(1)
  })

  it('ignores a cancelled request that fails late', async () => {
    const response = Promise.withResolvers<Response>()
    fetchMock.mockReturnValueOnce(response.promise)
    const { user, keys } = setup()

    await user.keyboard('1+1=')
    await keys('{Escape}')
    await act(async () => response.reject(new TypeError('Failed to fetch')))

    expect(alert()).toBeEmptyDOMElement()
  })

  it('drops the waiting keys when the request fails', async () => {
    const response = Promise.withResolvers<Response>()
    fetchMock.mockReturnValueOnce(response.promise)
    const { user } = setup()

    await user.keyboard('1+2+3=')
    await act(async () => response.resolve(reply('', 502)))
    await idle()

    expect(alert()).toHaveTextContent('unavailable')
    expect(value()).toBe('Error')
    expect(expression()).toBe('1 + 2')
    expect(sent()).toHaveLength(1)
  })

  it('gives up on a request that takes too long', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
        }),
    )
    render(<App />)
    for (const key of ['1', '+', '2', '=']) fireEvent.keyDown(document.body, { key })

    await act(() => vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS))

    expect(alert()).toHaveTextContent('The request took too long.')
    vi.useRealTimers()
  })

  it('cancels the request when the calculator is removed', async () => {
    fetchMock.mockReturnValue(new Promise(() => {}))
    const { user, unmount } = setup()

    await user.keyboard('1+1=')
    unmount()

    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true)
  })
})

describe('errors and recovery', () => {
  it('reports division by zero, then accepts a corrected number', async () => {
    const { keys } = setup()

    await keys('10/0=')
    expect(alert()).toHaveTextContent('Cannot divide by zero.')
    expect(value()).toBe('Error')
    expect(expression()).toBe('10 ÷ 0 =')

    await keys('2')
    expect(alert()).toBeEmptyDOMElement()
    expect(expression()).toBe('10 ÷')
    expect(value()).toBe('2')

    await keys('=')
    expect(value()).toBe('5')
  })

  it('replaces a number that failed instead of appending to it', async () => {
    const { keys, tap } = setup()

    await tap('4', 'Toggle sign', 'Square root')
    expect(alert()).toHaveTextContent('square root of a negative number')
    expect(value()).toBe('Error')
    expect(expression()).toBe('√(-4)')

    await keys('9')
    expect(value()).toBe('9')
  })

  it('keeps the calculation so equals can retry it', async () => {
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')))
    const { keys } = setup()

    await keys('6*7=')
    expect(alert()).toHaveTextContent('unavailable')

    await keys('=')
    expect(value()).toBe('42')
    expect(alert()).toBeEmptyDOMElement()
  })

  it.each(['', '   '])('explains an API error whose message is %j', async (message) => {
    fetchMock.mockResolvedValueOnce(reply({ error: { message } }, 400))
    const { keys } = setup()

    await keys('1+2=')

    expect(alert()).toHaveTextContent('The server sent an unexpected response. Try again.')
  })

  it.each([
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch')), /unavailable/],
    ['an empty proxy error', () => Promise.resolve(reply('', 502)), /unavailable/],
    ['an HTML error page', () => Promise.resolve(reply('<h1>Oops</h1>', 404)), /unexpected/],
    ['a non-JSON success', () => Promise.resolve(reply('<h1>Hi</h1>')), /unexpected/],
    ['a wrong result type', () => Promise.resolve(reply({ result: '5' })), /unexpected/],
    ['a missing result', () => Promise.resolve(reply({})), /unexpected/],
  ])('explains %s', async (_name, respond, message) => {
    fetchMock.mockImplementation(respond)
    const { keys } = setup()

    await keys('1+2=')

    expect(alert()).toHaveTextContent(message)
    expect(value()).toBe('Error')
    expect(expression()).toBe('1 + 2 =')
  })

  it.each(['=', '+', '%'])('rejects a number too large to represent (%s)', async (key) => {
    render(<App />)
    fireEvent.keyDown(document.body, { key: '1' })
    fireEvent.keyDown(document.body, { key: '+' })
    for (let i = 0; i < 400; i++) fireEvent.keyDown(document.body, { key: '9' })
    expect(value()).toBe('9'.repeat(400)) // shown in full

    fireEvent.keyDown(document.body, { key })

    expect(alert()).toHaveTextContent('This number is too large.')
    expect(value()).toBe('Error')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('showing a failed calculation', () => {
  it('shows Error, keeps the message, and offers nothing to copy', async () => {
    const { keys, tap } = setup()
    await navigator.clipboard.writeText('untouched')

    await keys('10/0=')

    expect(value()).toBe('Error')
    expect(expression()).toBe('10 ÷ 0 =')
    expect(alert()).toHaveTextContent('Cannot divide by zero.')
    expect(alert().querySelector('svg')).toBeInTheDocument()
    expect(button('Copy result')).toBeDisabled()
    await tap('Copy result')
    expect(await navigator.clipboard.readText()).toBe('untouched')

    await tap('All clear')
    expect(value()).toBe('0')
    expect(expression()).toBe('')
    expect(alert()).toBeEmptyDOMElement()
    expect(button('Copy result')).toBeEnabled()
  })

  it.each([
    ['10/0+', '10 ÷ 0'],
    ['10/0%', '10 ÷ 0%'],
  ])('shows the attempted expression for %s', async (typed, attempted) => {
    fetchMock.mockImplementation(async () => reply('', 502))
    const { keys } = setup()

    await keys(typed)

    expect(value()).toBe('Error')
    expect(expression()).toBe(attempted)
  })

  it.each([
    ['percentage', '200+15%', '200 + 15%', '30', '230'],
    ['operator', '2+3*', '2 + 3', '5', '25'],
  ])('retries a failed %s with equals, not without it', async (_n, typed, attempted, one, two) => {
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')))
    const { keys } = setup()

    await keys(typed)
    expect(value()).toBe('Error')
    expect(expression()).toBe(attempted)

    await keys('=')
    expect(value()).toBe(one)
    await keys('=')
    expect(value()).toBe(two)
  })

  it('shows the number again when it is edited after a failure', async () => {
    const { tap } = setup()

    await tap('4', 'Toggle sign', 'Square root')
    await tap('Toggle sign')

    expect(value()).toBe('4')
    expect(alert()).toBeEmptyDOMElement()
  })
})

describe('pasting a number', () => {
  it.each([
    ['42', '42'],
    ['  -12.5\n', '-12.5'],
    ['+3', '3'],
    ['.5', '0.5'],
    ['-.5', '-0.5'],
    ['3.', '3.'],
    ['0.1234567890123456789', '0.1234567890123456789'],
    ['1.5053411111487448e+25', '1.5053411111487448e+25'],
    ['-1e-7', '-1e-7'],
  ])('accepts %j without calculating', async (text, shown) => {
    const { user } = setup()

    await user.paste(text)

    expect(value()).toBe(shown)
    expect(alert()).toBeEmptyDOMElement()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    '',
    '   ',
    '2+2',
    '1 2',
    '1\n2',
    '1,5',
    '1_000',
    '--5',
    '5%',
    '$5',
    '0x1F',
    '0b1',
    'Infinity',
    'NaN',
    'e',
    '1e5',
    '1E+25',
    '1.50e+25',
    '1e+400',
    '1e-400',
  ])('rejects %j and leaves the display alone', async (text) => {
    const { user, keys } = setup()
    await keys('7')

    await user.paste(text)

    expect(alert()).toHaveTextContent('Paste a single number')
    expect(value()).toBe('7')
    await keys('1')
    expect(alert()).toBeEmptyDOMElement()
    expect(value()).toBe('71')
  })

  it.each([
    ['9'.repeat(MAX_PASTE_LENGTH), 'too large'],
    ['1'.repeat(MAX_PASTE_LENGTH + 1), 'too long'],
  ])('rejects an oversized number (%#)', async (text, message) => {
    const { user } = setup()

    await user.paste(text)

    expect(alert()).toHaveTextContent(message)
    expect(value()).toBe('0')
  })

  it('warns about a pasted unsafe integer and keeps every digit', async () => {
    const { user } = setup()

    await user.paste('9007199254740993')

    expect(value()).toBe('9007199254740993')
    expect(screen.getByText(PRECISION_NOTICE)).toBeInTheDocument()
  })

  it('fills the second number, and replaces a finished result', async () => {
    const { user, keys } = setup()

    await keys('8+')
    await user.paste('5')
    expect(expression()).toBe('8 +')
    await keys('=')
    expect(value()).toBe('13')

    await user.paste('4')
    expect(expression()).toBe('')
    await keys('=')
    expect(sent()).toEqual([['add', 8, 5]])
  })

  it('can be edited like a typed number', async () => {
    const { user, keys, tap } = setup()

    await user.paste('12.5')
    await keys('{Backspace}')
    await tap('Toggle sign')
    expect(value()).toBe('-12.')
    await keys('{Escape}')
    expect(value()).toBe('0')
  })

  it('treats scientific notation like a result, so its size cannot be edited', async () => {
    const { user, keys, tap } = setup()

    await user.paste('1.5e+25')
    await keys('{Backspace}')
    expect(value()).toBe('1.5e+25')
    await tap('Toggle sign')
    expect(value()).toBe('-1.5e+25')
    await keys('*2=')
    expect(sent()).toEqual([['multiply', -1.5e25, 2]])

    await user.paste('1.5e+25')
    await keys('4')
    expect(value()).toBe('4')
  })

  it('recovers from a failure', async () => {
    const { user, keys } = setup()
    await keys('10/0=')

    await user.paste('2')
    expect(value()).toBe('2')
    expect(alert()).toBeEmptyDOMElement()
    await keys('=')
    expect(value()).toBe('5')
  })

  it('waits its turn behind a pending calculation', async () => {
    const release = holdBackend()
    const { user } = setup()

    await user.keyboard('2+3+')
    await user.paste('10')
    await user.keyboard('=')
    expect(sent()).toEqual([['add', 2, 3]])

    await release()
    await release()
    await idle()

    expect(value()).toBe('15')
    expect(sent()).toEqual([
      ['add', 2, 3],
      ['add', 5, 10],
    ])
  })

  it('treats a paste without text as invalid', () => {
    render(<App />)

    fireEvent.paste(document.body)

    expect(alert()).toHaveTextContent('Paste a single number')
  })

  it('leaves other fields to paste for themselves', async () => {
    const { user } = setup()
    const field = document.body.appendChild(document.createElement('input'))

    await user.click(field)
    await user.paste('55')

    expect(field).toHaveValue('55')
    expect(value()).toBe('0')
    field.remove()
  })
})

/** Holds every response back; the returned function lets the oldest one through. */
function holdBackend() {
  const waiting: (() => void)[] = []
  fetchMock.mockImplementation(async (url, init) => {
    await new Promise<void>((resolve) => waiting.push(resolve))
    return fakeBackend(url, init)
  })
  return async () => {
    await waitFor(() => expect(waiting.length).toBeGreaterThan(0))
    await act(async () => waiting.shift()!())
  }
}

describe('rapid input while the backend is slow', () => {
  it.each([
    ['5+2===', '11', 3],
    ['2+3*4=', '20', 2],
    ['200+15%=', '230', 2],
    ['200-15%=', '170', 2],
    ['200*15%=', '30', 2],
  ])('%s still shows %s', async (typed, expected, requests) => {
    const release = holdBackend()
    const { user } = setup()

    await user.keyboard(typed)
    expect(sent()).toHaveLength(1) // the rest are waiting

    for (let i = 0; i < requests; i++) await release()
    await idle()

    expect(value()).toBe(expected)
    expect(sent()).toHaveLength(requests)
  })

  it('counts every click, keeping unary and binary keys in order', async () => {
    const release = holdBackend()
    const { user } = setup()

    for (const name of ['8', '1', 'Square root', 'Square root', 'Add', '1', 'Equals', 'Equals']) {
      await user.click(button(name))
    }
    for (let i = 0; i < 4; i++) await release()
    await idle()

    expect(value()).toBe('5')
    expect(sent()).toEqual([
      ['sqrt', 81],
      ['sqrt', 9],
      ['add', 3, 1],
      ['add', 4, 1],
    ])
  })

  it('sends one request per Enter on a focused key, and none while it is held', async () => {
    const { user, keys } = setup()
    await keys('1+1')
    act(() => button('Equals').focus())

    await keys('{Enter}')
    // false: the default click is cancelled, so holding Enter cannot repeat it.
    expect(fireEvent.keyDown(button('Equals'), { key: 'Enter', repeat: true })).toBe(false)
    expect(sent()).toHaveLength(1)

    await user.tab()
    await user.tab({ shift: true })
    await keys('{Enter}')
    expect(sent()).toHaveLength(2)
  })

  it('drops everything waiting on AC', async () => {
    const release = holdBackend()
    const { user } = setup()

    await user.keyboard('5+2===')
    await user.keyboard('{Escape}')
    await release()

    expect(value()).toBe('0')
    expect(sent()).toHaveLength(1)
  })

  it('does not run waiting keys against a failed calculation', async () => {
    const release = holdBackend()
    const { user } = setup()

    await user.keyboard('1/0=+5==')
    await release()
    await idle()

    expect(value()).toBe('Error')
    expect(sent()).toEqual([['divide', 1, 0]])
  })

  it('ignores keys past the limit, and says so', async () => {
    const release = holdBackend()
    const { user, keys } = setup()

    await user.keyboard('1+1=')
    await user.keyboard('='.repeat(MAX_QUEUED + 5))
    expect(screen.getByText(/more keys are ignored/)).toBeInTheDocument()

    for (let i = 0; i <= MAX_QUEUED; i++) await release()
    await idle()

    expect(value()).toBe(String(2 + MAX_QUEUED))
    expect(sent()).toHaveLength(MAX_QUEUED + 1)

    // Once drained, keys count again.
    await keys('7')
    expect(value()).toBe('7')
  })
})

describe('precision notice', () => {
  const notice = () => screen.queryByText(PRECISION_NOTICE)

  it('warns without blocking, and shows the operands actually sent', async () => {
    const { keys } = setup()

    await keys('9007199254740993')
    expect(notice()).toBeInTheDocument()
    expect(value()).toBe('9007199254740993')

    await keys('-9007199254740992=')

    expect(sent()).toEqual([['subtract', 9007199254740992, 9007199254740992]])
    expect(expression()).toBe('9007199254740992 − 9007199254740992 =')
    // The result is a safe 0, but it came from rounded numbers.
    expect(value()).toBe('0')
    expect(notice()).toBeInTheDocument()

    await keys('+1=')
    expect(notice()).toBeInTheDocument()

    await keys('2')
    expect(notice()).not.toBeInTheDocument()
  })

  it('says nothing at the safe integer limit, and follows backspace', async () => {
    const { keys } = setup()

    await keys('9007199254740991')
    expect(notice()).not.toBeInTheDocument()
    await keys('{Escape}90071992547409920')
    expect(notice()).toBeInTheDocument()
    await keys('{Backspace}{Backspace}')
    expect(notice()).not.toBeInTheDocument()
  })

  it('warns about a large result and shows it in full', async () => {
    fetchMock.mockResolvedValueOnce(reply({ result: 1.219326311370218e35 }))
    const { keys } = setup()

    await keys('2*3=')

    expect(value()).toBe('1.219326311370218e+35')
    expect(notice()).toBeInTheDocument()
  })
})

describe('icons', () => {
  it('are decorative, so each button is announced once by its name', async () => {
    const { keys } = setup()
    await keys('10/0=') // shows the error icon

    const icons = [...document.querySelectorAll('svg')]
    expect(icons.length).toBeGreaterThan(10)
    for (const icon of icons) expect(icon).toHaveAttribute('aria-hidden', 'true')
  })

  it('can be clicked directly without taking focus from the keyboard', async () => {
    const { user, keys } = setup()

    await keys('8')
    await user.click(button('Add').querySelector('svg')!)
    await keys('5{Enter}')

    expect(value()).toBe('13')
    expect(document.body).toHaveFocus()
  })

  it('marks the pending operator as selected', async () => {
    const { keys, tap } = setup()
    const selected = () =>
      screen.queryAllByRole('button', { pressed: true }).map((b) => b.getAttribute('aria-label'))

    expect(selected()).toEqual([])
    await keys('8*')
    expect(selected()).toEqual(['Multiply'])
    await tap('Power')
    expect(selected()).toEqual(['Power'])
    await keys('2=')
    expect(selected()).toEqual([])
  })
})

describe('copying the result', () => {
  it('copies the number on the display and says so until the next key', async () => {
    const { keys, tap } = setup()

    await keys('8+5=')
    await tap('Copy result')

    expect(await navigator.clipboard.readText()).toBe('13')
    expect(screen.getByText('Copied 13')).toBeInTheDocument()
    expect(swapped('Copy result')).toBe('true') // the check mark

    await keys('1')
    expect(screen.queryByText('Copied 13')).not.toBeInTheDocument()
    expect(swapped('Copy result')).toBe('false')
  })

  it('drops the check mark when the number changes by itself', async () => {
    const response = Promise.withResolvers<Response>()
    fetchMock.mockReturnValueOnce(response.promise)
    const { user } = setup()

    await user.keyboard('2+3=')
    await user.click(button('Copy result'))
    expect(swapped('Copy result')).toBe('true')

    await act(async () => response.resolve(reply({ result: 5 })))
    await idle()

    expect(swapped('Copy result')).toBe('false')
  })

  it('explains a refused clipboard', async () => {
    const { tap } = setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denied'))

    await tap('Copy result')

    expect(screen.getByText(/Could not copy/)).toBeInTheDocument()
    expect(swapped('Copy result')).toBe('false')
  })

  /** Leaves each clipboard write pending until the test settles it. */
  function holdClipboard() {
    const writes: PromiseWithResolvers<void>[] = []
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(() => {
      writes.push(Promise.withResolvers<void>())
      return writes.at(-1)!.promise
    })
    return {
      succeed: (index: number) => act(async () => writes[index].resolve()),
      fail: (index: number) => act(async () => writes[index].reject(new Error('denied'))),
    }
  }

  const feedback = () => screen.queryByText(/^Copied |^Could not copy/)

  it.each(['succeed', 'fail'] as const)(
    'stays quiet when a write that was cleared by AC goes on to %s',
    async (outcome) => {
      const { tap } = setup()
      const clipboard = holdClipboard()

      await tap('8', 'Copy result', 'All clear')
      await clipboard[outcome](0)

      expect(value()).toBe('0')
      expect(feedback()).not.toBeInTheDocument()
      expect(swapped('Copy result')).toBe('false')
    },
  )

  it('stays quiet when the write ends after a rejected paste', async () => {
    const { tap } = setup()
    const clipboard = holdClipboard()

    await tap('8', 'Copy result')
    fireEvent.paste(document.body, { clipboardData: { getData: () => '2+2' } })
    await clipboard.succeed(0)

    expect(feedback()).not.toBeInTheDocument()
  })

  it.each([
    ['succeed', 'fail', /^Could not copy/],
    ['fail', 'succeed', /^Copied 8/],
  ] as const)(
    'keeps the newer result when an older write goes on to %s',
    async (older, newer, message) => {
      const { tap } = setup()
      const clipboard = holdClipboard()

      await tap('8', 'Copy result', 'Copy result')
      await clipboard[newer](1)
      await clipboard[older](0)

      expect(screen.getByText(message)).toBeInTheDocument()
    },
  )
})

describe('theme', () => {
  const chosen = () => document.documentElement.dataset.theme

  function stubSystem(dark: boolean) {
    const listeners = new Set<() => void>()
    const query = {
      matches: dark,
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    }
    vi.stubGlobal('matchMedia', () => query)
    return (next: boolean) => {
      query.matches = next
      act(() => listeners.forEach((listener) => listener()))
    }
  }

  describe('browser theme color', () => {
    const light = '#f2f1ec'
    const dark = '#101412'
    const colors = () =>
      [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map(
        (meta) => meta.content,
      )

    beforeEach(() => {
      document.head.innerHTML = page.match(/<meta name="theme-color"[^>]*>/g)!.join('')
    })

    it('uses the page background of each theme', () => {
      expect(colors()).toEqual([light, dark])
    })

    it('follows a chosen theme, and the system until then', async () => {
      const { tap } = setup()
      expect(colors()).toEqual([light, dark]) // each applies by its media query

      await tap('Switch to dark theme')
      expect(colors()).toEqual([dark, dark])
      await tap('Switch to light theme')
      expect(colors()).toEqual([light, light])
    })

    it('keeps a stored choice after a reload', () => {
      localStorage.setItem(THEME_KEY, 'dark')

      render(<App />)

      expect(colors()).toEqual([dark, dark])
    })

    it('is set before the app loads', () => {
      localStorage.setItem(THEME_KEY, 'light')

      new Function(/<script>([\s\S]*?)<\/script>/.exec(page)![1])()

      expect(colors()).toEqual([light, light])
    })
  })

  it('follows the system until the user chooses', async () => {
    const setSystem = stubSystem(true)
    const { tap } = setup()

    expect(button('Switch to light theme')).toBeInTheDocument()
    expect(chosen()).toBeUndefined() // the stylesheet handles the system theme
    setSystem(false)
    expect(button('Switch to dark theme')).toBeInTheDocument()

    await tap('Switch to dark theme')
    setSystem(false)

    expect(chosen()).toBe('dark')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
  })

  it('remembers the choice, and switches without losing the calculation', async () => {
    localStorage.setItem(THEME_KEY, 'dark')
    const { keys, tap } = setup()
    expect(chosen()).toBe('dark')

    await keys('7+2')
    await tap('Switch to light theme')

    expect(chosen()).toBe('light')
    expect(localStorage.getItem(THEME_KEY)).toBe('light')
    expect(expression()).toBe('7 +')
    expect(value()).toBe('2')
  })

  it('shows the icon of the current theme and stays steady when toggled quickly', async () => {
    const { user, keys } = setup()
    await keys('7+2')
    expect(swapped('Switch to dark theme')).toBe('false') // sun

    await user.click(button('Switch to dark theme'))
    expect(swapped('Switch to light theme')).toBe('true') // moon
    for (let i = 0; i < 9; i++) {
      await user.click(screen.getByRole('button', { name: /Switch to/ }))
    }

    expect(chosen()).toBe('light')
    expect(localStorage.getItem(THEME_KEY)).toBe('light')
    expect(button('Switch to dark theme').querySelectorAll('svg')).toHaveLength(2)
    expect(value()).toBe('2')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  // index.html runs this before the app, so a stored choice paints from the start.
  describe('before the app loads', () => {
    const script = /<script>([\s\S]*?)<\/script>/.exec(page)![1]
    const load = () => new Function(script)()

    it.each(['light', 'dark'])('applies a stored %s theme', (theme) => {
      localStorage.setItem(THEME_KEY, theme)
      load()
      expect(chosen()).toBe(theme)
    })

    it.each(['purple', null])('leaves the system theme for %j', (stored) => {
      if (stored) localStorage.setItem(THEME_KEY, stored)
      load()
      expect(chosen()).toBeUndefined()
    })

    it('does not fail when storage is blocked', () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => {
        throw new Error('blocked')
      })
      expect(load).not.toThrow()
    })
  })

  it('ignores a stored value it does not know', () => {
    localStorage.setItem(THEME_KEY, 'purple')

    render(<App />)

    expect(chosen()).toBeUndefined()
  })

  it('still works when storage is unavailable', async () => {
    const fail = () => {
      throw new Error('blocked')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(fail)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(fail)
    const { tap } = setup()

    await tap('Switch to dark theme')

    expect(chosen()).toBe('dark')
  })
})
