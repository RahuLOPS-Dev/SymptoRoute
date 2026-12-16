# SymptoRoute — Project Structure

> **Architecture note:** SymptoRoute is a **Next.js 16 full-stack application**.
> Unlike the original Prescripto (which had three separate runnable services —
> a Vite frontend, an Express backend, and a Flask ML service), this rebuild
> unifies all three concerns into a single Next.js project. This is the modern,
> production-recommended design for a Next.js app: the UI, the API, and the
> AI layer share one runtime, one TypeScript codebase, and one Prisma
> database client — so there is no duplication of types, no CORS issues, and
> no need to run three processes.
>
> If your course/assignment specifically requires a "frontend/backend/ML"
> split, see **Option B** at the bottom of this file.

---

## TL;DR — Where everything lives

| Original module | Conventional folder | Where it is in this project |
|---|---|---|
| **Frontend** (React UI) | `frontend/` | `src/app/`, `src/components/`, `src/store/`, `src/hooks/`, `public/` |
| **Backend** (REST API) | `backend/` | `src/app/api/**` (Next.js Route Handlers), `src/lib/auth.ts`, `src/lib/db.ts`, `prisma/` |
| **Machine Learning** | `ML Service/` | `src/app/api/symptom/analyze/route.ts` (LLM skill replaces the Flask + scikit-learn pipeline) |
| **Database** | `backend/models/` | `prisma/schema.prisma` (SQLite) or `prisma/schema.mongodb.prisma` (MongoDB) |
| **Seed data** | `backend/scripts/` | `prisma/scripts/seed.ts` (30 doctors, all 16 specialities) |
| **ML training/utility** | `ML Service/*.py` | `scripts/*.ts` (portrait classification & generation, used during dev) |
| **Static assets** | `frontend/src/assets/` | `public/doctors/`, `public/specialities/`, `public/illustrations/` |

---

## Frontend (the React UI)

Everything the browser renders:

```
src/app/                          # Next.js App Router pages + layout
  layout.tsx                       #   root layout (fonts, theme provider, toaster)
  page.tsx                         #   the single "/" route — orchestrates all views
  globals.css                      #   Tailwind theme (teal/emerald + violet accent)

src/components/
  ui/                              # shadcn/ui primitives (button, card, dialog, …)
  theme/                           # theme provider + dark/light toggle
  prescripto/                      # SymptoRoute-specific UI
    navbar.tsx                     #   sticky top nav with logo + auth dropdown
    footer.tsx                     #   sticky bottom footer
    doctor-card.tsx                #   reusable doctor card
    views/                         #   the 9 screens
      home-view.tsx                #     landing (hero, specialities, top doctors)
      doctors-view.tsx             #     All Doctors + speciality filter
      appointment-view.tsx         #     doctor detail + slot picker
      symptom-checker-view.tsx     #     the AI chatbot UI
      login-view.tsx              #     auth (signup/login)
      my-profile-view.tsx          #     user profile editor
      my-appointments-view.tsx     #     booked appointments list
      about-view.tsx              #     about page
      contact-view.tsx            #     contact form

src/store/app-store.ts            # Zustand store (client-side view router + auth)
src/hooks/                        # use-doctors, use-mobile, use-toast
public/                           # served as-is: logo, favicon, doctor portraits,
                                  #   speciality SVG icons, illustrations
```

**Run the frontend:** `bun run dev` → http://localhost:3000

---

## Backend (the REST API)

Every backend endpoint is a Next.js **Route Handler** (`route.ts`), so the
backend lives under `src/app/api/`. Each folder is one REST resource:

```
src/app/api/
  route.ts                         # health-check endpoint
  auth/
    register/route.ts              # POST /api/auth/register   → create account
    login/route.ts                 # POST /api/auth/login      → log in
    profile/route.ts               # GET|POST /api/auth/profile  → read/update
  doctors/
    route.ts                       # GET /api/doctors          → list all (public)
    [id]/route.ts                  # GET /api/doctors/:id      → single doctor
  appointments/
    route.ts                       # GET /api/appointments     → list mine
                                   # POST /api/appointments    → book a slot
    cancel/route.ts                # POST /api/appointments/cancel → cancel

src/lib/
  db.ts                            # Prisma client (singleton)
  auth.ts                          # session token + password hashing (scrypt)
  types.ts                         # shared TypeScript types
  api.ts                           # typed client-side fetch helper
  utils.ts                         # cn() className helper

prisma/
  schema.prisma                    # ACTIVE schema (SQLite) — User/Doctor/Appointment/Session
  schema.mongodb.prisma            # MongoDB variant (swap in for Atlas/production)
  scripts/seed.ts                  # seeds 30 doctors covering all 16 specialities
```

**Auth model:** session-token based. On login/register the server mints a
random token, stores it in the `Session` table, and returns it to the client.
The client sends it back via the `token` header on every authenticated
request. Passwords are hashed with Node's `crypto.scrypt` (no extra deps).

**Database:** Prisma ORM. `bun run db:push` syncs the schema;
`bun run prisma/scripts/seed.ts` loads the 30 doctors.

---

## Machine Learning (the AI symptom router)

The original project had a Flask service with a scikit-learn Random Forest
model. That entire pipeline is now **fully self-contained inside the Next.js
app — no external AI APIs, no separate ML service**:

```
src/app/api/symptom/analyze/route.ts   # POST /api/symptom/analyze
                                         body: { symptomsText: "…" }
src/lib/red-flags.ts                   # cardiac red-flag rules (deterministic,
                                         ALWAYS evaluated first)
src/lib/symptom-rules.ts               # symptom extraction from free text
src/lib/nb-predict.ts                  # in-process inference: two-headed
                                         logistic regression (softmax)
public/nb-model.json                   # the deployed model (v3) as plain JSON
```

Flow: extract symptoms from free text → red-flag rules short-circuit to
emergency guidance if triggered → otherwise the LogReg model scores all
713 conditions and 18 specialities in-process → safety fallback (vague input
or low confidence → General Physician) → care plan from the SympScan-derived
lookup tables.

**Why fully local (faculty requirement):**
- The ML part uses **zero external AI APIs** — inference is pure arithmetic
  on shipped weights; it works offline and is trivially reproducible.
- The model is a versioned artifact (`public/nb-model.json`) with a full
  training/eval trail in `scripts/` (Kaggle-origin training script, metrics,
  model reports) and a gold-standard release gate (`scripts/gold_symptoms_20.csv`).
- Retraining is offline batch work (`scripts/train-nb.ts`), not a runtime
  dependency.

**Development-time utilities** (not part of the running app):

```
scripts/
  train-nb.ts               # trains/updates the LogReg model from the dataset
  kaggle_train_model.py     # original Kaggle training script (reference)
  eval-metrics.py           # computes accuracy/precision/recall/F1 reports
  backup-embarko.sh         # one-command backup + redeploy
```

---

## Quick command reference

```bash
bun install                          # install dependencies
bun run db:push                      # create/sync the database (SQLite or MongoDB)
bun run prisma/scripts/seed.ts      # seed 30 doctors (all 16 specialities)
bun run dev                          # start dev server → http://localhost:3000
bun run lint                         # ESLint check
bun run build                        # production build (output: standalone)
```

---

## Option B — If you need a literal `frontend/` + `backend/` + `ml-service/` layout

This is only needed if your assignment/evaluator explicitly requires the
three-folder split. It is a non-trivial refactor that breaks the unified
runtime, so do it only if required. The mapping would be:

```
symptoroute/
  frontend/         ← a new Vite/Next client app that calls the backend over HTTP
                      (move: src/components, src/store, src/hooks, public,
                       src/app/*.tsx minus src/app/api)
  backend/          ← an Express/Hono/Fastify server
                      (move: src/app/api/** → routes/, src/lib/* → lib/,
                       prisma/ stays here, src/lib/auth.ts → middleware/)
  ml-service/       ← a Python Flask/FastAPI service
                      (move: src/app/api/symptom/analyze/route.ts logic into a
                       /predict endpoint; use the original scikit-learn model
                       OR call the LLM skill from Python via the SDK)
```

Each would then be its own `package.json` (or `requirements.txt`) and run on
its own port. You'd lose the type-sharing benefit and add CORS config, but
the structure would match the conventional academic layout.

If you go this route, tell me and I can scaffold the three-service split for
you — but my recommendation is to keep the unified Next.js design and use the
mapping table at the top of this file when explaining the project.
