# Test and coverage report

Recorded on 2026-12-10 from real runs of the commands below.

## Tested state

- Application commit: `9428822625a7835327bccb8b593a1039b54db0ce`
  (`feat: implement full-stack calculator`). The results below were measured on
  the working tree that became that commit and then reproduced from a clean clone.
- Fingerprint of the `backend/` and `frontend/` files:
  `26fbdb55d3ae66bf30e096ef23ec987a9639f214`

  It covers source, tests and the configuration inside those two folders, not
  `compose.yaml`, `.github/` or the documentation. To recompute it from the
  repository root (bash or Git Bash):

  ```sh
  git ls-files --others --cached --exclude-standard backend frontend |
    git hash-object --stdin-paths | git hash-object --stdin
  ```

- Environment: Windows 11 64-bit, Windows PowerShell 5.1, Go 1.27.4,
  Node.js 22.16.0, npm 11.11.0, Vitest 5.1.2 with the V8 coverage provider.

## Backend

Rerun on 2026-12-10 after the final review corrections. The fingerprint of
`backend/` alone, with the same method limited to that folder, is
`6efb2d61b1f72d00cabbfa0f582af8367f5b9992`.

| Command                                      | Result                    |
| -------------------------------------------- | ------------------------- |
| `gofmt -l .`                                 | passed, no files listed   |
| `go vet ./...`                               | passed                    |
| `go test -count=1 ./... "-coverprofile=..."` | passed                    |
| `go tool cover "-func=coverage.out"`         | total 95.7% of statements |
| `go build ./...`                             | passed                    |

Tests: 13 test functions, 139 test runs including subtests, 0 failed, 0 skipped.

Go measures **statement** coverage only; it does not report branch coverage.

| Package               | Statements |
| --------------------- | ---------- |
| `cmd/server`          | 25.0%      |
| `internal/calculator` | 100.0%     |
| `internal/httpapi`    | 97.9%      |
| **Total**             | **95.7%**  |

Not covered: `main`, which only opens the listener, and the branch in
`writeJSON` that logs a failed write to a disconnected client.

## Frontend

| Command                | Result                       |
| ---------------------- | ---------------------------- |
| `npm run format:check` | passed                       |
| `npm run lint`         | passed, 0 warnings           |
| `npm run typecheck`    | passed                       |
| `npm run test`         | passed                       |
| `npm run coverage`     | passed                       |
| `npm run build`        | passed (JS 74.97 kB gzipped) |

Dependencies are unchanged since the visual refinement; `npm ci` was run again in
the clean clone (below).

Tests: 2 files, 189 tests, 189 passed, 0 failed, 0 skipped.

| File               | Statements         | Branches           | Functions        | Lines              |
| ------------------ | ------------------ | ------------------ | ---------------- | ------------------ |
| `App.tsx`          | 100%               | 100%               | 100%             | 100%               |
| `api.ts`           | 100%               | 100%               | 100%             | 100%               |
| `calculator.ts`    | 100%               | 100%               | 100%             | 100%               |
| `useCalculator.ts` | 100%               | 100%               | 100%             | 100%               |
| `useTheme.ts`      | 100%               | 100%               | 100%             | 100%               |
| `validation.ts`    | 100%               | 100%               | 100%             | 100%               |
| **All files**      | **100%** (307/307) | **100%** (250/250) | **100%** (56/56) | **100%** (259/259) |

Excluded from frontend coverage: `src/main.tsx` (mounts the app), test files and
test setup. Full coverage means every statement and branch ran under test, not
that the software is free of defects.

The component tests replace `fetch` with a stand-in. They do not prove that the
two applications work together; that was checked separately (below).

## Clean-clone reproduction

Run by the AI coding agent on 2026-12-10 in a new clone of commit `9428822`, on the
same machine and with the same runtimes. Both fingerprints matched and the clone
stayed clean.

| Check                                          | Result                                  |
| ---------------------------------------------- | --------------------------------------- |
| `gofmt -l .`, `go vet ./...`, `go build ./...` | passed                                  |
| `go test -count=1 ./...` with coverage         | 13 functions, 139 runs, 95.7%           |
| `npm ci`                                       | 245 packages, 0 vulnerabilities         |
| `format:check`, `lint`, `typecheck`, `build`   | passed, 0 lint warnings                 |
| `npm run test`                                 | 189 of 189 passed                       |
| `npm run coverage`                             | 100% (307/307, 250/250, 56/56, 259/259) |

Both applications were then started from the clone (frontend on port 5174 because
5173 was in use). In the built-in browser, with clicks and key presses: `2 + 3`
gave `5`, `200 + 15 %` gave `230`, `5 + 2 = = =` gave `11`, `√81` gave `9`, and
`10 ÷ 0` showed the division-by-zero error (HTTP 422).

## GitHub Actions

[Run 48682525425](https://github.com/vibeewithasa/fullstack-calculator/actions/runs/48682525425),
commit `e3d45f59826e55253c9f6a1f8bd48b3bf90ff123`: **failed**. The backend and
frontend jobs passed and uploaded their coverage artifacts. In the Compose job the
images built and the smoke test passed through nginx, then the check that the
frontend restarts failed: `up --force-recreate backend` left the frontend out of
the Compose project. The services were removed afterwards.

[Run 48683892616](https://github.com/vibeewithasa/fullstack-calculator/actions/runs/48683892616),
commit `0575ca227e1a6c83c6d8acee1fb4d4c03882b686`: **all three jobs passed**. Its
`backend/` and `frontend/` files have the fingerprint above.

| Check                       | Result, read from the job logs                                                  |
| --------------------------- | ------------------------------------------------------------------------------- |
| Backend, Go 1.27.4 on Linux | 95.7% of statements; `backend-coverage` uploaded                                |
| Frontend, Node 22 on Linux  | 189 of 189 tests, 100% coverage, production build; `frontend-coverage` uploaded |
| Compose 5.1.3               | both images built and both services started                                     |
| Smoke test through nginx    | page and two assets, all seven operations, two structured errors                |
| Backend recreation          | new container, same IP address (`172.18.0.2`)                                   |
| Frontend                    | same container, stopped and started again by `restart: true`                    |
| API after recreation        | the same smoke test passed again                                                |
| Cleanup                     | both containers and the network removed                                         |

## Browser-to-API checks

Run by the AI coding agent in headless-controlled Chrome against the production
build (`vite preview`) and the real Go API. They are not part of the
repository's test suite.

For the final review corrections, with the backend rebuilt:

- With `Tab` focus left on `7`, real clicks on `2 + 3` and a real `Enter` gave `5`
  from one request; the same with focus on the theme button, theme unchanged.
- After `Tab` again, real `Enter` and `Space` pressed the focused button.
- With delayed requests, real key presses `5 + 2 Enter Enter Enter` gave `11` in
  three requests; `2 + 3 × 4 =` and both contextual percentages, clicked by
  script, gave `20`, `230` and `170`.
- Clipboard writes held and then settled out of order, with a stand-in for the
  clipboard: no message returned after `AC`, and an older failure did not replace
  a newer success.
- `POST /api/calculate` with `[108, 1.66453068042807e308]` returned
  `1.7976931348623157e+308`; `[109, …]` returned `422 RESULT_OUT_OF_RANGE`.

For the interaction refinement:

- Division by zero: `Error`, the attempted expression, the reason and a disabled
  Copy button.
- API stopped during `200 + 15 %`: reported as unavailable; after a restart
  `Enter` retried the percentage (`30`, then `230`).
- With every request delayed in the page: `5 + 2 = = =` with real key presses and
  again with real clicks gave `11` in three requests; `2 + 3 × 4 =` and both
  contextual percentages, clicked by script, gave `20`, `230` and `170`.
- Real `Ctrl+V` with synthetic clipboard text: the calculator's own `e+25` result,
  a padded `-.5` as second operand, invalid text, and with page text selected.
- `theme-color` matched the page background with no choice, after toggling and
  after a reload, where it was set before the app rendered.
- Transition still 320 ms; instant with reduced motion. No horizontal scrolling
  at 375 or 320 px (emulated; the 320 px unavailable state used a stubbed
  response).

For the visual refinement:

- Theme transition sampled mid-way in both directions: colours and both icons at
  intermediate values, finished within 420 ms, with no change in element
  positions or sizes, including during 12 rapid toggles.
- Reload with a stored theme opposite to the system's: the attribute was set
  before the page body existed and no frame showed the other background.
- Reduced motion: zero durations and no running animations.
- No arithmetic request from theme changes; a calculation continued across them.
- Copy confirmation, selected operator, warning and error icons, keyboard focus
  and toggling with `Enter`.
- Widths of 1280, 375 and 320 px with no horizontal scrolling.
- A screen recording of the transition was captured but not reviewed by the
  agent.

From the expanded calculator, before this refinement:

- All seven operations, chaining, the contextual percentage sequences and the
  three domain errors.
- Real key presses, including `5 + 2 Enter Enter Enter` giving `11`.
- API stopped: reported as unavailable; after a restart `Enter` retries.
- Computed contrast in both themes: text at least 5.5:1, control borders and
  focus outlines at least 4.2:1. The palette has not changed since.

## Not verified

- Docker on the development machine, which does not have it.
- The API after a backend that changes its IP address: it kept the same one in
  the run above.
- `docker compose restart backend`, and restarts made outside Compose.
- A real clipboard write after the review corrections; the call itself is
  unchanged.
- Screen readers, Firefox, Safari, real phones, macOS, Linux outside CI, Node 24
  and 26.
- Hover and press feedback on a physical touch screen.
- `Cmd+V` on macOS, pasting through a context menu, and whether any mobile
  browser applies the changed `theme-color` to its bar.
