package calculator

import (
	"errors"
	"math"
	"testing"
)

func TestCalculate(t *testing.T) {
	tests := []struct {
		name      string
		operation string
		a, b      float64
		want      float64
	}{
		{"add", "add", 2, 3, 5},
		{"add negatives", "add", -2, -3, -5},
		{"add fractions", "add", 1.5, 2.25, 3.75},
		{"add keeps IEEE-754 precision", "add", 0.1, 0.2, 0.30000000000000004},
		{"subtract keeps operand order", "subtract", 2, 7, -5},
		{"subtract reversed", "subtract", 7, 2, 5},
		{"multiply", "multiply", -4, 2.5, -10},
		{"multiply by zero", "multiply", 123, 0, 0},
		{"divide keeps operand order", "divide", 1, 4, 0.25},
		{"divide negatives", "divide", -9, -3, 3},
		{"divide zero", "divide", 0, 5, 0},

		{"power", "power", 2, 8, 256},
		{"power of a negative base, odd integer", "power", -2, 3, -8},
		{"power of a negative base, even integer", "power", -2, 2, 4},
		{"negative exponent", "power", 2, -2, 0.25},
		{"fractional exponent", "power", 9, 0.5, 3},
		{"zero to the zero is one", "power", 0, 0, 1},
		{"zero to a positive power", "power", 0, 3, 0},
		{"power underflows to zero", "power", 10, -400, 0},

		{"percent of a base", "percentage", 15, 200, 30},
		{"percent of a base, exact for whole results", "percentage", 7, 100, 7},
		{"negative percent", "percentage", -10, 50, -5},
		{"percent above one hundred", "percentage", 150, 40, 60},
		{"percent of a negative base", "percentage", 25, -8, -2},
		{"percent of a huge base does not overflow early", "percentage", 50, 1e308, 5e307},
		{"percent rounding up to the largest float", "percentage", 108, 1.66453068042807e308, math.MaxFloat64},
		{"negative percent at the largest float", "percentage", -108, 1.66453068042807e308, -math.MaxFloat64},
		{"percent of a negative base at the largest float", "percentage", 108, -1.66453068042807e308, -math.MaxFloat64},
		{"both negative at the largest float", "percentage", -108, -1.66453068042807e308, math.MaxFloat64},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := Calculate(tt.operation, []float64{tt.a, tt.b})
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if got != tt.want {
				t.Fatalf("Calculate(%q, %v, %v) = %v, want %v", tt.operation, tt.a, tt.b, got, tt.want)
			}
		})
	}
}

func TestCalculateWithOneOperand(t *testing.T) {
	tests := []struct {
		name      string
		operation string
		a, want   float64
	}{
		{"square root", "sqrt", 144, 12},
		{"square root of a fraction", "sqrt", 0.25, 0.5},
		{"square root of zero", "sqrt", 0, 0},
		{"square root of negative zero", "sqrt", math.Copysign(0, -1), 0},
		{"percentage as a decimal", "percentage", 15, 0.15},
		{"negative percentage", "percentage", -15, -0.15},
		{"percentage above one hundred", "percentage", 250, 2.5},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := Calculate(tt.operation, []float64{tt.a})
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if got != tt.want || math.Signbit(got) != math.Signbit(tt.want) {
				t.Fatalf("Calculate(%q, %v) = %v, want %v", tt.operation, tt.a, got, tt.want)
			}
		})
	}
}

func TestCalculateNormalizesNegativeZero(t *testing.T) {
	got, err := Calculate("multiply", []float64{-1, 0})
	if err != nil || math.Signbit(got) {
		t.Fatalf("got %v (signbit %v), err %v; want positive zero", got, math.Signbit(got), err)
	}
}

func TestCalculateErrors(t *testing.T) {
	negativeZero := math.Copysign(0, -1)

	tests := []struct {
		name      string
		operation string
		operands  []float64
		want      error
	}{
		{"divide by positive zero", "divide", []float64{1, 0}, ErrDivisionByZero},
		{"divide by negative zero", "divide", []float64{1, negativeZero}, ErrDivisionByZero},
		{"zero divided by zero", "divide", []float64{0, 0}, ErrDivisionByZero},
		{"unknown operation", "modulo", []float64{1, 2}, ErrUnknownOperation},
		{"empty operation", "", []float64{1, 2}, ErrUnknownOperation},
		{"operation is case-sensitive", "Add", []float64{1, 2}, ErrUnknownOperation},
		{"no operands", "add", nil, ErrOperandCount},
		{"one operand", "add", []float64{1}, ErrOperandCount},
		{"three operands", "add", []float64{1, 2, 3}, ErrOperandCount},
		{"NaN operand", "add", []float64{math.NaN(), 1}, ErrNonFiniteOperand},
		{"positive infinite operand", "add", []float64{1, math.Inf(1)}, ErrNonFiniteOperand},
		{"negative infinite operand", "divide", []float64{1, math.Inf(-1)}, ErrNonFiniteOperand},
		{"add overflow", "add", []float64{math.MaxFloat64, math.MaxFloat64}, ErrNonFiniteResult},
		{"subtract overflow", "subtract", []float64{-math.MaxFloat64, math.MaxFloat64}, ErrNonFiniteResult},
		{"multiply overflow", "multiply", []float64{1e308, 10}, ErrNonFiniteResult},
		{"divide overflow", "divide", []float64{1e308, 1e-308}, ErrNonFiniteResult},

		{"zero to a negative power", "power", []float64{0, -1}, ErrDivisionByZero},
		{"negative zero to a negative power", "power", []float64{negativeZero, -3}, ErrDivisionByZero},
		{"negative base, fractional exponent", "power", []float64{-8, 1.0 / 3}, ErrNotRealNumber},
		{"power overflow", "power", []float64{10, 400}, ErrNonFiniteResult},
		{"percentage overflow", "percentage", []float64{1e308, 1e308}, ErrNonFiniteResult},
		{"negative percentage overflow", "percentage", []float64{-1e308, 1e308}, ErrNonFiniteResult},
		{"percentage just past the largest float", "percentage", []float64{109, 1.66453068042807e308}, ErrNonFiniteResult},
		{"square root of a negative number", "sqrt", []float64{-4}, ErrNegativeSquareRoot},
		{"square root with no operand", "sqrt", nil, ErrOperandCount},
		{"square root with two operands", "sqrt", []float64{4, 9}, ErrOperandCount},
		{"percentage with no operand", "percentage", nil, ErrOperandCount},
		{"percentage with three operands", "percentage", []float64{1, 2, 3}, ErrOperandCount},
		{"power with one operand", "power", []float64{2}, ErrOperandCount},
		{"infinite operand to a unary operation", "sqrt", []float64{math.Inf(1)}, ErrNonFiniteOperand},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if _, err := Calculate(tt.operation, tt.operands); !errors.Is(err, tt.want) {
				t.Fatalf("error = %v, want %v", err, tt.want)
			}
		})
	}
}
