# E2E testing

The E2E suite uses real Chromium, the React SPA, Express API, Prisma, and a
dedicated MySQL database. It never uses the development or production database.

## Run locally

Install the root dependencies once, then run the suite:

```bash
npm install
npm run e2e
```

`e2e` starts the `ddc-e2e` MySQL compose project on port `13306`, resets its
schema with `prisma db push --force-reset`, seeds a test administrator and a
client, starts the API and SPA, and runs Chromium. The test database is reset on
every run. Tear it down, including its dedicated volume, with:

```bash
npm run e2e:down
```

The SPA uses port `13001` and the API uses `18081` by default. If a running
development API occupies that port, set `DDC_E2E_API_PORT` to a free port, for example
`DDC_E2E_API_PORT=18082 npm run e2e`. Playwright starts both test servers and fails
if either configured port is occupied.
The API receives a test-only session key from `playwright.config.ts`, so login
does not depend on session secrets in a local `.env` file.

For interactive diagnosis use `npm run e2e:ui`; use `npm run e2e:headed` to
watch the browser. Playwright retains screenshots, video, and a trace on retry
when a test fails.

## Authentication and data

The setup project logs in through `/login` using the seeded E2E-only account and
writes its generated storage state to `playwright/.auth/admin.json`. That file
is ignored by Git. Anonymous route tests use a separate browser project.

The minimal seed is in `server/scripts/e2e-seed.ts`. Add only the data required
by a new scenario there, or create scenario-specific data with a unique name;
do not reuse development data or commit credentials from another environment.

## Ticketing

`e2e/specs/ticketing.spec.ts` covers the stage and seat availability on mobile, one purchase
through the real storefront, and the staff flow for creating a layout and opening sales. The
purchase test also covers finding the order, admitting one guest and refunding the other seat.

- The seed creates a hall, a published seat map and the event `e2e-gala` with one session on sale.
- `e2e:setup` builds the storefront bundle into `server/public/tickets`; the API serves it at
  `http://127.0.0.1:18081/tickets/`.
- The only replaced third party is Mollie: `TICKETING_FAKE_PAYMENTS=true` in `playwright.config.ts`
  swaps in the in-process fake gateway, whose checkout page the spec clicks through. It is
  unreachable unless `MODE=development`.
- Turnstile keys are blanked in the same config, so a local `.env` cannot turn the checkout
  captcha on.

## Adding a test

Place a spec under `e2e/specs/`. Prefer role, label, placeholder, and stable
text locators. Test user-visible outcomes through the real API, and confirm
mutations with a reload when persistence matters. Do not use fixed delays.
