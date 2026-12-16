/**
 * Indian emergency-contact information shared across the SymptoRoute UI.
 *
 * The primary numbers below are the well-known national helplines:
 *  - 108  : Emergency ambulance service (EMS) — free, 24×7, in most states.
 *  - 102  : Centralised ambulance service for hospital transfers.
 *  - 112  : Single emergency number (police / ambulance / fire) — like 911.
 *  - 14416: Tele-MANAS national mental-health helpline (Round-4 audit: a
 *           self-harm crisis must surface crisis lines, not only 108/112).
 *  - 1800-599-0019: KIRAN mental-health helpline.
 *
 * If the primary number does not connect, the patient should try the backups
 * in order. Local (Prayagraj) numbers are listed last as the regional fallback.
 */
export const INDIAN_EMERGENCY_NUMBERS = [
  {
    label: "Ambulance (National Emergency Medical Service)",
    number: "108",
    href: "tel:108",
    note: "Free 24×7 ambulance. Use this first for medical emergencies.",
  },
  {
    label: "All-in-one Emergency (Police / Ambulance / Fire)",
    number: "112",
    href: "tel:112",
    note: "India's single emergency number — like 911. Works from any phone.",
  },
  {
    label: "Hospital Ambulance Service",
    number: "102",
    href: "tel:102",
    note: "Centralised ambulance for hospital transfers.",
  },
  {
    label: "UP State Emergency Helpline",
    number: "1070",
    href: "tel:1070",
    note: "Uttar Pradesh state emergency + disaster helpline.",
  },
  {
    label: "Prayagraj District Hospital (Local)",
    number: "+91-532-2461700",
    href: "tel:+915322461700",
    note: "SRN Hospital, Prayagraj — nearest large government hospital to Naini.",
  },
  {
    label: "Women Helpline",
    number: "1091",
    href: "tel:1091",
    note: "24×7 women's emergency helpline.",
  },
  {
    label: "Child Helpline",
    number: "1098",
    href: "tel:1098",
    note: "24×7 child emergency helpline.",
  },
  {
    label: "Tele-MANAS Mental Health Helpline",
    number: "14416",
    href: "tel:14416",
    note: "National 24×7 free & confidential mental-health support (also 1800-891-4416). Call if there are thoughts of self-harm, or voices/hallucinations.",
  },
  {
    label: "KIRAN Mental Health Helpline",
    number: "1800-599-0019",
    href: "tel:18005990019",
    note: "24×7 mental-health crisis and counselling helpline (Ministry of Social Justice).",
  },
] as const

// The headline disclaimer text — used on the symptom checker header + AI cards.
export const AI_DISCLAIMER =
  "Don't rely on AI alone. This assistant is for routing only — it is NOT a diagnosis. " +
  "If you feel something is seriously wrong, call an ambulance immediately."

// Severe-red-flag symptoms that warrant an ambulance regardless of the AI's routing.
// (Round-6 additions: the eight emergency families from the 2026-11-16 live
// audit — snake bite, overdose, burns, heat stroke, swallowed battery,
// retinal detachment, hypertensive crisis, animal bite/rabies.)
export const SEVERE_RED_FLAGS = [
  "chest pain or pressure spreading to the arm/jaw",
  "difficulty breathing or choking",
  "sudden weakness, drooping face, or slurred speech (stroke signs)",
  "severe bleeding that won't stop",
  "unconsciousness or seizure",
  "severe allergic reaction (swelling of face/throat)",
  "persistent severe pain (head, abdomen, chest)",
  "thoughts of self-harm",
  "snake bite — keep the limb still, anti-venom is time-critical",
  "overdose or poisoning (including swallowing many pills)",
  "severe burns or scalds — cool with running water 20 minutes",
  "hot dry skin with confusion after heat exposure (heat stroke)",
  "swallowed button battery or magnet — hospital within hours",
  "curtain or flash-burst over your vision (retinal detachment)",
  "blood pressure 180+/120+ with headache or vision changes",
  "any dog, cat, monkey or bat bite — rabies vaccine must start today",
] as const
