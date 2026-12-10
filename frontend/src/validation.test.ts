import { describe, expect, it } from 'vitest'
import { isUnsafeInteger, parseOperand } from './validation'

describe('parseOperand', () => {
  it.each([
    ['0', 0],
    ['42', 42],
    ['-7', -7],
    ['+7', 7],
    ['-12.5', -12.5],
    ['0.1', 0.1],
    ['.5', 0.5],
    ['3.', 3],
    ['007', 7],
    ['  8  ', 8],
    ['-0', -0],
  ])('accepts %j', (text, value) => {
    expect(parseOperand(text)).toEqual({ value })
  })

  it.each([
    '',
    '   ',
    'abc',
    '12abc',
    '0x10',
    '0b1',
    '1e5',
    'NaN',
    'Infinity',
    '-Infinity',
    '1,5',
    '1 000',
    '--1',
    '+-1',
    '1.2.3',
    '.',
    '-',
    '9'.repeat(400), // overflows to Infinity
  ])('rejects %j', (text) => {
    expect(parseOperand(text)).toEqual({ error: expect.any(String) })
  })
})

describe('isUnsafeInteger', () => {
  it.each([
    9007199254740992, // 2^53, the first unsafe integer
    -9007199254740992,
    100000000000000000000,
    1e300,
  ])('flags %j', (value) => {
    expect(isUnsafeInteger(value)).toBe(true)
  })

  it.each([Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER, 0, -12.5, 0.1, NaN, Infinity])(
    'does not flag %j',
    (value) => {
      expect(isUnsafeInteger(value)).toBe(false)
    },
  )
})
