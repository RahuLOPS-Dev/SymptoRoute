import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { getCurrentUser } from "@/lib/auth"
import { patientFeedbackAllowed, isCorrectableSpeciality } from "@/lib/corrections"

/**
 * POST /api/symptom/feedback — capture patient feedback on a triage result.
 *
 * This is the WEAK signal: a patient saying "this looks wrong" (optionally
 * "it was actually X"). It NEVER influences routing directly — it lands in
 * the corrections queue as "pending" and only a doctor/admin approval
 * (see /api/corrections) makes it take effect in the override layer.
 *
 * Body:
 *   {
 *     symptomsText:         string   (required — the original input)
 *     symptoms:             string[] (extracted symptoms from the result)
 *     predictedDisease:     string | null
 *     predictedSpeciality:  string
 *     correctedSpeciality?: string   ("what it actually was" — optional)
 *     correctedDisease?:    string   (free-text condition — optional)
 *     note?:                string
 *   }
 *
 * Anti-poisoning: 5 submissions/hour per identity (user id or IP). Anonymous
 * feedback is allowed (logged-out users get results too) but is tagged as
 * such for the reviewers.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null)
    if (!body) {
      return NextResponse.json({ success: false, message: "Invalid request body." }, { status: 400 })
    }

    const symptomsText = String(body.symptomsText ?? "").trim()
    if (!symptomsText || symptomsText.length > 1000) {
      return NextResponse.json(
        { success: false, message: "The original symptom description is required." },
        { status: 400 }
      )
    }

    const symptoms = Array.isArray(body.symptoms)
      ? body.symptoms.slice(0, 40).map((s: unknown) => String(s).slice(0, 80)).filter(Boolean)
      : []
    const predictedSpeciality = String(body.predictedSpeciality ?? "").slice(0, 60)
    const predictedDisease = body.predictedDisease ? String(body.predictedDisease).slice(0, 120) : null

    // Optional "what was it actually?" — validated against the 18 seeded
    // specialities so the queue only ever contains actionable answers.
    const correctedSpeciality = String(body.correctedSpeciality ?? "").trim()
    if (correctedSpeciality && !isCorrectableSpeciality(correctedSpeciality)) {
      return NextResponse.json(
        { success: false, message: "Unknown speciality selected." },
        { status: 400 }
      )
    }
    const correctedDisease = body.correctedDisease
      ? String(body.correctedDisease).slice(0, 120).trim()
      : null
    const note = body.note ? String(body.note).slice(0, 500).trim() : ""

    // A thumbs-down must say SOMETHING actionable for the reviewers: either
    // a corrected speciality or a note. Pure "wrong" with no content is not
    // reviewable — the reviewer would be guessing.
    if (!correctedSpeciality && !correctedDisease && !note) {
      return NextResponse.json(
        { success: false, message: "Please say what the problem was — pick a speciality or leave a note." },
        { status: 400 }
      )
    }

    // Rate limit (weak-signal poisoning defense).
    const user = await getCurrentUser(req)
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "anonymous"
    const rateKey = user ? `user:${user.id}` : `ip:${ip}`
    if (!patientFeedbackAllowed(rateKey)) {
      return NextResponse.json(
        { success: false, message: "Too many feedback submissions this hour. Please try again later." },
        { status: 429 }
      )
    }

    await db.correction.create({
      data: {
        symptomsText,
        symptoms: JSON.stringify([...new Set(symptoms)].sort()),
        predictedDisease,
        predictedSpeciality,
        correctedSpeciality: correctedSpeciality || "General physician", // placeholder until reviewed
        correctedDisease,
        correctedSeverity: "moderate",
        note,
        source: "patient",
        status: "pending",
        submittedBy: user ? `patient ${user.name} (${user.id})` : `anonymous (${ip})`,
      },
    })

    return NextResponse.json({
      success: true,
      message: "Thank you — your feedback has been sent to our medical team for review.",
    })
  } catch (e) {
    console.error("[symptom-feedback] error:", e)
    return NextResponse.json(
      { success: false, message: "Could not submit feedback right now." },
      { status: 500 }
    )
  }
}
