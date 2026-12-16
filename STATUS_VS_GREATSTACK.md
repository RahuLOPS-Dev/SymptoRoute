# SymptoRoute — Status vs GreatStack Prescripto Feature Plan

This maps every feature from the GreatStack Prescripto tutorial to its status in SymptoRoute.

**Stack**: Vite + React (JS) + Express + Mongoose + bcrypt + JWT + Flask (RF-only ML). No Next.js, no Prisma, no SQLite, no LLM.

Legend: ✅ done · 🔁 done differently · ⚠️ partial · ❌ not built

---

## Part 1 — Frontend (Patient Website)

| Time | GreatStack feature | Status | Notes |
|---|---|---|---|
| 00:00 | Project intro & feature demo | ✅ | |
| 08:11 | Project setup & React install (Vite) | ✅ | Vite + React + JavaScript/JSX |
| 15:31 | Adding assets & Tailwind CSS | ✅ | Tailwind CSS v3.4. Assets in `public/`. |
| 22:20 | React Router Dom | ✅ | |
| 28:46 | Navigation bar component | ✅ | |
| 52:23 | Header section (hero) | ✅ | |
| 1:12:37 | Specialty menu | ✅ | |
| 1:12:37 | Top doctors list | ✅ | |
| 1:32:07 | Promo banner component | ✅ | |
| 1:39:45 | Multi-column footer | ✅ | |
| 1:49:55 | All Doctors page with filters | ✅ | |
| 2:09:01 | Appointment details page | ✅ | |
| 2:27:13 | Available booking slots logic | ✅ | Includes past-slot prevention. |
| 2:54:43 | Related doctors section | ❌ | TODO. |
| 3:20:13 | Login & registration page | ✅ | |
| 3:36:25 | Editable user profile page | ⚠️ | Editable, but no image upload yet. |
| 4:05:05 | My Appointments page | ✅ | Includes Missed/Upcoming/Cancelled/Completed statuses. |

---

## Backend Part 1 — Server, Models, Admin Panel

| Time | GreatStack feature | Status | Notes |
|---|---|---|---|
| 4:33:51 | Backend server setup (Express) | ✅ | Express on port 4000. |
| 4:41:25 | Simple Express app | ✅ | |
| 4:44:13 | Restart on changes (nodemon) | ✅ | `npm run dev` = nodemon. |
| 4:49:16 | Database user + connection string | ✅ | MongoDB (Atlas or local). |
| 4:51:57 | MongoDB Atlas connection | ✅ | |
| 4:57:31 | Cloudinary storage | 🔁 | Configured as a dependency; integration in progress. |
| 5:00:26 | Doctor Model | ✅ | `backend/models/doctorModel.js` |
| 5:08:23 | User Model | ✅ | `backend/models/userModel.js` |
| 5:13:49 | Controller functions + admin panel | ✅ | User + admin + doctor controllers done. Admin panel UI in `admin/` app. |
| 5:16:46 | Multer middleware + file routes | 🔁 | Dependency added; integration in progress. |
| 5:22:37 | Admin router + endpoint | ✅ | `backend/routes/adminRoute.js` — 7 routes. |
| 5:34:20 | bcrypt password hashing | ✅ | bcrypt + jsonwebtoken (real JWT). |
| 5:40:05 | Store doctor data in DB | ✅ | `npm run seed` seeds 43 doctors. |
| 5:48:07 | Admin login | ✅ | `admin/src/pages/Login.jsx` (combined admin+doctor login). |
| 5:50:59 | Token generation | ✅ | Real JWT (jsonwebtoken). |
| 5:56:17 | Admin auth middleware | ✅ | `adminAuth` middleware (JWT-based). |
| 6:04:25–7:57:08 | Admin panel (login, dashboard, add-doctor, doctors-list, availability toggle) | ✅ | `admin/` app (Vite, port 5174). AdminContext + DoctorContext (GreatStack pattern). |
| 7:57:08 | Add 15 doctors + get-all-doctors API | ✅ | 43 doctors seeded; `GET /api/doctor/list`. |
| 8:35:16 | react-toastify notifications | ✅ | |
| 8:43:06 | User auth logic + JWT | ✅ | bcrypt + jsonwebtoken. |

---

## Backend Part 2 — User Auth, Profile, Appointments, Payments, Doctor Panel

| Time | GreatStack feature | Status | Notes |
|---|---|---|---|
| 9:00:15–9:19:52 | User registration + login + frontend integration | ✅ | |
| 9:25:02 | User profile API + auth middleware | ✅ | |
| 9:35:58–10:12:18 | Update profile (with image upload) | ⚠️ | Text update done; image upload (Cloudinary) in progress. |
| 10:14:53–10:48:24 | Book appointment logic + model + slots + save | ✅ | Atomic slot locking + past-slot prevention. |
| 10:54:00 | Slot availability based on date/time | ✅ | |
| 10:56:31 | Get user appointments | ✅ | |
| 11:10:20 | Date formatting helper | ✅ | |
| 11:13:18–11:29:55 | Cancel appointment (API + frontend + toggle + cancelled display) | ✅ | |
| 11:34:57–12:17:18 | **Razorpay payment integration** | ❌ | TODO — keys, order, verify, pay-online path. |
| 12:17:18–12:45:22 | Admin appointments page | ✅ | `admin/src/pages/Admin/AllAppointments.jsx` |
| 12:51:02–13:02:23 | Admin dashboard (appointments, patients, latest, earnings) | ✅ | `admin/src/pages/Admin/AdminDashboard.jsx` |
| 13:16:07–13:34:40 | **Doctor panel: login + auth + dashboard + appointments + profile** | ✅ | `admin/src/pages/Doctor/` (4 pages) |
| 13:42:52 | Doctor auth middleware | ✅ | `doctorAuth` middleware (JWT-based). |
| 14:15:12–14:23:41 | Doctor: mark appointment complete | ✅ | Backend done. |
| 14:23:41–14:32:21 | Doctor: cancel appointment | ✅ | Backend done. |
| 14:32:21–14:37:58 | Doctor dashboard (earnings, appointments, patients) | ✅ | Backend done. |
| 14:54:42–15:30:47 | Doctor profile (view + edit fees/address/availability) | ✅ | Backend done. |
| 15:35:57–15:51:30 | Pay-online toggle + doctor logout + availability toggle UI | ✅ | Doctor logout + availability toggle done. Pay-online = TODO (Razorpay). |

---

## SymptoRoute's additions over GreatStack (the ML layer)

These are NOT in the GreatStack tutorial — they're this project's differentiator:

| Feature | Status |
|---|---|
| Trained Random Forest symptom router (`rf_model.pkl`) | ✅ Kaggle dataset, 4920 rows, 131 symptoms, 41 diseases |
| AI Symptom Checker chatbot UI | ✅ |
| Safety fallback (vague/low-confidence → General Physician) | ✅ |
| Non-medical input detection ("keys locked in room") | ✅ |
| Wellness question handling ("how to stay healthy") | ✅ |
| Abuse handling (profanity, prompt-injection, insults) | ✅ |
| Emergency ambulance advice (108/112/102) | ✅ |
| Conversation history persistence | ✅ |
| Past-slot prevention (can't book a slot that already happened) | ✅ |
| Missed appointment status | ✅ |

---

## Summary

### ✅ Done
- Entire patient frontend (`frontend/`, port 5173) — Home, All Doctors, Appointment, Login, Profile, My Appointments, About, Contact
- Admin + Doctor panel (`admin/`, port 5174) — combined login, admin dashboard/add-doctor/doctors-list/all-appointments, doctor dashboard/appointments/profile
- User auth (bcrypt + JWT) + appointment booking + cancel + profile
- Backend admin + doctor routes (login, dashboard, appointments, complete/cancel, profile)
- The ML layer (trained RF on Kaggle dataset, chatbot UI, safety fallback, abuse handling, emergency advice)

### ❌ TODO (in build order)
1. **Razorpay payment integration** — keys, order creation, verification, pay-online path
2. **Related doctors section** on the appointment page
3. **Image upload** (Cloudinary + Multer) — for admin add-doctor + user profile picture
