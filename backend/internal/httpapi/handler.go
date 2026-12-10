// Package httpapi exposes the calculator as a JSON REST API.
package httpapi

import (
	"encoding/json/v2"
	"errors"
	"log"
	"mime"
	"net/http"

	"fullstack-calculator/backend/internal/calculator"
)

const maxBodyBytes = 4 << 10 // 4 KiB

type calculateRequest struct {
	Operation string `json:"operation"`
	// Pointers distinguish a JSON null from a real zero.
	Operands []*float64 `json:"operands"`
}

type calculateResponse struct {
	Result float64 `json:"result"`
}

type errorResponse struct {
	Error apiError `json:"error"`
}

type apiError struct {
	status  int
	Code    string `json:"code"`
	Message string `json:"message"`
}

var (
	errInvalidJSON      = apiError{http.StatusBadRequest, "INVALID_JSON", "Request body must be a single valid JSON object."}
	errInvalidRequest   = apiError{http.StatusBadRequest, "INVALID_REQUEST", "Request body has an unknown field or a value of the wrong type."}
	errInvalidOperation = apiError{http.StatusBadRequest, "INVALID_OPERATION", "Operation must be add, subtract, multiply, divide, power, sqrt, or percentage."}
	errInvalidOperands  = apiError{http.StatusBadRequest, "INVALID_OPERANDS", "Operands must be an array of numbers: one for sqrt, one or two for percentage, two for the others."}
	errNotFound         = apiError{http.StatusNotFound, "NOT_FOUND", "Endpoint not found."}
	errMethodNotAllowed = apiError{http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED", "Only POST is allowed."}
	errBodyTooLarge     = apiError{http.StatusRequestEntityTooLarge, "BODY_TOO_LARGE", "Request body must not exceed 4 KiB."}
	errUnsupportedMedia = apiError{http.StatusUnsupportedMediaType, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json."}
	errDivisionByZero   = apiError{http.StatusUnprocessableEntity, "DIVISION_BY_ZERO", "Cannot divide by zero."}
	errResultOutOfRange = apiError{http.StatusUnprocessableEntity, "RESULT_OUT_OF_RANGE", "The result is too large to represent."}
	errNegativeSqrt     = apiError{http.StatusUnprocessableEntity, "NEGATIVE_SQUARE_ROOT", "Cannot take the square root of a negative number."}
	errNotRealNumber    = apiError{http.StatusUnprocessableEntity, "NOT_A_REAL_NUMBER", "A negative number cannot be raised to a fractional power."}
	errInternal         = apiError{http.StatusInternalServerError, "INTERNAL_ERROR", "Something went wrong."}
)

// NewHandler returns the API routes.
func NewHandler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/calculate", handleCalculate)
	mux.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) {
		writeError(w, errNotFound)
	})
	return mux
}

func handleCalculate(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", http.MethodPost)
		writeError(w, errMethodNotAllowed)
		return
	}
	if mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || mediaType != "application/json" {
		writeError(w, errUnsupportedMedia)
		return
	}

	// encoding/json/v2 is strict by default: it rejects trailing data and
	// duplicate names, and matches field names case-sensitively.
	var request calculateRequest
	body := http.MaxBytesReader(w, r.Body, maxBodyBytes)
	if err := json.UnmarshalRead(body, &request, json.RejectUnknownMembers(true)); err != nil {
		writeError(w, decodeError(err))
		return
	}

	operands := make([]float64, 0, len(request.Operands))
	for _, operand := range request.Operands {
		if operand == nil {
			writeError(w, errInvalidOperands)
			return
		}
		operands = append(operands, *operand)
	}

	result, err := calculator.Calculate(request.Operation, operands)
	if err != nil {
		writeError(w, calculationError(err))
		return
	}
	writeJSON(w, http.StatusOK, calculateResponse{Result: result})
}

func decodeError(err error) apiError {
	if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
		return errBodyTooLarge
	}
	if _, ok := errors.AsType[*json.SemanticError](err); ok {
		return errInvalidRequest
	}
	return errInvalidJSON
}

func calculationError(err error) apiError {
	switch {
	case errors.Is(err, calculator.ErrUnknownOperation):
		return errInvalidOperation
	case errors.Is(err, calculator.ErrOperandCount), errors.Is(err, calculator.ErrNonFiniteOperand):
		return errInvalidOperands
	case errors.Is(err, calculator.ErrDivisionByZero):
		return errDivisionByZero
	case errors.Is(err, calculator.ErrNonFiniteResult):
		return errResultOutOfRange
	case errors.Is(err, calculator.ErrNegativeSquareRoot):
		return errNegativeSqrt
	case errors.Is(err, calculator.ErrNotRealNumber):
		return errNotRealNumber
	default:
		log.Printf("unmapped calculator error: %v", err)
		return errInternal
	}
}

func writeError(w http.ResponseWriter, e apiError) {
	writeJSON(w, e.status, errorResponse{Error: e})
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	if err := json.MarshalWrite(w, body); err != nil {
		log.Printf("write response: %v", err)
	}
}
