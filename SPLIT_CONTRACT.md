# SymptoRoute 3-Service Split — Shared Contract

This document defines the **exact API contract, shared types, and ports** that the three services (frontend, backend, ml-service) must follow so they interoperate. All three subagents MUST read this and conform to it.

## Architecture

```
symptoroute/
├── frontend/      # Vite + React + React Router (port 5173)
├── backend/       # Express + Mongoose + JWT  (port 4000)
├── ml-service/    # Python Flask + LLM skill (port 5000)
├── shared/        # shared TypeScript types (frontend + backend import)
├── README.md      # how to run all 3 locally
└── .env.example   # all env vars documented
```

## Ports
- **Frontend (Vite):** 5173
- **Backend (Express):** 4000
- **ML service (Flask):** 5000
- **MongoDB:** 27017 (local) or Atlas

## Request flow

```
Browser (5173) → POST /api/symptom/analyze → Backend (4000)
                                          → POST /predict → ML service (5000) → LLM skill
                                          ← {ok, data:{...}}
                                          ← queries MongoDB for doctors
                                          ← returns SymptomAnalysis
```

All other API calls (auth, doctors, appointments, chat) go directly Browser → Backend (4000). Only `/api/symptom/analyze` proxies through to the ML service.

## CORS

- Backend must enable CORS for `http://localhost:5173` (frontend origin).
- ML service must enable CORS for `http://localhost:4000` (backend origin).
- Frontend uses Vite's `VITE_BACKEND_URL` env var to point at the backend.

## Auth contract (shared by frontend + backend)

- Auth is **token-based**. The backend mints a random token (stored in a `sessions` MongoDB collection) on login/register and returns `{ token, user }`.
- The frontend stores the token in localStorage and sends it via the `token` HTTP header on every authenticated request.
- The backend's `userAuth` middleware reads `req.headers.token`, looks up the session, and attaches `req.user`.

## REST API contract (Backend on port 4000)

All responses use `{ success: boolean, message?: string, ...data }`.

### Auth
- `POST /api/user/register` — body `{ name, email, password }` → `{ success, message, token, user }`
- `POST /api/user/login` — body `{ email, password }` → `{ success, message, token, user }`
- `GET /api/user/profile` — header `token` → `{ success, user }`
- `POST /api/user/update-profile` — header `token`, body `{ name, phone, dob, gender, address1, address2 }` → `{ success, message, user }`

### Doctors
- `GET /api/doctor/list` → `{ success, doctors: PublicDoctor[] }`
- `GET /api/doctor/:id` → `{ success, doctor: PublicDoctor }`

### Appointments
- `GET /api/user/appointments` — header `token` → `{ success, appointments: Appointment[] }`
- `POST /api/user/book-appointment` — header `token`, body `{ doctorId, slotDate, slotTime }` → `{ success, message, appointmentId }`
- `POST /api/user/cancel` — header `token`, body `{ appointmentId }` → `{ success, message }`

### Symptom (proxies to ML service)
- `POST /api/symptom/analyze` — body `{ symptomsText }` → `{ success, data: SymptomAnalysis }`
  (public — no auth required; runs the abuse-guard first, then calls the ML service at port 5000)

### Chat history
- `GET /api/chat/messages` — header `token` → `{ success, messages: ChatMessage[] }`
- `POST /api/chat/messages` — header `token`, body `{ role, text?, analysis? }` → `{ success, id }`
- `DELETE /api/chat/clear` — header `token` → `{ success, message }`

## ML service API contract (Flask on port 5000)

- `POST /predict` — body `{ symptoms_text }` → `{ ok: true, data: {...} }` or `{ ok: false, error: "..." }`
  - Returns the parsed AI analysis object (extracted_symptoms, predicted_disease, confidence_score, severity, recommended_speciality, is_vague, is_medical, non_medical_note, reasoning).
  - Does NOT query the DB or return doctors — the backend does that after getting the speciality.
  - The backend applies the safety fallback (vague/low-confidence → "General physician") and queries MongoDB.

## Shared types (TypeScript — frontend + backend import from `shared/`)

```typescript
// shared/types.ts
export type PublicDoctor = {
  _id: string
  name: string
  speciality: string
  degree: string
  experience: number
  about: string
  fees: number
  address1: string
  address2: string
  image: string
  available: boolean
  slotsBooked: Record<string, string[]>
}

export type UserProfile = {
  _id: string
  name: string
  email: string
  phone: string
  dob: string
  gender: string
  address1: string
  address2: string
}

export type Appointment = {
  _id: string
  userId: string
  doctorId: string
  slotDate: string  // "d_m_yyyy"
  slotTime: string  // "10:00"
  amount: number
  cancelled: boolean
  isCompleted: boolean
  userName: string
  userEmail: string
  doctorName: string
  doctorSpeciality: string
  doctorImage: string
  doctorDegree: string
  doctorFees: number
  doctorAddress1: string
  doctorAddress2: string
  createdAt: string
}

export type SymptomAnalysis = {
  ai_summary: string
  extracted_symptoms: string[]
  predicted_disease: string | null
  confidence_score: number
  severity: string
  slot_window: number
  reasoning: string[]
  fallback_applied: boolean
  final_speciality: string
  confidence_threshold: number
  doctors: PublicDoctor[]
  is_medical: boolean
  non_medical_note: string | null
}

export type ChatMessage = {
  _id: string
  role: "user" | "ai"
  text?: string
  analysis?: SymptomAnalysis
}
```

## MongoDB collections (Mongoose)

- `users` — { name, email, password, gender, dob, phone, address1, address2, image }
- `doctors` — { name, email, password, speciality, degree, experience, about, fees, address1, address2, image, available, slotsBooked, date }
- `appointments` — { userId, doctorId, slotDate, slotTime, amount, cancelled, isCompleted, payment, userData, docData, date }
- `sessions` — { userId, token, createdAt, expiresAt }
- `chatmessages` — { userId, role, text, analysis, createdAt }

## Slot format (CRITICAL — frontend + backend must match)

- `slotDate` = `"d_m_yyyy"` with single-digit day/month NOT zero-padded. e.g. `"21_8_2026"`
  - Built with: `${d.getDate()}_${d.getMonth()+1}_${d.getFullYear()}`
- `slotTime` = one of `"10:00"`,`"11:00"`,`"12:00"`,`"13:00"`,`"14:00"`,`"15:00"`,`"16:00"`,`"17:00"`,`"18:00"`,`"19:00"` (10 hourly slots from 10am to 7pm)

## Seed data

The backend's `scripts/seedDoctors.js` should seed **43 doctors** with the same names, specialities, fees, Naini/Prayagraj addresses, and `/doctors/docN.png` image paths as the current Next.js seed (`prisma/scripts/seed.ts`). Port that data faithfully.

## ML service implementation

The ML service (`ml-service/app.py`) is a Flask app with one endpoint:
- `POST /predict` receives `{ symptoms_text }`
- Calls the **z-ai-web-dev-sdk via a small Node.js bridge script** (because the SDK is Node-only, not Python). The Flask app shells out to `node bridge.js` with the symptom text and parses the JSON result.
  - Alternative: the ML service can be a Node.js Express service instead of Flask if that's simpler (then it imports the SDK directly). **The user said "ml folder" — either Python Flask or Node Express is acceptable as long as it's a separate runnable service on port 5000.** I recommend Node Express for simplicity (direct SDK import, no shell-out).
- The LLM system prompt is the SAME as the current `buildSystemPrompt()` in `src/app/api/symptom/analyze/route.ts` — port it faithfully (including the `is_medical` / wellness / non-medical rules).

## Abuse handling

The backend's `/api/symptom/analyze` route runs the abuse-guard (`input-safety.ts` port → `backend/middleware/inputSafety.js`) BEFORE calling the ML service. If abusive/injection/too-long, return 400 without calling the ML service.
