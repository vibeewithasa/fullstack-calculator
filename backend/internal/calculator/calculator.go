// Package calculator holds the arithmetic rules, independent of any transport.
package calculator

import (
	"errors"
	"math"
	"math/big"
)

var (
	ErrUnknownOperation   = errors.New("unknown operation")
	ErrOperandCount       = errors.New("wrong number of operands for this operation")
	ErrNonFiniteOperand   = errors.New("operand is not a finite number")
	ErrNonFiniteResult    = errors.New("result is not a finite number")
	ErrDivisionByZero     = errors.New("division by zero")
	ErrNegativeSquareRoot = errors.New("square root of a negative number")
	ErrNotRealNumber      = errors.New("result is not a real number")
)

// unary and binary are the allowlist of operations, by number of operands.
// "percentage" appears in both.
var unary = map[string]func(a float64) (float64, error){
	"sqrt":       squareRoot,
	"percentage": percent,
}

var binary = map[string]func(a, b float64) (float64, error){
	"add":        add,
	"subtract":   subtract,
	"multiply":   multiply,
	"divide":     divide,
	"power":      power,
	"percentage": percentOf,
}

func add(a, b float64) (float64, error)      { return a + b, nil }
func subtract(a, b float64) (float64, error) { return a - b, nil }
func multiply(a, b float64) (float64, error) { return a * b, nil }

func divide(a, b float64) (float64, error) {
	if b == 0 { // true for both +0 and -0
		return 0, ErrDivisionByZero
	}
	return a / b, nil
}

// power returns base raised to exponent, within the real numbers.
// By convention (shared with math.Pow and IEEE 754), 0 raised to 0 is 1.
func power(base, exponent float64) (float64, error) {
	if base == 0 && exponent < 0 { // 0^-n is 1/0^n
		return 0, ErrDivisionByZero
	}
	if base < 0 && exponent != math.Trunc(exponent) {
		return 0, ErrNotRealNumber
	}
	return math.Pow(base, exponent), nil
}

func squareRoot(a float64) (float64, error) {
	if a < 0 { // false for -0
		return 0, ErrNegativeSquareRoot
	}
	return math.Sqrt(a), nil
}

// percent converts a percentage to its decimal form: 15 becomes 0.15.
func percent(p float64) (float64, error) { return p / 100, nil }

// percentOf returns p percent of base.
func percentOf(p, base float64) (float64, error) {
	// Multiplying first keeps results such as 7% of 100 exact. If that product
	// overflows, the answer may still be representable: compute it exactly and
	// round once, since dividing first can round up into infinity.
	result := p * base / 100
	if math.IsInf(result, 0) {
		exact := new(big.Rat).SetFloat64(p)
		exact.Mul(exact, new(big.Rat).SetFloat64(base))
		result, _ = exact.Quo(exact, big.NewRat(100, 1)).Float64()
	}
	return result, nil
}

// Calculate applies the named operation to the operands, in the order given.
func Calculate(operation string, operands []float64) (float64, error) {
	one, isUnary := unary[operation]
	two, isBinary := binary[operation]
	if !isUnary && !isBinary {
		return 0, ErrUnknownOperation
	}
	for _, operand := range operands {
		if !isFinite(operand) {
			return 0, ErrNonFiniteOperand
		}
	}

	var result float64
	var err error
	switch {
	case len(operands) == 1 && isUnary:
		result, err = one(operands[0])
	case len(operands) == 2 && isBinary:
		result, err = two(operands[0], operands[1])
	default:
		return 0, ErrOperandCount
	}
	if err != nil {
		return 0, err
	}
	if !isFinite(result) {
		return 0, ErrNonFiniteResult
	}
	if result == 0 {
		return 0, nil // report negative zero as plain zero
	}
	return result, nil
}

func isFinite(v float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0)
}
