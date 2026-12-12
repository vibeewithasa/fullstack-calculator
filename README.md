# Calculator

A small full-stack calculator: a React + TypeScript keypad interface and a Go
REST API that does all the arithmetic. It adds, subtracts, multiplies, divides,
raises to a power, takes square roots and works with percentages.

```
backend/                  Go API
  cmd/server/             process entry point and HTTP timeouts
  internal/calculator/    arithmetic rules, no HTTP
  internal/httpapi/       request validation, status codes, JSON
frontend/                 React + TypeScript + Vite
  src/calculator.ts       state model: what each key does, no arithmetic
  src/useCalculator.ts    sends requests, queues keys, cancels
  src/useTheme.ts         light and dark preference
  src/api.ts              typed API client
  src/validation.ts       accepted number syntax and precision check
  src/App.tsx             display, keypad and keyboard input
compose.yaml              optional containers
.github/workflows/ci.yml  checks for GitHub Actions
.github/scripts/          HTTP smoke test for the Compose job
```

## Prerequisites

| Tool    | Required                         | Tested with |
| ------- | -------------------------------- | ----------- |
| Go      | 1.27 or newer                    | 1.27.4      |
| Node.js | 22.13+, 24 or 26+                | 22.16.0     |
| npm     | the version bundled with Node.js | 11.11.0     |

Tested on Windows 11 with Windows PowerShell 5.1. macOS and Linux have not been
tested.

## Run it

The two applications run independently. Use one terminal for each, starting
from the repository root.

Terminal 1, the API on `http://127.0.0.1:8080`:

```sh
cd backend
go run ./cmd/server
```

Terminal 2, the interface on `http://localhost:5173`:

```sh
cd frontend
npm ci
npm run dev
```

Open <http://localhost:5173>.

The API reads an optional `ADDR` environment variable (default
`127.0.0.1:8080`). If you change it, change the proxy target in
`frontend/vite.config.ts` to match.

## Run it with Docker (optional)

> Docker was not available on the development machine. These images are built and
> run by the [CI workflow](#tests-and-checks) on GitHub; the results are in
> [COVERAGE.md](COVERAGE.md).

```sh
docker compose up --build
```

Then open <http://localhost:3000>. Stop with `Ctrl+C`, and remove the containers
with:

```sh
docker compose down
```

The frontend image builds the app and serves it with nginx, which forwards
`/api` to the backend over the Compose network. Only port 3000 is published, on
loopback. The backend port is not exposed to the host.

nginx looks up the backend's address only when it starts, so the frontend's
dependency on the backend sets `restart: true` (Compose 2.17 or later). It
applies only when the Compose command also covers the frontend:

- `docker compose up` with no service names restarts nginx when it recreates the
  backend, for example `docker compose up --build` after a backend change.
- `docker compose restart backend` also restarts nginx (from Compose's source; CI
  does not exercise it).
- A command that names only the backend, such as `docker compose up backend`, and
  a restart made outside Compose, such as `docker restart` or the engine
  restarting a crashed container, leave nginx running.

If `/api` returns `502` after the backend changed, run
`docker compose restart frontend`.

## Using the calculator

Type with the keypad or the physical keyboard.

| Key                   | Keyboard          |
| --------------------- | ----------------- |
| Digits, decimal point | `0`–`9`, `.`      |
| `+` `−` `×` `÷`       | `+` `-` `*` `/`   |
| `xʸ`                  | `^`               |
| `%`                   | `%`               |
| `=`                   | `Enter` or `=`    |
| `⌫`                   | `Backspace`       |
| `AC`                  | `Escape`          |
| Paste a number        | `Ctrl+V`, `Cmd+V` |
| `√x`, `±`             | keypad only       |

Other browser shortcuts (`Ctrl`, `Cmd` or `Alt` combinations) are left alone. A
button reached with `Tab` keeps its own `Enter` and `Space`, until you click a
calculator key or type or paste input: `Enter` then means `=`, while `Space` still
presses the focused button. Holding a key down repeats digits and `Backspace`,
not calculations.

**Order of operations.** Like a pocket calculator, operations run in the order
entered: `2 + 3 × 4 =` gives `20`, not `14`.

**Equals and operators**

- Pressing another operator before the second number replaces the first one.
- With an operator pending and no second number, `=`, `√x` and `%` use the first
  number: `5 + =` gives `10`.
- After a result, `=` repeats the last operation: `5 + 2 = = =` gives `11`.
- A digit typed after a result starts a new calculation. An operator continues
  from the result.
- `√x` applies to the number on the display, at once, and keeps the pending
  operation: `2 + 9 √x =` gives `5`.

**Editing.** `⌫` removes typed digits; it does not edit results. `±` changes the
sign of the number being typed or of a result.

**Errors.** The display shows `Error`, with the attempted calculation above it,
the reason below it, and Copy disabled. The calculation is kept: type or paste a
new number, press `=` to try the failed step again, or press `AC`.

**Pasting.** A paste replaces the number being entered and calculates nothing.
It must be a single number: digits with an optional sign and decimal point,
with surrounding spaces ignored. Scientific notation is accepted only exactly as
the calculator writes it (`1.5e+25`, not `1E25`), and such a number is edited
like a result: `⌫` does not apply. Anything else is rejected with a message. A
leading `+` is dropped and `.5` becomes `0.5`; no digit is rounded or cut on
entry (see [Numbers and precision](#numbers-and-precision)).

**Copy** puts the number on the display on the clipboard and reports whether it
worked; its icon becomes a check mark after success. The pending operator stays
highlighted until `=`.

### Percentages

`%` replaces the number on the display, and the line above shows what you typed.

| Pending operation | `p %` becomes                       | Example               |
| ----------------- | ----------------------------------- | --------------------- |
| none              | `p / 100`                           | `15 %` → `0.15`       |
| `+` or `−`        | `p` percent of the first number     | `200 + 15 % =` → `230` |
| `×`, `÷` or `xʸ`  | `p / 100`                           | `200 × 15 % =` → `30` |

Also `200 − 15 % =` gives `170`, and `200 ÷ 10 % =` gives `2000`. Negative values
and values above 100 follow the same rules. Pressing `%` again applies it to the
number now on the display: `15 % %` gives `0.0015`, and in `200 + 15 % %` the
display goes from `30` to `60` (30 percent of 200).

### Light and dark

The theme follows the operating system until you press the theme button, which
shows a sun in the light theme and a moon in the dark one. That choice is stored
in `localStorage`; if storage is unavailable it lasts until the page is closed.
Changing theme does not affect the calculation.

The two icons rotate and crossfade while the colours fade, over 320 ms. With the
operating system's reduced-motion setting, the change is instant. A short script
in `index.html` applies a stored theme before the first paint. The page's
`theme-color` follows the same theme, for browsers that tint their own bar.

## API

`POST /api/calculate` with `Content-Type: application/json`.

```json
{ "operation": "subtract", "operands": [2, 7] }
```

`operands` are JSON numbers, applied in order.

| `operation`  | Operands   | Result                        |
| ------------ | ---------- | ----------------------------- |
| `add`        | `[a, b]`   | `a + b`                       |
| `subtract`   | `[a, b]`   | `a - b`                       |
| `multiply`   | `[a, b]`   | `a × b`                       |
| `divide`     | `[a, b]`   | `a ÷ b`                       |
| `power`      | `[a, b]`   | `a` raised to `b`             |
| `sqrt`       | `[a]`      | square root of `a`            |
| `percentage` | `[p]`      | `p / 100`                     |
| `percentage` | `[p, base]`| `p` percent of `base`         |

`percentage` with two operands computes `p × base / 100` in that order, so that
whole results stay exact (`[7, 100]` gives `7`). If the product overflows, that
case alone is computed exactly with `math/big` and rounded once.

`power` follows these rules:

- A negative base with a whole exponent is allowed (`[-2, 3]` gives `-8`); with a
  fractional exponent it has no real result and is rejected.
- Zero to a negative exponent is a division by zero.
- Zero to the power zero is `1`, as in IEEE 754 and Go's `math.Pow`.
- Overflow is rejected; underflow gives `0`.

Success (`200`):

```json
{ "result": -5 }
```

Error:

```json
{ "error": { "code": "DIVISION_BY_ZERO", "message": "Cannot divide by zero." } }
```

| Status | Code                     | When                                                 |
| ------ | ------------------------ | ---------------------------------------------------- |
| 400    | `INVALID_JSON`           | malformed JSON, trailing data, duplicate field       |
| 400    | `INVALID_REQUEST`        | unknown field, wrong value type, number out of range |
| 400    | `INVALID_OPERATION`      | missing or unsupported operation                     |
| 400    | `INVALID_OPERANDS`       | missing or `null` operands, or the wrong number      |
| 404    | `NOT_FOUND`              | any other path                                       |
| 405    | `METHOD_NOT_ALLOWED`     | any method but `POST`; the response sends `Allow`    |
| 413    | `BODY_TOO_LARGE`         | reading the body goes past 4 KiB (see below)         |
| 415    | `UNSUPPORTED_MEDIA_TYPE` | content type is not `application/json`               |
| 422    | `DIVISION_BY_ZERO`       | divisor is zero, or zero to a negative power         |
| 422    | `NEGATIVE_SQUARE_ROOT`   | square root of a negative number                     |
| 422    | `NOT_A_REAL_NUMBER`      | negative base with a fractional exponent             |
| 422    | `RESULT_OUT_OF_RANGE`    | the result overflows                                 |
| 500    | `INTERNAL_ERROR`         | fallback for an unexpected failure                   |

The decoder is never given more than 4 KiB of a body. It parses while it reads,
so an oversized body with a JSON syntax error near the start is answered with
`400` before the limit is reached.

The standard library router normalizes paths before the handlers run. A request
such as `/api//calculate` gets a redirect to the cleaned path, not a JSON error.

### Examples

With the API running, in bash, zsh or Git Bash:

```sh
curl -i http://127.0.0.1:8080/api/calculate \
  -H 'Content-Type: application/json' \
  -d '{"operation":"percentage","operands":[15,200]}'
# HTTP/1.1 200 OK
# {"result":30}

curl -i http://127.0.0.1:8080/api/calculate \
  -H 'Content-Type: application/json' \
  -d '{"operation":"sqrt","operands":[-4]}'
# HTTP/1.1 422 Unprocessable Entity
# {"error":{"code":"NEGATIVE_SQUARE_ROOT","message":"Cannot take the square root of a negative number."}}
```

In PowerShell:

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8080/api/calculate -ContentType 'application/json' -Body '{"operation":"power","operands":[2,8]}'
# returns an object whose result is 256

Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8080/api/calculate -ContentType 'application/json' -Body '{"operation":"add","operands":[2,null]}'
# fails with 400 and the code INVALID_OPERANDS
```

## Numbers and precision

The keypad builds plain signed decimals; pasting also accepts the calculator's
own exponent notation. The API accepts any finite JSON number.

Arithmetic uses IEEE-754 double precision (`float64` in Go). This is a general
calculator and is **not suitable for money**:

- Many decimals are inexact: `0.1 + 0.2` gives `0.30000000000000004`.
- Integers are exact only up to 2^53. `9007199254740993` is sent as
  `9007199254740992`. The display keeps what you typed, the line above shows the
  number actually sent, and a notice appears for integers beyond
  ±9007199254740991. The notice stays for the rest of that calculation. It does
  not detect other precision loss, such as long decimals, which are rounded to
  about 17 significant digits.
- Square roots, fractional powers and repeated percentages are approximations.
- Very small values can underflow to `0`.
- Results are shown as returned, without rounding or truncation. Very large or
  small ones use exponent notation, such as `1e+21`.
- A negative zero result is returned as `0`.

## Design decisions

- **The API is the only source of results,** including intermediate ones: chained
  operations and percentages are separate requests. The interface never computes.
- **The state model is a pure function.** `calculator.ts` takes a state and a key
  and returns the new state, plus the request to send if a number is needed.
- **One request at a time.** Every key pressed or number pasted while one is
  pending is applied in order when it returns, so `5 + 2 = = =` gives `11` however
  fast it is typed, and a late answer cannot overwrite newer input. Up to 64
  inputs wait; beyond that they are ignored, with a message, until the queue is
  empty. `AC` cancels the request and drops what is waiting, as does a failed
  request. Requests time out after 8 seconds.
- **Pure arithmetic is separate from HTTP**, so domain rules are tested without a
  server.
- **Standard library only in the backend.** By default `encoding/json/v2`
  rejects trailing data and duplicate field names and matches names
  case-sensitively, which is why Go 1.27 is required.
- **Operands decode into `[]*float64`**, so a JSON `null` is rejected instead of
  silently becoming `0`.
- **`400` versus `422`:** `400` means the request is wrong; `422` means it is
  well formed but the arithmetic has no representable answer.
- **Themes are CSS custom properties** with `light-dark()`, with no theme or
  animation library. The colours are registered with `@property` and animated
  once on the root, so hover and press feedback stay immediate.
- **Icons come from [Lucide](https://lucide.dev)** (`lucide-react`, ISC licence),
  imported one by one. They are decorative; each button has its own accessible
  name. `√x`, `xʸ`, `±`, `AC` and the digits stay as text.

## Proxy and production

The interface calls the relative URL `/api/calculate`. The Vite development and
preview servers proxy `/api` to `http://127.0.0.1:8080`, and nginx does the same
in the containers, so the API needs no CORS configuration.

There is no deployment setup, TLS or public hosting.

## Tests and checks

Backend, from `backend/` (the quotes matter in PowerShell):

```sh
gofmt -l .
go vet ./...
go test -count=1 ./... "-coverprofile=coverage.out"
go tool cover "-func=coverage.out"
go build ./...
```

Frontend, from `frontend/`:

```sh
npm ci
npm run format:check
npm run lint
npm run typecheck
npm run test
npm run coverage
npm run build
```

`npm run format` applies the formatting. `npm run coverage` also writes an HTML
report to `frontend/coverage/`. Recorded results are in
[COVERAGE.md](COVERAGE.md).

`.github/workflows/ci.yml` runs these checks in two independent jobs and uploads
the coverage reports as artifacts. When both pass, a third job tests the Docker
Compose setup on the same runner:

- requires Compose 2.17 or later, validates `compose.yaml`, builds both images
  and starts the services;
- runs [`.github/scripts/compose-smoke.mjs`](.github/scripts/compose-smoke.mjs)
  against `http://127.0.0.1:3000`: the built page and its assets, then all seven
  operations and two errors, with the API reached through nginx;
- makes `docker compose up` recreate the backend by adding a label to it, checks
  that Compose also restarted the frontend, reports whether the backend's IP
  address changed, and runs the script again;
- prints status and logs if a step fails, and always removes the services.

This is an HTTP smoke test, not a browser test. Results of hosted runs are
recorded in [COVERAGE.md](COVERAGE.md).

## Known limitations

- No history, memory, parentheses or operator precedence.
- Pasting needs a keyboard shortcut or the browser's own paste command. There is
  no text field, so touch devices usually offer no way to paste.
- `√x` and `±` have no keyboard shortcut. On layouts where `^` is a dead key,
  typing it may need a second keystroke; use the `xʸ` button.
- No authentication, rate limiting or deployment setup. The API listens on
  loopback only by default.
- The interface is English only.
- The API rejects a body that starts with a UTF-8 byte-order mark
  (`INVALID_JSON`). Some PowerShell setups add one when piping text to
  `curl.exe`.
- There are no automated end-to-end tests in the repository; browser-to-API
  behavior was checked in a real browser during development.
- Not checked: Docker outside CI, screen readers, Firefox, Safari, real phones,
  macOS, Linux outside CI, Node 24 and 26.

## AI usage

AI tools were used in this project. [AI_USAGE.md](AI_USAGE.md) records the
tools, the prompts and the gaps in that record.

## Diagnosing a local connection failure

If the interface opens but a calculation fails, first send the documented API example directly to port 8080. Then inspect the browser Network panel for the relative `/api/calculate` request on the Vite origin. A successful direct request and a failed proxied one point to the proxy or port configuration, rather than arithmetic. Check both servers' terminal output before editing CORS or changing the client URL.

## Manual keyboard regression cases

For a browser check, compare keypad and physical-keyboard input for `5 + 2 = = =` (11), `2 + 3 × 4 =` (20), and `200 + 15 % =` (230). With keyboard focus on a button, check Enter and Space before and after entering a calculation. Verify that a held operator does not enqueue repeated calculations. These are proposed checks, not newly executed test results.

## Checking numeric conversion

When diagnosing a surprising result, record the original pasted text, the operand displayed as sent, the Network request's JSON and the result. Compare `9007199254740993` with `9007199254740992` and `0.1 + 0.2`; a precision warning is not an arbitrary-precision implementation. Do not use these results to reconcile financial records.

## Manual cancellation and slow-request scenario

Use a disposable local session and browser network throttling to delay a calculation. Enter another key while the request is pending, then press AC before it resolves. Verify that the cleared display is not overwritten by the old response and that a fresh calculation works. Separately test a failed request and record whether pending input is discarded. This complements, but does not replace, the automated state tests.

## Manual theme checks

In a clean browser profile, test the initial OS theme, an explicit toggle, reload, and changing the OS preference after an explicit choice. Confirm the calculator's current value does not change when toggling. Repeat with reduced motion and blocked browser storage; record browser version and observed persistence rather than assuming all platforms behave identically.

## Additional API contract smoke cases

Against a local API only, compare a valid `add` request with a malformed JSON body, a valid body containing an unknown operation, and `divide` with operands `[1,0]`. Expected statuses are 200, 400, 400 and 422 respectively. Record the JSON error code as well as the HTTP status; a failed transport request is not an arithmetic error. These checks have not been rerun as part of this documentation change.
