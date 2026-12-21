---
name: verify
description: "Verify a change in Himnova Live before committing: typecheck, lint and the Vitest unit suite, the same floor as CI (checks.yml). Use before every commit and whenever asked to check that a change works."
---

Run from the repo root, in order; stop at the first failure.

1. `npm run typecheck`
2. `npm run lint` (type-aware ESLint, slow: several minutes; warnings don't fail it, errors do)
3. `npm test` (Vitest, `main` and `renderer` projects; no services, no Electron, a few minutes)
4. Only when the change is visible in the app (UI, IPC, a user flow): `npm run build`, then `npx playwright test tests/e2e/<affected>.spec.ts --reporter=line`. It launches the real Electron app and opens fullscreen windows on the owner's screen, so run only the affected spec, never the whole suite (`npm run test:e2e`, about 26 min) unless asked. For a launch-only check, as CI does: `E2E_NO_FIXTURES=1 npx playwright test tests/e2e/startup.spec.ts --reporter=line`.

If a step fails, fix the cause and rerun from that step, at most 3 rounds; still failing, stop and report to the owner with the output. Never weaken, skip or delete a test to get green; report a flaky test instead of silencing it.

Report the commands you ran and what each printed (pass/fail counts, lint errors and warnings). Don't report success without them.
