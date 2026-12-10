export type Operation = 'add' | 'subtract' | 'multiply' | 'divide' | 'power' | 'sqrt' | 'percentage'

export const REQUEST_TIMEOUT_MS = 8000

const UNAVAILABLE = 'The calculator service is unavailable. Check that it is running and try again.'
const TIMED_OUT = 'The request took too long. Try again.'
const UNEXPECTED = 'The server sent an unexpected response. Try again.'

/**
 * Asks the backend for the result. Aborting `signal` cancels the request.
 * A thrown Error always carries a message that is safe to show to the user.
 */
export async function calculate(
  operation: Operation,
  operands: number[],
  signal: AbortSignal,
): Promise<number> {
  const request = new AbortController()
  const abort = () => request.abort()
  const timer = setTimeout(abort, REQUEST_TIMEOUT_MS)
  signal.addEventListener('abort', abort)

  let status: number
  let text: string
  try {
    const response = await fetch('/api/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation, operands }),
      signal: request.signal,
    })
    status = response.status
    text = await response.text()
  } catch {
    throw new Error(request.signal.aborted ? TIMED_OUT : UNAVAILABLE)
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
  }

  const body = parseJson(text)
  if (status === 200 && typeof body?.result === 'number' && Number.isFinite(body.result)) {
    return body.result
  }
  const message = body?.error?.message
  if (status !== 200 && typeof message === 'string' && message.trim()) {
    throw new Error(message)
  }
  // A proxy that cannot reach the API answers 5xx without a JSON body.
  throw new Error(status >= 500 ? UNAVAILABLE : UNEXPECTED)
}

type ResponseBody = { result?: unknown; error?: { message?: unknown } } | null

function parseJson(text: string): ResponseBody {
  try {
    return JSON.parse(text) as ResponseBody
  } catch {
    return null
  }
}
