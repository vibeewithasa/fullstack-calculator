// HTTP smoke test of the Compose stack: the built frontend and, through its
// proxy, the API. It is not a browser test.
import assert from 'node:assert/strict'

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3000'
const READY_SECONDS = 60

async function request(path, init) {
  const response = await fetch(BASE + path, { ...init, signal: AbortSignal.timeout(5000) })
  const type = response.headers.get('content-type') ?? ''
  return { status: response.status, type, text: await response.text() }
}

async function calculate(operation, operands) {
  const { status, type, text } = await request('/api/calculate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ operation, operands }),
  })
  assert.match(type, /^application\/json/, `${operation}: HTTP ${status}`)
  return { status, body: JSON.parse(text) }
}

async function waitUntilReady() {
  const deadline = Date.now() + READY_SECONDS * 1000
  for (;;) {
    try {
      assert.equal((await request('/')).status, 200)
      assert.equal((await calculate('add', [1, 1])).status, 200)
      return
    } catch (error) {
      if (Date.now() > deadline) {
        throw new Error(`${BASE} was not ready after ${READY_SECONDS} s`, { cause: error })
      }
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }
  }
}

await waitUntilReady()

const home = await request('/')
assert.equal(home.status, 200)
assert.match(home.type, /^text\/html/)
assert.match(home.text, /<title>Calculator<\/title>/)
const assets = [...home.text.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1])
assert.ok(assets.length > 0, 'the page references no built asset')
for (const path of assets) {
  const asset = await request(path)
  assert.equal(asset.status, 200, path)
  assert.match(asset.type, /javascript|css/, path)
  assert.ok(asset.text.length > 0, path)
  console.log(`ok page asset ${path}`)
}

const results = [
  ['add', [2, 3], 5],
  ['subtract', [10, 4], 6],
  ['multiply', [6, 7], 42],
  ['divide', [20, 5], 4],
  ['power', [2, 10], 1024],
  ['sqrt', [81], 9],
  ['percentage', [15], 0.15],
  ['percentage', [15, 200], 30],
]
for (const [operation, operands, result] of results) {
  const expected = { status: 200, body: { result } }
  assert.deepEqual(await calculate(operation, operands), expected, `${operation} ${operands}`)
  console.log(`ok ${operation} [${operands}] = ${result}`)
}

const errors = [
  ['divide', [1, 0], 'DIVISION_BY_ZERO', 'Cannot divide by zero.'],
  ['sqrt', [-4], 'NEGATIVE_SQUARE_ROOT', 'Cannot take the square root of a negative number.'],
]
for (const [operation, operands, code, message] of errors) {
  const expected = { status: 422, body: { error: { code, message } } }
  assert.deepEqual(await calculate(operation, operands), expected, `${operation} ${operands}`)
  console.log(`ok ${operation} [${operands}] -> ${code}`)
}
