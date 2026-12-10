import { useEffect, useRef, useState } from 'react'
import { calculate } from './api'
import { INITIAL, press as apply, type Input, type Request } from './calculator'

/** Far more than anyone types while one request runs. */
export const MAX_QUEUED = 64

/**
 * Runs the state model against the backend. One request is in flight at a time;
 * every key pressed meanwhile waits its turn, in order, and no late response can
 * overwrite newer input. Clear cancels the request and drops the queue.
 */
export function useCalculator() {
  const [view, setView] = useState({ state: INITIAL, loading: false, full: false })
  const state = useRef(INITIAL)
  const inFlight = useRef<AbortController | null>(null)
  const queue = useRef<Input[]>([])
  const full = useRef(false)

  const render = () =>
    setView({ state: state.current, loading: inFlight.current !== null, full: full.current })

  function dropQueue() {
    queue.current = []
    full.current = false
  }

  function press(input: Input) {
    if (input === 'clear') {
      inFlight.current?.abort()
      inFlight.current = null
      dropQueue()
    } else if (inFlight.current) {
      // Past the limit everything is ignored until the queue has drained, so
      // that nothing is skipped from the middle of a calculation.
      if (queue.current.length === MAX_QUEUED) full.current = true
      if (full.current) render()
      else queue.current.push(input)
      return
    }

    const step = apply(state.current, input)
    state.current = step.state
    if (step.request) void send(step.request)
    else render()
  }

  async function send(request: Request) {
    const controller = new AbortController()
    inFlight.current = controller
    render()

    try {
      const result = await calculate(request.operation, request.operands, controller.signal)
      if (controller.signal.aborted) return
      state.current = request.done(result)
    } catch (error) {
      if (controller.signal.aborted) return
      const { message } = error as Error
      state.current = { ...state.current, error: { message, ...request.retry } }
      dropQueue()
    }

    inFlight.current = null
    render()
    while (!inFlight.current && queue.current.length > 0) press(queue.current.shift()!)
    if (full.current && queue.current.length === 0) {
      full.current = false
      render()
    }
  }

  useEffect(() => () => inFlight.current?.abort(), [])

  return { ...view, press }
}
