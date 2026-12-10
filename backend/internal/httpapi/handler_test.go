package httpapi

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func send(method, path, contentType, body string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	if contentType != "" {
		request.Header.Set("Content-Type", contentType)
	}
	recorder := httptest.NewRecorder()
	NewHandler().ServeHTTP(recorder, request)
	return recorder
}

func post(body string) *httptest.ResponseRecorder {
	return send(http.MethodPost, "/api/calculate", "application/json", body)
}

func assertJSON(t *testing.T, recorder *httptest.ResponseRecorder, status int, body string) {
	t.Helper()
	if recorder.Code != status {
		t.Errorf("status = %d, want %d", recorder.Code, status)
	}
	if got := recorder.Header().Get("Content-Type"); got != "application/json" {
		t.Errorf("Content-Type = %q, want application/json", got)
	}
	if got := recorder.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("X-Content-Type-Options = %q, want nosniff", got)
	}
	if got := recorder.Body.String(); got != body {
		t.Errorf("body = %s, want %s", got, body)
	}
}

func assertError(t *testing.T, recorder *httptest.ResponseRecorder, want apiError) {
	t.Helper()
	assertJSON(t, recorder, want.status, `{"error":{"code":"`+want.Code+`","message":"`+want.Message+`"}}`)
}

func TestCalculateSuccess(t *testing.T) {
	tests := []struct {
		name, body, want string
	}{
		{"add", `{"operation":"add","operands":[2,3]}`, `{"result":5}`},
		{"subtract", `{"operation":"subtract","operands":[2,7]}`, `{"result":-5}`},
		{"multiply", `{"operation":"multiply","operands":[-4,2.5]}`, `{"result":-10}`},
		{"divide", `{"operation":"divide","operands":[1,4]}`, `{"result":0.25}`},
		{"power", `{"operation":"power","operands":[2,8]}`, `{"result":256}`},
		{"square root", `{"operation":"sqrt","operands":[144]}`, `{"result":12}`},
		{"percentage as a decimal", `{"operation":"percentage","operands":[15]}`, `{"result":0.15}`},
		{"percentage of a base", `{"operation":"percentage","operands":[15,200]}`, `{"result":30}`},
		{"negative zero result", `{"operation":"multiply","operands":[-1,0]}`, `{"result":0}`},
		{"surrounding whitespace", " \n{\"operation\":\"add\",\"operands\":[0,0]}\n ", `{"result":0}`},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assertJSON(t, post(tt.body), http.StatusOK, tt.want)
		})
	}
}

func TestContentTypeParametersAreAccepted(t *testing.T) {
	recorder := send(http.MethodPost, "/api/calculate", "application/json; charset=utf-8", `{"operation":"add","operands":[1,1]}`)
	assertJSON(t, recorder, http.StatusOK, `{"result":2}`)
}

func TestCalculateRejectsRequests(t *testing.T) {
	tests := []struct {
		name, body string
		want       apiError
	}{
		{"empty body", ``, errInvalidJSON},
		{"malformed JSON", `{"operation":"add",`, errInvalidJSON},
		{"NaN literal", `{"operation":"add","operands":[NaN,1]}`, errInvalidJSON},
		{"Infinity literal", `{"operation":"add","operands":[Infinity,1]}`, errInvalidJSON},
		{"trailing value", `{"operation":"add","operands":[1,2]}{}`, errInvalidJSON},
		{"trailing garbage", `{"operation":"add","operands":[1,2]} x`, errInvalidJSON},
		{"duplicate field", `{"operation":"add","operation":"divide","operands":[1,2]}`, errInvalidJSON},

		{"array instead of object", `[1,2]`, errInvalidRequest},
		{"unknown field", `{"operation":"add","operands":[1,2],"extra":true}`, errInvalidRequest},
		{"wrong field case", `{"Operation":"add","operands":[1,2]}`, errInvalidRequest},
		{"operation is a number", `{"operation":1,"operands":[1,2]}`, errInvalidRequest},
		{"operands is not an array", `{"operation":"add","operands":5}`, errInvalidRequest},
		{"string operand", `{"operation":"add","operands":["1",2]}`, errInvalidRequest},
		{"boolean operand", `{"operation":"add","operands":[true,2]}`, errInvalidRequest},
		{"object operand", `{"operation":"add","operands":[{},2]}`, errInvalidRequest},
		{"out-of-range number", `{"operation":"add","operands":[1e400,2]}`, errInvalidRequest},

		{"top-level null", `null`, errInvalidOperation},
		{"missing operation", `{"operands":[1,2]}`, errInvalidOperation},
		{"unknown operation", `{"operation":"modulo","operands":[1,2]}`, errInvalidOperation},

		{"missing operands", `{"operation":"add"}`, errInvalidOperands},
		{"null operands", `{"operation":"add","operands":null}`, errInvalidOperands},
		{"null operand", `{"operation":"add","operands":[null,2]}`, errInvalidOperands},
		{"one operand", `{"operation":"add","operands":[1]}`, errInvalidOperands},
		{"three operands", `{"operation":"add","operands":[1,2,3]}`, errInvalidOperands},

		{"sqrt with two operands", `{"operation":"sqrt","operands":[4,9]}`, errInvalidOperands},
		{"percentage with three operands", `{"operation":"percentage","operands":[1,2,3]}`, errInvalidOperands},
		{"percentage with a null operand", `{"operation":"percentage","operands":[null]}`, errInvalidOperands},
		{"power with one operand", `{"operation":"power","operands":[2]}`, errInvalidOperands},

		{"zero to a negative power", `{"operation":"power","operands":[0,-1]}`, errDivisionByZero},
		{"square root of a negative number", `{"operation":"sqrt","operands":[-4]}`, errNegativeSqrt},
		{"fractional power of a negative number", `{"operation":"power","operands":[-8,0.5]}`, errNotRealNumber},
		{"power overflow", `{"operation":"power","operands":[10,400]}`, errResultOutOfRange},
		{"divide by zero", `{"operation":"divide","operands":[1,0]}`, errDivisionByZero},
		{"divide by negative zero", `{"operation":"divide","operands":[1,-0.0]}`, errDivisionByZero},
		{"overflow", `{"operation":"multiply","operands":[1e308,10]}`, errResultOutOfRange},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assertError(t, post(tt.body), tt.want)
		})
	}
}

func TestBodyLimit(t *testing.T) {
	valid := `{"operation":"add","operands":[1,2]}`
	padded := func(size int) string { return valid + strings.Repeat(" ", size-len(valid)) }

	t.Run("exactly at the limit", func(t *testing.T) {
		assertJSON(t, post(padded(maxBodyBytes)), http.StatusOK, `{"result":3}`)
	})
	t.Run("one byte over", func(t *testing.T) {
		assertError(t, post(padded(maxBodyBytes+1)), errBodyTooLarge)
	})
	t.Run("oversized value", func(t *testing.T) {
		body := `{"operation":"` + strings.Repeat("a", maxBodyBytes) + `","operands":[1,2]}`
		assertError(t, post(body), errBodyTooLarge)
	})
}

func TestUnsupportedMediaType(t *testing.T) {
	for _, contentType := range []string{"", "text/plain", "application/x-www-form-urlencoded", ";;;"} {
		t.Run(contentType, func(t *testing.T) {
			recorder := send(http.MethodPost, "/api/calculate", contentType, `{"operation":"add","operands":[1,2]}`)
			assertError(t, recorder, errUnsupportedMedia)
		})
	}
}

func TestMethodNotAllowed(t *testing.T) {
	for _, method := range []string{http.MethodGet, http.MethodPut, http.MethodDelete, http.MethodOptions} {
		t.Run(method, func(t *testing.T) {
			recorder := send(method, "/api/calculate", "", "")
			assertError(t, recorder, errMethodNotAllowed)
			if got := recorder.Header().Get("Allow"); got != http.MethodPost {
				t.Errorf("Allow = %q, want POST", got)
			}
		})
	}
}

func TestUnknownEndpoint(t *testing.T) {
	for _, path := range []string{"/", "/api", "/api/calculate/", "/api/other"} {
		t.Run(path, func(t *testing.T) {
			assertError(t, send(http.MethodPost, path, "application/json", `{}`), errNotFound)
		})
	}
}

func TestUnmappedCalculationErrorIsNotExposed(t *testing.T) {
	if got := calculationError(errors.New("secret detail")); got != errInternal {
		t.Fatalf("got %+v, want %+v", got, errInternal)
	}
}
