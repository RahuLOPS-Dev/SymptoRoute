// Shared types for the SymptoRoute frontend

export type Doctor = {
  id: string
  name: string
  email: string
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
  workingHours?: string
  paused?: boolean
  approved?: boolean
}

export type PublicDoctor = Omit<Doctor, "email" | "slotsBooked" | "password"> & {
  slotsBooked?: Record<string, string[]>
  workingHours: string
  paused: boolean
  approved: boolean
}

export type UserProfile = {
  id: string
  name: string
  email: string
  phone: string
  dob: string
  gender: string
  age?: string
  address1: string
  address2: string
  // Profile photo — either a self-contained data: URL (photo uploaded on the
  // profile page, resized/compressed client-side) or an https: URL. "" when
  // the user has no photo yet.
  image?: string
  role?: string
}

export type Appointment = {
  id: string
  userId: string
  doctorId: string
  slotDate: string
  slotTime: string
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

export type View =
  | "home"
  | "doctors"
  | "about"
  | "contact"
  | "login"
  | "my-profile"
  | "my-appointments"
  | "appointment"
  | "symptom-checker"
  | "admin-panel"
  | "doctor-panel"

// Self-care guide attached to a result when the predicted condition has a
// curated plan (Kaggle SympScan enrichment, CC0). Informational only — the
// UI shows a "not a treatment plan" note next to it.
export type CarePlan = {
  disease: string
  description: string
  precautions: string[]
  diet: string[]
  workouts: string[]
  medications: string[]
}

export type SymptomAnalysis = {
  ai_summary: string
  extracted_symptoms: string[]
  predicted_disease: string | null
  confidence_score: number
  severity: string
  slot_window: number
  reasoning?: string[]
  fallback_applied: boolean
  final_speciality: string
  confidence_threshold: number
  doctors: PublicDoctor[]
  // When the input is NOT a medical symptom (e.g. "my keys are locked in the
  // car"), is_medical is false and the app shows non_medical_note instead of
  // forcing a doctor referral. doctors is empty in that case.
  is_medical: boolean
  non_medical_note: string | null
  advisory_note?: string | null
  // How this result was produced (v2 model):
  //  - "model":       statistical prediction — confidence_score is a real
  //                   speciality-level posterior (0-100)
  //  - "safety-rule": deterministic clinical rule (cardiac override, red flags,
  //                   emergencies, named diseases/injuries) — no statistical
  //                   confidence applies, so confidence_score is 0
  //  - "fallback":    vague/low-confidence input escalated to a General
  //                   Physician — amber warning shown
  //  - "correction-override": this presentation was previously corrected and
  //                   the correction APPROVED by a doctor/admin — the verified
  //                   answer is returned deterministically before the model
  //                   runs (the same mistake cannot recur)
  // Absent on messages persisted before v2 (legacy inference handles them).
  routing_source?: "model" | "safety-rule" | "fallback" | "correction-override"
  // safety-rule results only: how strongly the ML model's speciality head
  // backs the rule's routing (0-100 posterior of the routed speciality).
  // Present only when agreement is meaningful (≥ 40) so the UI can render
  // "model independently agrees" without showing misleading low numbers.
  model_agreement?: number
  // Present when the predicted condition has a curated self-care guide
  // (description, precautions, diet, workouts, medication classes). Absent
  // or null when no plan exists — the UI then hides the section.
  care_plan?: CarePlan | null
  // correction-override results only: the verified-correct answer this
  // routing is based on ("what a doctor previously said this was"), shown
  // as a distinct "learned from a verified correction" badge in the UI.
  corrected_from?: string | null
  // v68 context carry: true when this analysis was produced by re-running
  // the cascade on the user's earlier messages PLUS the new one — the
  // follow-up alone extracted nothing ("I have had this since 6 days").
  // The UI shows a small "includes your earlier messages" note.
  merged_context?: boolean
}

export type ChatMessage = {
  id: string
  role: "user" | "ai"
  text?: string
  analysis?: SymptomAnalysis
  // ISO timestamp — set client-side for live messages and returned by the
  // history API for persisted ones. Absent on the intro message and on
  // messages persisted before this field existed client-side.
  createdAt?: string
}
