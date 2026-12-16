/**
 * Seed script — populates the Doctor table with a full roster covering
 * ALL 20 specialities the app supports: the original 18 plus Psychiatrist
 * and Dentist (added 2026-11-15 so the mental-health-crisis and dental
 * rules route to the right bookable speciality instead of a GP stopgap).
 * Portraits live in /public/doctors/ (doc1..doc45.png; later waves reuse
 * gender-matched portraits from the pool — established third-wave pattern).
 *
 * All doctors are based in the Naini / Prayagraj 211010 region, Uttar
 * Pradesh, India — so the app shows real local addresses to patients.
 *
 * WORKING HOURS = staggered SHIFT MATRIX (2026-11-15): within each
 * speciality, doctors are assigned round-robin to shifts so that EVERY
 * speciality has doctors open every day of the week (incl. Sunday) and
 * across the whole bookable slot grid (08:00–21:00 IST):
 *   A 09:00-13:00 Mon–Sat      (early clinic)
 *   B 12:00-16:00 every day    (midday clinic)
 *   C 15:00-19:00 every day    (late-afternoon clinic)
 *   D 18:00-22:00 every day    (evening clinic)
 *   E 10:00-20:00 every day    (full-day clinic, 5th+ doctor in a group)
 * Coverage per speciality: Mon–Sat 09:00–22:00 continuous, Sunday
 * 12:00–22:00 continuous. Before this matrix every doctor was Mon–Sat
 * 10:00–19:00, so Sundays showed 100% "Closed now" and nothing was
 * bookable that day (live observation 2026-11-15, a Sunday).
 *
 * Also upserts an admin user (admin@symptoroute.dev — see the v64 security
 * note in main() for where its password comes from) so the admin panel can
 * be logged into on a fresh database.
 *
 * Run with:  bun run prisma/scripts/seed.ts
 * Re-runnable: upserts by email, never wipes booked slots.
 */
import { PrismaClient } from "@prisma/client"
import { scryptSync, randomBytes, timingSafeEqual } from "crypto"

const db = new PrismaClient()

// Inline scrypt password hashing (mirrors src/lib/auth.ts hashPassword).
// Inlined because the seed runs as a standalone bun script that imports
// @prisma/client directly (not the Next.js bundler path aliases).
function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex")
  const hash = scryptSync(password, salt, 64).toString("hex")
  return `${salt}:${hash}`
}

// All doctors are located in/around Naini, Prayagraj 211010, UP, India.
// The clinics/hospitals below are realistic local landmarks in the region.
const CITY_LINE = "Naini, Prayagraj 211010, Uttar Pradesh, India"

// Staggered shift matrix (see header). Days: 0=Sun..6=Sat (IST).
const SHIFTS = [
  "09:00-13:00;1,2,3,4,5,6",   // A early   Mon–Sat
  "12:00-16:00;0,1,2,3,4,5,6", // B midday  every day
  "15:00-19:00;0,1,2,3,4,5,6", // C late    every day
  "18:00-22:00;0,1,2,3,4,5,6", // D evening every day
  "10:00-20:00;0,1,2,3,4,5,6", // E full    every day (5th+ in a group)
] as const

type Seed = {
  name: string
  email: string
  speciality: string
  degree: string
  experience: number
  fees: number
  address1: string
  address2: string
  image: string
}

// Mutable counter for the round-robin shift assignment below: within each
// speciality, the Nth doctor (by order of appearance) gets SHIFTS[N % 5].
const SHIFT_COUNTERS = new Map<string, number>()
function shiftIndexBySpeciality(speciality: string): number {
  const i = SHIFT_COUNTERS.get(speciality) ?? 0
  SHIFT_COUNTERS.set(speciality, i + 1)
  return i
}

const DOCTORS: Seed[] = [
  // ── Original 15 (asset roster). Dr. Sarah Patel's portrait was swapped
  //    from doc3 (male) to doc16 (female) to fix a gender mismatch. ──
  { name: "Dr. Richard James", email: "richard.james@symptoroute.dev", speciality: "General physician", degree: "MBBS", experience: 4, fees: 50, address1: "Naini Civil Hospital, MG Road", address2: CITY_LINE, image: "/doctors/doc1.png" },
  { name: "Dr. Emily Larson", email: "emily.larson@symptoroute.dev", speciality: "Gynecologist", degree: "MBBS, MD (OBGYN)", experience: 3, fees: 60, address1: "Maternity & Women's Care, Naini", address2: CITY_LINE, image: "/doctors/doc2.png" },
  // FIXED: Sarah Patel (female) now uses a female portrait (doc16)
  { name: "Dr. Sarah Patel", email: "sarah.patel@symptoroute.dev", speciality: "Dermatologists", degree: "MBBS, MD (Dermatology)", experience: 1, fees: 30, address1: "SkinCare Clinic, Naini Bazaar", address2: CITY_LINE, image: "/doctors/doc16.png" },
  { name: "Dr. Christopher Lee", email: "christopher.lee@symptoroute.dev", speciality: "Pediatricians", degree: "MBBS, MD (Pediatrics)", experience: 2, fees: 40, address1: "Naini Children's Clinic", address2: CITY_LINE, image: "/doctors/doc4.png" },
  { name: "Dr. Jennifer Garcia", email: "jennifer.garcia@symptoroute.dev", speciality: "Neurologist", degree: "MBBS, MD, DM (Neurology)", experience: 4, fees: 50, address1: "Neuro & Spine Centre, Naini", address2: CITY_LINE, image: "/doctors/doc5.png" },
  { name: "Dr. Andrew Williams", email: "andrew.williams@symptoroute.dev", speciality: "Neurologist", degree: "MBBS, MD, DM (Neurology)", experience: 4, fees: 50, address1: "Neuro & Spine Centre, Naini", address2: CITY_LINE, image: "/doctors/doc6.png" },
  { name: "Dr. Christopher Davis", email: "christopher.davis@symptoroute.dev", speciality: "General physician", degree: "MBBS", experience: 4, fees: 50, address1: "Naini Civil Hospital, MG Road", address2: CITY_LINE, image: "/doctors/doc7.png" },
  { name: "Dr. Timothy White", email: "timothy.white@symptoroute.dev", speciality: "Gynecologist", degree: "MBBS, MD (OBGYN)", experience: 3, fees: 60, address1: "Maternity & Women's Care, Naini", address2: CITY_LINE, image: "/doctors/doc8.png" },
  { name: "Dr. Ava Mitchell", email: "ava.mitchell@symptoroute.dev", speciality: "Dermatologists", degree: "MBBS, MD (Dermatology)", experience: 1, fees: 30, address1: "SkinCare Clinic, Naini Bazaar", address2: CITY_LINE, image: "/doctors/doc9.png" },
  { name: "Dr. Jeffrey King", email: "jeffrey.king@symptoroute.dev", speciality: "Pediatricians", degree: "MBBS, MD (Pediatrics)", experience: 2, fees: 40, address1: "Naini Children's Clinic", address2: CITY_LINE, image: "/doctors/doc10.png" },
  { name: "Dr. Zoe Kelly", email: "zoe.kelly@symptoroute.dev", speciality: "Neurologist", degree: "MBBS, MD, DM (Neurology)", experience: 4, fees: 50, address1: "Neuro & Spine Centre, Naini", address2: CITY_LINE, image: "/doctors/doc11.png" },
  { name: "Dr. Patrick Harris", email: "patrick.harris@symptoroute.dev", speciality: "Neurologist", degree: "MBBS, MD, DM (Neurology)", experience: 4, fees: 50, address1: "Neuro & Spine Centre, Naini", address2: CITY_LINE, image: "/doctors/doc12.png" },
  { name: "Dr. Chloe Evans", email: "chloe.evans@symptoroute.dev", speciality: "General physician", degree: "MBBS", experience: 4, fees: 50, address1: "Naini Civil Hospital, MG Road", address2: CITY_LINE, image: "/doctors/doc13.png" },
  { name: "Dr. Ryan Martinez", email: "ryan.martinez@symptoroute.dev", speciality: "Gynecologist", degree: "MBBS, MD (OBGYN)", experience: 3, fees: 60, address1: "Maternity & Women's Care, Naini", address2: CITY_LINE, image: "/doctors/doc14.png" },
  { name: "Dr. Amelia Hill", email: "amelia.hill@symptoroute.dev", speciality: "Dermatologists", degree: "MBBS, MD (Dermatology)", experience: 1, fees: 30, address1: "SkinCare Clinic, Naini Bazaar", address2: CITY_LINE, image: "/doctors/doc15.png" },

  // ── Specialist roster covering the previously-empty specialities.
  //    All portraits are AI-generated and gender-verified. ──
  { name: "Dr. Robert Chen", email: "robert.chen@symptoroute.dev", speciality: "Cardiologist", degree: "MBBS, MD, DM (Cardiology)", experience: 15, fees: 120, address1: "Heart & Vascular Centre, Naini", address2: CITY_LINE, image: "/doctors/doc17.png" },
  { name: "Dr. Hana Kim", email: "hana.kim@symptoroute.dev", speciality: "Pulmonologist", degree: "MBBS, MD (Pulmonary Medicine)", experience: 10, fees: 85, address1: "Breathe Easy Clinic, Naini", address2: CITY_LINE, image: "/doctors/doc18.png" },
  { name: "Dr. Daniel Okafor", email: "daniel.okafor@symptoroute.dev", speciality: "Orthopedist", degree: "MBBS, MS (Orthopaedics)", experience: 16, fees: 90, address1: "City Orthopaedic Hospital, Naini", address2: CITY_LINE, image: "/doctors/doc19.png" },
  { name: "Dr. Aisha Bello", email: "aisha.bello@symptoroute.dev", speciality: "Endocrinologist", degree: "MBBS, MD, DM (Endocrinology)", experience: 12, fees: 95, address1: "Hormone & Diabetes Care, Naini", address2: CITY_LINE, image: "/doctors/doc20.png" },
  { name: "Dr. Marcus Webb", email: "marcus.webb@symptoroute.dev", speciality: "ENT Specialist", degree: "MBBS, MS (ENT)", experience: 11, fees: 75, address1: "Ear-Nose-Throat Clinic, Naini", address2: CITY_LINE, image: "/doctors/doc21.png" },
  { name: "Dr. Carlos Romero", email: "carlos.romero@symptoroute.dev", speciality: "Urologist", degree: "MBBS, MS, MCh (Urology)", experience: 13, fees: 95, address1: "UroCare Hospital, Naini", address2: CITY_LINE, image: "/doctors/doc22.png" },
  { name: "Dr. Sofia Andersson", email: "sofia.andersson@symptoroute.dev", speciality: "Rheumatologist", degree: "MBBS, MD, DM (Rheumatology)", experience: 9, fees: 80, address1: "Joint & Autoimmune Centre, Naini", address2: CITY_LINE, image: "/doctors/doc23.png" },
  { name: "Dr. Victor Hayes", email: "victor.hayes@symptoroute.dev", speciality: "General Surgeon", degree: "MBBS, MS (General Surgery)", experience: 18, fees: 110, address1: "Metropolitan Surgical Hospital, Naini", address2: CITY_LINE, image: "/doctors/doc24.png" },
  { name: "Dr. Samuel Osei", email: "samuel.osei@symptoroute.dev", speciality: "Vascular Surgeon", degree: "MBBS, MS, MCh (Vascular Surgery)", experience: 12, fees: 130, address1: "Vascular & Endovascular Institute, Naini", address2: CITY_LINE, image: "/doctors/doc25.png" },
  { name: "Dr. Priya Raman", email: "priya.raman@symptoroute.dev", speciality: "Infectious Disease Specialist", degree: "MBBS, MD (Internal Medicine), Fellowship in Infectious Diseases", experience: 10, fees: 100, address1: "Infectious Disease Unit, Naini Civil Hospital", address2: CITY_LINE, image: "/doctors/doc26.png" },
  { name: "Dr. Arjun Malhotra", email: "arjun.malhotra@symptoroute.dev", speciality: "Gastroenterologist", degree: "MBBS, MD, DM (Gastroenterology)", experience: 17, fees: 110, address1: "GI & Liver Centre, Naini", address2: CITY_LINE, image: "/doctors/doc27.png" },

  // ── Second doctors for the most-routed specialities (unique faces). ──
  { name: "Dr. Ananya Reddy", email: "ananya.reddy@symptoroute.dev", speciality: "Cardiologist", degree: "MBBS, MD, DM (Cardiology)", experience: 13, fees: 115, address1: "Heart & Vascular Centre, Naini", address2: CITY_LINE, image: "/doctors/doc28.png" },
  { name: "Dr. Vikram Rao", email: "vikram.rao@symptoroute.dev", speciality: "Gastroenterologist", degree: "MBBS, MD, DM (Gastroenterology)", experience: 14, fees: 105, address1: "GI & Liver Centre, Naini", address2: CITY_LINE, image: "/doctors/doc29.png" },
  { name: "Dr. Liam O'Connor", email: "liam.oconnor@symptoroute.dev", speciality: "Pulmonologist", degree: "MBBS, MD (Pulmonary Medicine)", experience: 11, fees: 88, address1: "Breathe Easy Clinic, Naini", address2: CITY_LINE, image: "/doctors/doc30.png" },
  { name: "Dr. Maria Santos", email: "maria.santos@symptoroute.dev", speciality: "Orthopedist", degree: "MBBS, MS (Orthopaedics)", experience: 8, fees: 92, address1: "City Orthopaedic Hospital, Naini", address2: CITY_LINE, image: "/doctors/doc31.png" },

  // ── Third wave: more doctors for every speciality so patients have
  //    more choice. Reuses existing gender-matched portraits. ──
  { name: "Dr. Olivia Bennett", email: "olivia.bennett@symptoroute.dev", speciality: "General physician", degree: "MBBS, MD (Internal Medicine)", experience: 6, fees: 55, address1: "Naini Family Clinic, Civil Lines", address2: CITY_LINE, image: "/doctors/doc13.png" },
  { name: "Dr. Henry Clark", email: "henry.clark@symptoroute.dev", speciality: "General physician", degree: "MBBS", experience: 9, fees: 60, address1: "MG Road Poly Clinic, Naini", address2: CITY_LINE, image: "/doctors/doc7.png" },
  { name: "Dr. Isabella Russo", email: "isabella.russo@symptoroute.dev", speciality: "Gynecologist", degree: "MBBS, MD (OBGYN)", experience: 7, fees: 70, address1: "Maternity & Women's Care, Naini", address2: CITY_LINE, image: "/doctors/doc11.png" },
  { name: "Dr. Nathan Brooks", email: "nathan.brooks@symptoroute.dev", speciality: "Dermatologists", degree: "MBBS, MD (Dermatology)", experience: 5, fees: 45, address1: "DermaCare Plus, Naini Bazaar", address2: CITY_LINE, image: "/doctors/doc12.png" },
  { name: "Dr. Grace Park", email: "grace.park@symptoroute.dev", speciality: "Pediatricians", degree: "MBBS, MD (Pediatrics)", experience: 6, fees: 50, address1: "Naini Children's Clinic", address2: CITY_LINE, image: "/doctors/doc15.png" },
  { name: "Dr. Oliver Hughes", email: "oliver.hughes@symptoroute.dev", speciality: "Neurologist", degree: "MBBS, MD, DM (Neurology)", experience: 8, fees: 75, address1: "Neuro & Spine Centre, Naini", address2: CITY_LINE, image: "/doctors/doc8.png" },
  { name: "Dr. Maya Patel", email: "maya.patel@symptoroute.dev", speciality: "Cardiologist", degree: "MBBS, MD, DM (Cardiology)", experience: 11, fees: 120, address1: "Heart & Vascular Centre, Naini", address2: CITY_LINE, image: "/doctors/doc16.png" },
  { name: "Dr. Ethan Cole", email: "ethan.cole@symptoroute.dev", speciality: "Pulmonologist", degree: "MBBS, MD (Pulmonary Medicine)", experience: 9, fees: 90, address1: "Breathe Easy Clinic, Naini", address2: CITY_LINE, image: "/doctors/doc10.png" },
  { name: "Dr. Sophia Miller", email: "sophia.miller@symptoroute.dev", speciality: "Endocrinologist", degree: "MBBS, MD, DM (Endocrinology)", experience: 10, fees: 100, address1: "Hormone & Diabetes Care, Naini", address2: CITY_LINE, image: "/doctors/doc9.png" },
  { name: "Dr. James Carter", email: "james.carter@symptoroute.dev", speciality: "ENT Specialist", degree: "MBBS, MS (ENT)", experience: 12, fees: 80, address1: "Ear-Nose-Throat Clinic, Naini", address2: CITY_LINE, image: "/doctors/doc4.png" },
  { name: "Dr. Priya Sharma", email: "priya.sharma@symptoroute.dev", speciality: "Urologist", degree: "MBBS, MS, MCh (Urology)", experience: 11, fees: 100, address1: "UroCare Hospital, Naini", address2: CITY_LINE, image: "/doctors/doc2.png" },
  { name: "Dr. Alexander Reed", email: "alexander.reed@symptoroute.dev", speciality: "Rheumatologist", degree: "MBBS, MD, DM (Rheumatology)", experience: 10, fees: 85, address1: "Joint & Autoimmune Centre, Naini", address2: CITY_LINE, image: "/doctors/doc1.png" },
  { name: "Dr. Hannah Fischer", email: "hannah.fischer@symptoroute.dev", speciality: "General Surgeon", degree: "MBBS, MS (General Surgery)", experience: 14, fees: 120, address1: "Metropolitan Surgical Hospital, Naini", address2: CITY_LINE, image: "/doctors/doc5.png" },

  // ── Oncologists (cancer care) — Naini/Prayagraj addresses. ──
  { name: "Dr. Neha Verma", email: "neha.verma@symptoroute.dev", speciality: "Oncologist", degree: "MBBS, MD, DM (Medical Oncology)", experience: 14, fees: 150, address1: "Cancer Care Centre, Naini Civil Hospital", address2: CITY_LINE, image: "/doctors/doc16.png" },
  { name: "Dr. Rohit Khanna", email: "rohit.khanna@symptoroute.dev", speciality: "Oncologist", degree: "MBBS, MD, DM (Medical Oncology)", experience: 16, fees: 160, address1: "Prayagraj Cancer Institute, Naini", address2: CITY_LINE, image: "/doctors/doc17.png" },
  { name: "Dr. Anika Joshi", email: "anika.joshi@symptoroute.dev", speciality: "Oncologist", degree: "MBBS, MS, MCh (Surgical Oncology)", experience: 12, fees: 170, address1: "Surgical Oncology Wing, Naini", address2: CITY_LINE, image: "/doctors/doc9.png" },

  // ── Ophthalmologists (eye care) — Naini/Prayagraj addresses. ──
  { name: "Dr. Arvind Menon", email: "arvind.menon@symptoroute.dev", speciality: "Ophthalmologist", degree: "MBBS, MS (Ophthalmology)", experience: 13, fees: 90, address1: "Naini Eye Hospital, MG Road", address2: CITY_LINE, image: "/doctors/doc1.png" },
  { name: "Dr. Kavya Nair", email: "kavya.nair@symptoroute.dev", speciality: "Ophthalmologist", degree: "MBBS, MS (Ophthalmology)", experience: 9, fees: 85, address1: "Prayagraj Eye Care Centre, Naini", address2: CITY_LINE, image: "/doctors/doc2.png" },
  { name: "Dr. Sanjay Gupta", email: "sanjay.gupta@symptoroute.dev", speciality: "Ophthalmologist", degree: "MBBS, MS, Fellowship (Retina)", experience: 15, fees: 110, address1: "Retina & LASIK Centre, Naini", address2: CITY_LINE, image: "/doctors/doc7.png" },

  // ── Psychiatrists (mental health) — NEW speciality 2026-11-15. The
  //    mental-health-crisis rule used to stop at a General physician only
  //    because no Psychiatrist was seeded; now crisis AND non-crisis
  //    mental-health presentations route to a bookable specialist. ──
  { name: "Dr. Meera Iyer", email: "meera.iyer@symptoroute.dev", speciality: "Psychiatrist", degree: "MBBS, MD (Psychiatry)", experience: 12, fees: 110, address1: "Mind & Wellness Centre, Naini", address2: CITY_LINE, image: "/doctors/doc32.png" },
  { name: "Dr. Rajan Kapoor", email: "rajan.kapoor@symptoroute.dev", speciality: "Psychiatrist", degree: "MBBS, MD (Psychiatry)", experience: 15, fees: 120, address1: "Mind & Wellness Centre, Naini", address2: CITY_LINE, image: "/doctors/doc33.png" },
  { name: "Dr. Fatima Sheikh", email: "fatima.sheikh@symptoroute.dev", speciality: "Psychiatrist", degree: "MBBS, MD (Psychiatry)", experience: 9, fees: 100, address1: "Naini Mental Health Clinic, MG Road", address2: CITY_LINE, image: "/doctors/doc34.png" },
  { name: "Dr. David Fernandes", email: "david.fernandes@symptoroute.dev", speciality: "Psychiatrist", degree: "MBBS, DPM (Psychiatry)", experience: 7, fees: 95, address1: "Mind & Wellness Centre, Naini", address2: CITY_LINE, image: "/doctors/doc35.png" },

  // ── Dentists — NEW speciality 2026-11-15. The dental-trauma rule used
  //    to end in an honest "this platform has no dentists" dead-end; now
  //    dental trauma AND ordinary dental complaints book a Dentist. ──
  { name: "Dr. Nikhil Mehta", email: "nikhil.mehta@symptoroute.dev", speciality: "Dentist", degree: "BDS, MDS (Conservative Dentistry)", experience: 11, fees: 80, address1: "Naini Dental Care, MG Road", address2: CITY_LINE, image: "/doctors/doc36.png" },
  { name: "Dr. Anjali Deshmukh", email: "anjali.deshmukh@symptoroute.dev", speciality: "Dentist", degree: "BDS", experience: 6, fees: 60, address1: "Naini Dental Care, MG Road", address2: CITY_LINE, image: "/doctors/doc37.png" },
  { name: "Dr. Sameer Qureshi", email: "sameer.qureshi@symptoroute.dev", speciality: "Dentist", degree: "BDS, MDS (Oral & Maxillofacial Surgery)", experience: 14, fees: 95, address1: "Dental & Maxillofacial Clinic, Naini", address2: CITY_LINE, image: "/doctors/doc38.png" },
  { name: "Dr. Laura Gomes", email: "laura.gomes@symptoroute.dev", speciality: "Dentist", degree: "BDS, MDS (Orthodontics)", experience: 8, fees: 85, address1: "SmileCraft Orthodontics, Naini Bazaar", address2: CITY_LINE, image: "/doctors/doc39.png" },

  // ── Fourth wave (2026-11-15): top-up to ≥4 doctors per speciality so
  //    every speciality has full shift coverage. Reuses gender-matched
  //    portraits from the pool (established pattern). ──
  { name: "Dr. Kabir Anand", email: "kabir.anand@symptoroute.dev", speciality: "Pediatricians", degree: "MBBS, MD (Pediatrics)", experience: 8, fees: 55, address1: "Naini Children's Clinic", address2: CITY_LINE, image: "/doctors/doc40.png" },
  { name: "Dr. Sanya Kapoor", email: "sanya.kapoor@symptoroute.dev", speciality: "Cardiologist", degree: "MBBS, DNB (Cardiology)", experience: 10, fees: 115, address1: "Heart & Vascular Centre, Naini", address2: CITY_LINE, image: "/doctors/doc41.png" },
  { name: "Dr. Omar Farooq", email: "omar.farooq@symptoroute.dev", speciality: "Pulmonologist", degree: "MBBS, MD (Pulmonary Medicine)", experience: 7, fees: 82, address1: "Breathe Easy Clinic, Naini", address2: CITY_LINE, image: "/doctors/doc42.png" },
  { name: "Dr. Tara Menon", email: "tara.menon@symptoroute.dev", speciality: "Orthopedist", degree: "MBBS, MS (Orthopaedics)", experience: 9, fees: 88, address1: "City Orthopaedic Hospital, Naini", address2: CITY_LINE, image: "/doctors/doc43.png" },
  { name: "Dr. George Varghese", email: "george.varghese@symptoroute.dev", speciality: "Orthopedist", degree: "MBBS, MS (Orthopaedics), Fellowship (Joint Replacement)", experience: 19, fees: 105, address1: "Joint Replacement Institute, Naini", address2: CITY_LINE, image: "/doctors/doc44.png" },
  { name: "Dr. Nandita Roy", email: "nandita.roy@symptoroute.dev", speciality: "Endocrinologist", degree: "MBBS, MD, DM (Endocrinology)", experience: 8, fees: 92, address1: "Hormone & Diabetes Care, Naini", address2: CITY_LINE, image: "/doctors/doc45.png" },
  { name: "Dr. Imran Ali", email: "imran.ali@symptoroute.dev", speciality: "Endocrinologist", degree: "MBBS, MD, DM (Endocrinology)", experience: 13, fees: 98, address1: "Hormone & Diabetes Care, Naini", address2: CITY_LINE, image: "/doctors/doc1.png" },
  { name: "Dr. Kritika Bansal", email: "kritika.bansal@symptoroute.dev", speciality: "ENT Specialist", degree: "MBBS, MS (ENT)", experience: 7, fees: 72, address1: "Ear-Nose-Throat Clinic, Naini", address2: CITY_LINE, image: "/doctors/doc2.png" },
  { name: "Dr. Thomas Mathew", email: "thomas.mathew@symptoroute.dev", speciality: "ENT Specialist", degree: "MBBS, MS (ENT)", experience: 16, fees: 85, address1: "Naini ENT & Sinus Hospital", address2: CITY_LINE, image: "/doctors/doc3.png" },
  { name: "Dr. Shankar Iyer", email: "shankar.iyer@symptoroute.dev", speciality: "Urologist", degree: "MBBS, MS, MCh (Urology)", experience: 12, fees: 100, address1: "UroCare Hospital, Naini", address2: CITY_LINE, image: "/doctors/doc4.png" },
  { name: "Dr. Bella Rao", email: "bella.rao@symptoroute.dev", speciality: "Urologist", degree: "MBBS, MS, MCh (Urology)", experience: 6, fees: 90, address1: "UroCare Hospital, Naini", address2: CITY_LINE, image: "/doctors/doc5.png" },
  { name: "Dr. Devika Krishnan", email: "devika.krishnan@symptoroute.dev", speciality: "Rheumatologist", degree: "MBBS, MD, DM (Rheumatology)", experience: 11, fees: 82, address1: "Joint & Autoimmune Centre, Naini", address2: CITY_LINE, image: "/doctors/doc9.png" },
  { name: "Dr. Alan D'Souza", email: "alan.dsouza@symptoroute.dev", speciality: "Rheumatologist", degree: "MBBS, MD, DM (Rheumatology)", experience: 15, fees: 88, address1: "Joint & Autoimmune Centre, Naini", address2: CITY_LINE, image: "/doctors/doc6.png" },
  { name: "Dr. Naveen Chandra", email: "naveen.chandra@symptoroute.dev", speciality: "General Surgeon", degree: "MBBS, MS (General Surgery)", experience: 11, fees: 105, address1: "Metropolitan Surgical Hospital, Naini", address2: CITY_LINE, image: "/doctors/doc7.png" },
  { name: "Dr. Radhika Pillai", email: "radhika.pillai@symptoroute.dev", speciality: "General Surgeon", degree: "MBBS, MS (General Surgery)", experience: 9, fees: 100, address1: "Metropolitan Surgical Hospital, Naini", address2: CITY_LINE, image: "/doctors/doc9.png" },
  { name: "Dr. Yash Dayal", email: "yash.dayal@symptoroute.dev", speciality: "Vascular Surgeon", degree: "MBBS, MS, MCh (Vascular Surgery)", experience: 10, fees: 125, address1: "Vascular & Endovascular Institute, Naini", address2: CITY_LINE, image: "/doctors/doc10.png" },
  { name: "Dr. Cornelia D'Cruz", email: "cornelia.dcruz@symptoroute.dev", speciality: "Vascular Surgeon", degree: "MBBS, MS, MCh (Vascular Surgery)", experience: 14, fees: 135, address1: "Vascular & Endovascular Institute, Naini", address2: CITY_LINE, image: "/doctors/doc11.png" },
  { name: "Dr. Bharat Sahay", email: "bharat.sahay@symptoroute.dev", speciality: "Vascular Surgeon", degree: "MBBS, MS, MCh (Vascular Surgery)", experience: 8, fees: 118, address1: "Vascular & Endovascular Institute, Naini", address2: CITY_LINE, image: "/doctors/doc12.png" },
  { name: "Dr. Leela Varma", email: "leela.verma@symptoroute.dev", speciality: "Infectious Disease Specialist", degree: "MBBS, MD, Fellowship (Infectious Diseases)", experience: 7, fees: 92, address1: "Infectious Disease Unit, Naini Civil Hospital", address2: CITY_LINE, image: "/doctors/doc13.png" },
  { name: "Dr. Javed Ansari", email: "javed.ansari@symptoroute.dev", speciality: "Infectious Disease Specialist", degree: "MBBS, MD, Fellowship (Infectious Diseases)", experience: 12, fees: 105, address1: "Infectious Disease Unit, Naini Civil Hospital", address2: CITY_LINE, image: "/doctors/doc14.png" },
  { name: "Dr. Sara Thomas", email: "sara.thomas@symptoroute.dev", speciality: "Infectious Disease Specialist", degree: "MBBS, MD (Internal Medicine), Fellowship (Infectious Diseases)", experience: 9, fees: 98, address1: "Tropical Medicine Clinic, Naini", address2: CITY_LINE, image: "/doctors/doc15.png" },
  { name: "Dr. Mohit Bansal", email: "mohit.bansal@symptoroute.dev", speciality: "Gastroenterologist", degree: "MBBS, MD, DM (Gastroenterology)", experience: 10, fees: 100, address1: "GI & Liver Centre, Naini", address2: CITY_LINE, image: "/doctors/doc17.png" },
  { name: "Dr. Aditi Sahni", email: "aditi.sahni@symptoroute.dev", speciality: "Gastroenterologist", degree: "MBBS, MD, DM (Gastroenterology)", experience: 12, fees: 108, address1: "GI & Liver Centre, Naini", address2: CITY_LINE, image: "/doctors/doc18.png" },
  { name: "Dr. Vijay Raghavan", email: "vijay.raghavan@symptoroute.dev", speciality: "Oncologist", degree: "MBBS, MD, DM (Medical Oncology)", experience: 18, fees: 175, address1: "Prayagraj Cancer Institute, Naini", address2: CITY_LINE, image: "/doctors/doc19.png" },
  { name: "Dr. Ritu Malhotra", email: "ritu.malhotra@symptoroute.dev", speciality: "Ophthalmologist", degree: "MBBS, MS (Ophthalmology)", experience: 10, fees: 88, address1: "Prayagraj Eye Care Centre, Naini", address2: CITY_LINE, image: "/doctors/doc20.png" },
].map((d) => {
  // Shift-matrix assignment: round-robin within each speciality (by order
  // of appearance above) so every speciality has staggered, every-day
  // coverage. See the header comment for the coverage math.
  const i = shiftIndexBySpeciality(d.speciality)
  return {
    ...d,
    workingHours: SHIFTS[i % SHIFTS.length],
    about: `${d.degree} with ${d.experience} year${d.experience === 1 ? "" : "s"} of experience treating patients across ${d.speciality.toLowerCase()} cases.`,
  }
})

async function main() {
  console.log("\n🌱 Seeding SymptoRoute (Naini, Prayagraj region)…\n")

  // ── Admin user (upsert by email) — v64 security fix ──────────────────────
  // The old fallback wrote the LITERAL string "env ADMIN_PASSWORD" as the
  // password when the env var was missing — and this source file is served
  // publicly at /source-backup/latest.zip, so the live admin panel was
  // effectively passwordless-for-anyone-who-read-the-source. Closed:
  //
  //   password source, in priority order:
  //     1. ADMIN_PASSWORD env (Embarko env vars / local .env)
  //     2. the compiled-in scrypt HASH below (plaintext is NOT in the source;
  //        it was handed to the owner once — rotate via Admin → Settings)
  //
  //   the password is only ever WRITTEN when:
  //     - the admin row doesn't exist yet (fresh database), or
  //     - the stored hash still matches the retired public fallback, or
  //     - ADMIN_PASSWORD_FORCE=1 (explicit reset escape hatch)
  //   A password the owner sets in Admin → Settings survives every re-seed.
  const LEGACY_PUBLIC_FALLBACK = "env ADMIN_PASSWORD"
  const ADMIN_HASH_FALLBACK =
    "7fe1db5aabe69b4d79ca4ba5a369e394:ea2090b6fbac4398f01c1efe22fc5219886c9616dda60019fcaedf988e269aafdaea26b59a456612ca7cd0e0eb0a8ff5069b3a013f0092d101fec01280b2b732"

  function verifySeeded(password: string, stored: string): boolean {
    const [salt, hash] = stored.split(":")
    if (!salt || !hash) return false
    const storedBuf = Buffer.from(hash, "hex")
    const testBuf = scryptSync(password, salt, 64)
    return storedBuf.length === testBuf.length && timingSafeEqual(storedBuf, testBuf)
  }

  const envPw = (process.env.ADMIN_PASSWORD || "").trim()
  const forced = process.env.ADMIN_PASSWORD_FORCE === "1"
  const adminPw = envPw ? hashPassword(envPw) : ADMIN_HASH_FALLBACK

  const existingAdmin = await db.user.findUnique({ where: { email: "admin@symptoroute.dev" } })
  const stillLegacy =
    !!existingAdmin && verifySeeded(LEGACY_PUBLIC_FALLBACK, existingAdmin.password)
  const mustSetPassword = forced || !existingAdmin || stillLegacy

  await db.user.upsert({
    where: { email: "admin@symptoroute.dev" },
    update: {
      name: "SymptoRoute Admin",
      role: "admin",
      // A password the owner rotated in the panel is NEVER touched here.
      ...(mustSetPassword ? { password: adminPw } : {}),
    },
    create: {
      email: "admin@symptoroute.dev",
      name: "SymptoRoute Admin",
      password: adminPw,
      role: "admin",
      gender: "Not Selected",
      dob: "Not Selected",
      phone: "Not Selected",
      address1: "",
      address2: "",
    },
  })
  console.log(
    `  ✓  admin user  —  admin@symptoroute.dev  (${mustSetPassword ? (envPw ? "password: ADMIN_PASSWORD env" : "password: compiled hash") : "password: kept (owner-set)"})\n`
  )

  // ── Doctors ──
  // v80 security fix: NO shared plaintext password. The advertised demo
  // account (richard.james) keeps the public demo password, but STORED AS
  // a scrypt hash; every other doctor gets a unique random password. The
  // login route rejects any non-"salt:hash" row outright.
  const DEMO_DOCTOR_EMAIL = "richard.james@symptoroute.dev"
  const DEMO_DOCTOR_PASSWORD = "symptoroute-demo"
  const seedDoctorPassword = (email: string) =>
    email === DEMO_DOCTOR_EMAIL
      ? hashPassword(DEMO_DOCTOR_PASSWORD)
      : hashPassword(randomBytes(18).toString("hex"))
  for (const doc of DOCTORS) {
    await db.doctor.upsert({
      where: { email: doc.email },
      update: {
        name: doc.name,
        speciality: doc.speciality,
        degree: doc.degree,
        experience: doc.experience,
        about: doc.about,
        fees: doc.fees,
        address1: doc.address1,
        address2: doc.address2,
        image: doc.image,
        available: true,
        approved: true,
        paused: false,
        workingHours: doc.workingHours,
      },
      create: {
        name: doc.name,
        email: doc.email,
        speciality: doc.speciality,
        degree: doc.degree,
        experience: doc.experience,
        about: doc.about,
        fees: doc.fees,
        address1: doc.address1,
        address2: doc.address2,
        image: doc.image,
        available: true,
        approved: true,
        paused: false,
        workingHours: doc.workingHours,
        password: seedDoctorPassword(doc.email),
        slotsBooked: "{}",
      },
    })
    console.log(`  ✓  ${doc.name}  —  ${doc.speciality}  (${doc.workingHours})`)
  }

  // ── v80 doctor-credential migration ────────────────────────────────────
  // Historically every seeded doctor shared the PUBLIC demo password —
  // stored plaintext by old seeds, or as a scrypt hash of it by even older
  // data — and doctor-login accepted both. The fallback is gone; rotate
  // any row that can still be entered with a shared value: the demo
  // account keeps its (now hashed) demo password, everyone else gets a
  // unique random secret the admin can overwrite from the panel.
  {
    const SHARED_VALUES = [DEMO_DOCTOR_PASSWORD, "prescripto-demo"] // old schema default
    const legacy = await db.doctor.findMany({ select: { id: true, email: true, password: true } })
    let demoHashed = 0
    let rotated = 0
    for (const d of legacy) {
      if (d.email === DEMO_DOCTOR_EMAIL) {
        // the advertised demo account: keep the demo password, stored hashed
        if (!d.password.includes(":")) {
          await db.doctor.update({ where: { id: d.id }, data: { password: hashPassword(DEMO_DOCTOR_PASSWORD) } })
          demoHashed++
        }
        continue
      }
      const isShared = d.password.includes(":")
        ? SHARED_VALUES.some((v) => verifySeeded(v, d.password)) // hash of a shared value
        : SHARED_VALUES.includes(d.password) // plaintext shared value
      if (!isShared) continue
      await db.doctor.update({
        where: { id: d.id },
        data: { password: hashPassword(randomBytes(18).toString("hex")) },
      })
      rotated++
    }
    if (demoHashed + rotated > 0)
      console.log(
        `  🔒 v80 credential migration: ${demoHashed} demo account re-hashed, ${rotated} doctor(s) rotated off the shared password`
      )
  }

  // Remove any doctors no longer in the roster (and their appointments) so
  // re-seeding keeps the listing clean.
  const keepEmails = new Set(DOCTORS.map((d) => d.email))
  const stale = await db.doctor.findMany({ select: { id: true, email: true } })
  for (const s of stale) {
    if (!keepEmails.has(s.email)) {
      await db.appointment.deleteMany({ where: { doctorId: s.id } })
      await db.doctor.delete({ where: { id: s.id } })
      console.log(`  ×  removed stale doctor  ${s.email}`)
    }
  }

  // ── Coverage sanity report: doctors per speciality + per-shift counts ──
  const bySpec = new Map<string, number>()
  for (const d of DOCTORS) bySpec.set(d.speciality, (bySpec.get(d.speciality) ?? 0) + 1)
  console.log("\n📋 Coverage by speciality:")
  for (const [spec, n] of [...bySpec.entries()].sort((a, b) => a[0].localeCompare(b[0])))
    console.log(`    ${spec.padEnd(32)} ${n} doctor${n === 1 ? "" : "s"}`)
  const min = Math.min(...bySpec.values())
  console.log(`\n✅ Done. ${DOCTORS.length} doctors across ${bySpec.size} specialities are ready (min ${min} per speciality, staggered every-day shifts).\n`)
}

main()
  .catch((e) => {
    console.error("[seed] failed:", e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
