# Admin + Doctor Panel — Contract Extension

Extends `SPLIT_CONTRACT.md` with admin + doctor auth + routes. All three agents (backend, frontend-admin, frontend-doctor) MUST conform to this.

## Auth model — role-tagged sessions

The `sessions` collection gains a `role` field:

```js
sessionSchema = {
  accountId: ObjectId,   // refs user OR doctor (depending on role)
  role: "user" | "doctor" | "admin",
  token: String (unique),
  createdAt, expiresAt
}
```

Existing user sessions keep working (role defaults to "user"). New endpoints:

### Admin login
- `POST /api/admin/login` — body `{ email, password }` → checks against a hardcoded admin credential set in `backend/.env` (`ADMIN_EMAIL`, `ADMIN_PASSWORD`) → creates a session with `role: "admin"` → returns `{ success, token }`.
- Admin middleware: `adminAuth` = resolves the session, requires `role === "admin"`, attaches `req.admin`.

### Doctor login
- `POST /api/doctor/login` — body `{ email, password }` → finds the doctor by email, verifies password with bcryptjs → creates a session with `role: "doctor"`, `accountId: doctor._id` → returns `{ success, token, doctor: { id, name, speciality, image } }`.
- Doctor middleware: `doctorAuth` = resolves the session, requires `role === "doctor"`, attaches `req.doctor` (the doctor document).

### Token header
All admin/doctor requests send `token` header (same as user). The middleware resolves role from the session.

## Admin REST API (port 4000, prefix `/api/admin`)

All require `adminAuth` except `/login`.

- `POST /api/admin/login` — body `{ email, password }` → `{ success, token }`
- `POST /api/admin/add-doctor` — body `{ name, email, speciality, degree, experience, fees, address1, address2, about, image }` → `{ success, message }` (hashes a default password, upserts by email)
- `GET /api/admin/doctors` → `{ success, doctors: PublicDoctor[] }` (full list, incl. email)
- `POST /api/admin/change-availability` — body `{ doctorId }` → toggles `available` → `{ success, message, available }`
- `GET /api/admin/appointments` → `{ success, appointments: Appointment[] }` (ALL appointments, newest first, with userData + docData populated)
- `POST /api/admin/cancel-appointment` — body `{ appointmentId }` → marks cancelled + frees the slot → `{ success, message }`
- `GET /api/admin/dashboard` → `{ success, dashData: { appointments, patients, earnings, latestAppointments } }`

## Doctor REST API (port 4000, prefix `/api/doctor`)

All require `doctorAuth` except `/login`.

- `POST /api/doctor/login` — body `{ email, password }` → `{ success, token, doctor: { id, name, speciality, image } }`
- `GET /api/doctor/appointments` → `{ success, appointments: Appointment[] }` (this doctor's only)
- `POST /api/doctor/complete-appointment` — body `{ appointmentId }` → marks isCompleted → `{ success, message }`
- `POST /api/doctor/cancel-appointment` — body `{ appointmentId }` → marks cancelled + frees slot → `{ success, message }`
- `GET /api/doctor/dashboard` → `{ success, dashData: { appointments, patients, earnings, latestAppointments } }` (this doctor's only)
- `GET /api/doctor/profile` → `{ success, docData: PublicDoctor }` (this doctor, no password)
- `POST /api/doctor/update-profile` — body `{ fees, about, address1, address2, available }` → updates this doctor → `{ success, message, docData }`

## Shared types (frontend)

```typescript
export type AdminDashboard = {
  appointments: number
  patients: number
  earnings: number
  latestAppointments: Appointment[]
}
export type DoctorDashboard = AdminDashboard // same shape, scoped to one doctor
```

## Frontend routes (Vite + React Router)

### Admin panel — `/admin/*` (NOT wrapped in the patient UserLayout; has its own AdminLayout with sidebar)
- `/admin/login` → AdminLogin (redirect to `/admin` if already authed)
- `/admin` → AdminDashboard (auth-gated, redirect to `/admin/login` if not)
- `/admin/add-doctor` → AddDoctor
- `/admin/doctors-list` → DoctorsList
- `/admin/appointments` → AllAppointments

### Doctor panel — `/doctor/*` (own DoctorLayout with sidebar)
- `/doctor/login` → DoctorLogin
- `/doctor` → DoctorDashboard (auth-gated)
- `/doctor/appointments` → DoctorAppointments
- `/doctor/profile` → DoctorProfile

### Auth state
The frontend store gains: `adminToken` (separate from user `token`) + `doctorToken` + `adminUser` + `doctorUser`. Or simpler: reuse `token`/`user` but tag with `role`. **Use separate tokens** to avoid clobbering a logged-in patient's session when an admin logs in.

## Ports + origins (unchanged)
- Frontend: 5173 (Vite proxy → :4000)
- Backend: 4000 (CORS for :5173)
- ML service: 5000
- MongoDB: 27017 or Atlas

## Default admin credentials (for demo)
Set in `backend/.env`:
```
ADMIN_EMAIL=admin@symptoroute.dev
ADMIN_PASSWORD=admin123
```
The AdminLogin page hints these so the demo is easy.

## Default doctor credentials
The seeded doctors all have password `symptoroute-demo` (set in `backend/scripts/seedDoctors.js`). The DoctorLogin page hints this.

## Theme
Both panels use the SAME cyan-blue theme as the patient frontend (primary hue 225, violet accent). Sidebar = dark navy with the SymptoRoute logo. Cards = white with soft shadows. Status badges: teal Upcoming, emerald Completed, rose Cancelled, amber Missed.
