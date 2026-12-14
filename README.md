# AlphaTest

Web SQA test case management — projects, suites, cases, runs, attachments, and BYOK AI assists.

Built as a greenfield rebuild of [AlphaTest](https://github.com/kperpignant/AlphaTest) on the same stack pattern as [NIDORA](https://github.com/kperpignant/NIDORA):

| Layer | Tech |
| --- | --- |
| Frontend | Vite + React (SPA on Vercel) |
| Auth | Clerk → Convex JWT |
| Backend | Convex |
| Case / failure AI | OpenRouter (per-user API key) |
| Similarity / RAG | OpenAI `text-embedding-3-small` (per-user, optional) |

---

## Features

- Shared **projects** with email membership invites
- **Suites** → **test cases** (type, priority, status, labels, assignee, page URL, browser notes)
- **Attachments** via Convex file storage
- **Test runs** with per-case results and status rollup
- **AI (BYOK)**
  - Case authoring from a prompt
  - Similar-case search (embeddings)
  - Failure assist (likely causes, next checks, bug-report draft)

---

## Getting started

### Prerequisites

- Node.js 18+
- A [Convex](https://convex.dev) account
- A [Clerk](https://clerk.com) application
- OpenRouter API key per teammate who will use AI authoring / failure assist
- Optional: OpenAI API key per teammate for similar-case search

### 1. Install and link Convex

```bash
npm install
npx convex dev
```

This creates a Convex project, writes `VITE_CONVEX_URL`, and regenerates `convex/_generated`.

### 2. Configure Clerk

1. Create a Clerk application and enable the **Convex** JWT template (see [Convex + Clerk](https://docs.convex.dev/auth/clerk)).
2. Set the issuer on Convex:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-instance.clerk.accounts.dev
```

3. Copy env example and fill in keys:

```bash
cp .env.local.example .env.local
# set VITE_CONVEX_URL and VITE_CLERK_PUBLISHABLE_KEY
```

### 3. Run locally

```bash
npm run dev
```

Sign in with Clerk, then open **Settings** to paste your OpenRouter key (and optional OpenAI key).

---

## Deploy (Vercel + Convex)

Vite embeds `VITE_*` vars **at build time**. A blank production page almost always means one of them was missing during the Vercel build.

### 1. Vercel environment variables

In the Vercel project → **Settings → Environment Variables**, set for **Production** (and Preview if you use it):

| Name | Value |
| --- | --- |
| `VITE_CLERK_PUBLISHABLE_KEY` | Clerk publishable key (`pk_…`). **Not** `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`. |
| `CONVEX_DEPLOY_KEY` | Production deploy key from the Convex dashboard (Project Settings → Deploy Keys). Required so Vercel can push backend functions. |

`VITE_CONVEX_URL` is injected automatically by `convex deploy` during the Vercel build. You can still set it manually if you want; it is not required when `CONVEX_DEPLOY_KEY` is present.

Without `CONVEX_DEPLOY_KEY`, the Vercel build fails with `MissingAccessToken`.

### 2. Build command

`vercel.json` deploys Convex functions to production, then builds the frontend:

```text
npx convex deploy --cmd "npm run build" --cmd-url-env-var-name VITE_CONVEX_URL
```

Every GitHub push that triggers a Vercel deploy also pushes the backend. No separate `npx convex deploy` is needed for production.

### 3. Convex auth (required for deploy)

`convex/auth.config.ts` requires `CLERK_JWT_ISSUER_DOMAIN` on every Convex deployment. Without it, `npx convex deploy` fails after the Vite build with:

`Environment variable CLERK_JWT_ISSUER_DOMAIN is used in auth config file but its value was not set.`

Set it on production and as a **preview default** (so each Vercel preview deployment inherits it):

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-instance.clerk.accounts.dev --prod
npx convex env default set CLERK_JWT_ISSUER_DOMAIN https://your-instance.clerk.accounts.dev --type preview
```

Use your Clerk Frontend API URL (e.g. `https://outgoing-tetra-7120.clerk.accounts.dev`).

Do **not** set a shared `OPENROUTER_API_KEY` — users bring their own keys in Settings.

Optional model override:

```bash
npx convex env set OPENROUTER_MODEL openai/gpt-4o-mini
```

Local production-style build (requires Convex auth locally):

```bash
npm run deploy:vercel
```

---

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server (frontend only) |
| `npm run build` | Typecheck + production build |
| `npm run deploy:vercel` | Local Convex deploy + Vite build (same flow as Vercel) |
| `npx convex dev` | Local: push Convex functions to the *dev* deployment + regenerate types |

Production backend deploys happen automatically via the Vercel build command when you push to GitHub.

---

## AI (BYOK)

- Each user stores an OpenRouter key (and optional OpenAI key) on their user record.
- Client queries only receive `hasOpenRouterApiKey` / `hasOpenaiApiKey` — never raw secrets.
- Failure assist auto-runs when a result is marked failed **and** the executor has an OpenRouter key.
- Keys are visible to Convex deployment admins (hackathon BYOK tradeoff). Prefer revocable keys.

---
## License / provenance

Domain inspired by [kperpignant/AlphaTest](https://github.com/kperpignant/AlphaTest). Stack patterns adapted from [kperpignant/NIDORA](https://github.com/kperpignant/NIDORA).
