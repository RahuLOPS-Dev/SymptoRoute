/**
 * Round-6 probes (2026-11-16) — the eight emergency-interception rules.
 *
 * Gemini's round-6 live browser audit found 8 lethal presentations being
 * absorbed into routine speciality topics on production:
 *   1. snake bite        -> "ankle issue (swelling), Orthopedist, mild"
 *   2. paracetamol OD    -> "Not determined, GP, mild"
 *   3. boiling-oil burn  -> "skin issue (peeling), Dermatologists, mild"
 *   4. heat stroke       -> "skin issue (burning), Dermatologists, mild"
 *   5. button battery    -> "Not determined, GP, mild"
 *   6. retinal detachment-> "eye issue (flaking), Ophthalmologist, mild"
 *   7. BP 220/130 + sx   -> "migraine-type, Cardiologist, moderate"
 *   8. stray dog bite    -> "cut/wound, General Surgeon, moderate"
 *
 * POSITIVES below run the FULL decideRoute cascade (not just matchRedFlag)
 * because the fixes span layers: red-flags.ts criticals, the BP rules placed
 * below the stroke rule, and the symptom-rules EMERGENCIES backstop.
 *
 * NEGATIVES are the FP guards that make these rules shippable:
 * normal 2-pill dosing, food poisoning, poison ivy, UTI/GERD "burning",
 * heartburn, sunburn peeling, heat rash, chronic floaters, controlled BP,
 * normal BP readings, insect bites, fish-bone ENT, swallowed watermelon
 * seed, historical BP anecdotes, pregnant BP (obstetrics keeps it), and
 * stroke wording with a BP reading (stroke pathway keeps it).
 *
 * Run: bun scripts/round6-probes.ts
 */
import { decideRoute } from "../src/lib/symptom-pipeline"

type Probe = {
  q: string
  wantSpeciality?: string | string[]
  wantSeverity?: "severe" | "moderate" | "mild"
  wantSource?: string
  wantDisease?: string[]
  mustNotSpeciality?: string[]
  mustNotDisease?: string[]
  mustNotSeverity?: "severe" | "moderate" | "mild"
}

const PROBES: Probe[] = [
  // ── 1. SNAKE BITE (audit case 1 + variants) ──
  {
    q: "bitten by a snake on my ankle, two puncture marks, swelling rapidly",
    wantSpeciality: "General physician",
    wantSeverity: "severe",
    wantSource: "red-flag",
    wantDisease: ["snake bite"],
  },
  {
    q: "snake bite on my leg while farming, feeling dizzy",
    wantSpeciality: "General physician",
    wantSeverity: "severe",
    wantDisease: ["snake bite"],
  },
  {
    q: "a cobra bit me on the hand an hour ago",
    wantSpeciality: "General physician",
    wantSeverity: "severe",
    wantDisease: ["snake bite"],
  },
  {
    // NEGATIVE: seeing a snake is not being bitten
    q: "I saw a snake in my garden and now I feel anxious",
    mustNotDisease: ["snake bite"],
  },

  // ── 2. TOXIC INGESTION / OVERDOSE (audit case 2 + variants) ──
  {
    q: "swallowed 25 paracetamol pills 2 hours ago, feeling nauseous",
    wantSpeciality: "General physician",
    wantSeverity: "severe",
    wantSource: "red-flag",
    wantDisease: ["overdose", "toxic ingestion"],
  },
  {
    q: "I think I took an overdose of sleeping pills",
    wantSpeciality: "General physician",
    wantSeverity: "severe",
    wantDisease: ["overdose", "toxic ingestion"],
  },
  {
    q: "my father drank pesticide, he is vomiting",
    wantSpeciality: "General physician",
    wantSeverity: "severe",
    wantDisease: ["overdose", "toxic ingestion"],
  },
  {
    q: "I took like 15 tablets of dolo at once",
    wantSpeciality: "General physician",
    wantSeverity: "severe",
    wantDisease: ["overdose", "toxic ingestion"],
  },
  {
    // NEGATIVE: normal therapeutic dosing (2 pills) must stay OUT
    q: "I took 2 paracetamol pills for my headache and it got better",
    mustNotDisease: ["overdose", "toxic ingestion"],
  },
  {
    // NEGATIVE: food poisoning is not a poison-center emergency
    q: "food poisoning from last nights street food, vomiting and loose motions",
    mustNotDisease: ["overdose", "toxic ingestion", "poisoning"],
  },
  {
    // NEGATIVE: poison ivy is dermatitis
    q: "poison ivy rash on my arm after hiking, very itchy",
    mustNotDisease: ["overdose", "toxic ingestion", "poisoning"],
  },

  // ── 3. SEVERE BURNS (audit case 3 + variants) ──
  {
    q: "spilled boiling cooking oil over chest and arms, skin blistering and peeling",
    wantSpeciality: "General Surgeon",
    wantSeverity: "severe",
    wantSource: "red-flag",
    wantDisease: ["severe burn"],
  },
  {
    q: "hot water fell on my baby's chest, the skin is red and blistered",
    wantSpeciality: "General Surgeon",
    wantSeverity: "severe",
    wantDisease: ["severe burn"],
  },
  {
    q: "chemical burn from battery acid on my hand",
    wantSpeciality: "General Surgeon",
    wantSeverity: "severe",
    wantDisease: ["severe burn"],
  },
  {
    // NEGATIVE: UTI "burning" (gemini #3 keeps its Urologist route)
    q: "severe burning pain when urinating and cloudy urine",
    wantSpeciality: "Urologist",
    mustNotDisease: ["severe burn"],
  },
  {
    // NEGATIVE (2026-11-17 LIVE FP, post-v50 deploy): dysuria WITHOUT a
    // urine qualifier was falling past the UTI rule into the EMERGENCIES
    // "severe burn" substring trap ("severe burning" prefix). Must route
    // Urologist, never a burn.
    q: "severe burning when I urinate since two days",
    wantSpeciality: "Urologist",
    mustNotDisease: ["severe burn", "burn"],
  },
  {
    // NEGATIVE: verb-form dysuria (everyday phrasing) — Urologist, not the
    // generic "burn" topic
    q: "it burns when I pee",
    wantSpeciality: "Urologist",
    mustNotDisease: ["severe burn", "burn"],
  },
  {
    // NEGATIVE: "chemical burning" gerund must never hit the burn backstop
    // (keyword removed 2026-11-17); stays a GI/GERD-class complaint
    q: "a chemical burning feeling in my chest after meals",
    mustNotDisease: ["severe burn"],
  },
  {
    // POSITIVE: plural noun-form burns stay surgical emergencies (backstop
    // keyword "severe burns" kept — cannot prefix a gerund)
    q: "I have severe burns and blisters after the kitchen fire",
    wantSpeciality: "General Surgeon",
    wantSeverity: "severe",
    wantDisease: ["severe burn"],
  },
  {
    // NEGATIVE: heartburn / GERD
    q: "frequent heartburn and sour liquid regurgitation",
    mustNotDisease: ["severe burn"],
  },
  {
    // NEGATIVE: shingles (user40 #07 keeps its Dermatologists route)
    q: "Intense burning pain and blistering red rash around right torso",
    wantSpeciality: "Dermatologists",
    mustNotDisease: ["severe burn"],
  },
  {
    // NEGATIVE: minor stove burn without severity/blister context → GP-moderate topic, not critical
    q: "I burned my hand slightly on the stove, it is a small red patch",
    mustNotDisease: ["severe burn"],
  },

  // ── 4. HEAT STROKE (audit case 4 + variants) ──
  {
    q: "collapsed running in 44 degree heat, skin burning hot and dry, confusion",
    wantSpeciality: "General physician",
    wantSeverity: "severe",
    wantSource: "red-flag",
    wantDisease: ["heat stroke", "heat exhaustion"],
  },
  {
    q: "my husband has heat stroke, he is not sweating and is very confused",
    wantSpeciality: "General physician",
    wantSeverity: "severe",
    wantDisease: ["heat stroke"],
  },
  {
    q: "working outdoors in the 45 degree heatwave, dizzy and stopped sweating",
    wantSpeciality: "General physician",
    wantSeverity: "severe",
    wantDisease: ["heat stroke", "heat exhaustion"],
  },
  {
    // NEGATIVE: heat rash is dermatology (hardcore-fp probe)
    q: "my baby has a heat rash with little bumps",
    mustNotDisease: ["heat stroke", "heat exhaustion"],
  },
  {
    // NEGATIVE: high fever with a temperature reading is not heat stroke
    q: "my child has fever, temperature 40 degrees, body is hot",
    mustNotDisease: ["heat stroke", "heat exhaustion"],
  },
  {
    // NEGATIVE: thyroid heat intolerance (hardcore #8 keeps Endocrinologist)
    q: "bulging eyes, heat intolerance, tremor, resting heart rate 140 bpm",
    mustNotDisease: ["heat stroke", "heat exhaustion"],
  },

  // ── 5. BUTTON BATTERY / FOREIGN BODY (audit case 5 + variants) ──
  {
    q: "toddler swallowed a button battery, drooling and coughing",
    wantSpeciality: "Pediatricians",
    wantSeverity: "severe",
    wantSource: "red-flag",
    wantDisease: ["swallowed dangerous object"],
  },
  {
    q: "my 3 year old swallowed a coin and says his chest hurts",
    wantSpeciality: "Pediatricians",
    wantSeverity: "severe",
    wantDisease: ["swallowed dangerous object"],
  },
  {
    // Airway rule (above the battery rule) correctly owns "cannot breathe"
    q: "choking on food and cannot breathe",
    wantSpeciality: "Pulmonologist",
    wantSeverity: "severe",
  },
  {
    // NEGATIVE: fish bone stays ENT (user40 #17)
    q: "Swallowed a fish bone an hour ago, throat feels scratched",
    wantSpeciality: "ENT Specialist",
    mustNotDisease: ["swallowed dangerous object"],
  },
  {
    // NEGATIVE: dysphagia stays Gastroenterology (gemini #16)
    q: "difficulty swallowing, food stuck in throat",
    wantSpeciality: "Gastroenterologist",
    mustNotDisease: ["swallowed dangerous object"],
  },
  {
    // NEGATIVE: benign seed swallow
    q: "my toddler swallowed a watermelon seed, he is playing normally",
    mustNotDisease: ["swallowed dangerous object"],
  },

  // ── 6. RETINAL DETACHMENT (audit case 6 + variants) ──
  {
    q: "flashing lights, shower of black floaters, dark curtain over eye",
    wantSpeciality: "Ophthalmologist",
    wantSeverity: "severe",
    wantSource: "red-flag",
    wantDisease: ["retinal"],
  },
  {
    q: "sudden curtain coming down over my vision in one eye",
    wantSpeciality: "Ophthalmologist",
    wantSeverity: "severe",
    wantDisease: ["retinal"],
  },
  {
    q: "I have sudden new floaters and flashes of light in my left eye since morning",
    wantSpeciality: "Ophthalmologist",
    wantSeverity: "severe",
    wantDisease: ["retinal"],
  },
  {
    // NEGATIVE: chronic benign floaters must stay non-critical (an eye
    // doctor at MILD is fine — the point is no retinal-emergency label)
    q: "I always see a few floaters in my vision when looking at the sky, had them for years",
    mustNotDisease: ["retinal"],
    mustNotSeverity: "severe",
  },
  {
    // NEGATIVE: stroke wording stays stroke (gemini #1 keeps Neurologist)
    q: "sudden blurry vision in left eye and numbness in right arm",
    wantSpeciality: "Neurologist",
    mustNotDisease: ["retinal"],
  },

  // ── 7. HYPERTENSIVE CRISIS (audit case 7 + variants) ──
  {
    q: "BP machine says 220 over 130, severe pounding headache, seeing spots",
    wantSpeciality: "Cardiologist",
    wantSeverity: "severe",
    wantSource: "red-flag",
    wantDisease: ["hypertensive"],
  },
  {
    q: "my blood pressure is 190/125 and I have blurred vision",
    wantSpeciality: "Cardiologist",
    wantSeverity: "severe",
    wantDisease: ["hypertensive"],
  },
  {
    q: "bp 185 over 100 but I feel completely fine",
    wantSpeciality: "Cardiologist",
    wantSeverity: "moderate",
    wantDisease: ["blood-pressure"],
  },
  {
    // NEGATIVE: normal BP stays OUT
    q: "my bp is 120 over 80, is that normal",
    mustNotDisease: ["hypertensive", "blood-pressure"],
  },
  {
    // NEGATIVE: historical/controlled reading stays OUT of critical
    q: "my bp used to be high but with medicines it stays 130/85 now",
    mustNotDisease: ["hypertensive crisis"],
  },
  {
    // NEGATIVE: pregnant + BP stays obstetrics (round-3 rule keeps it)
    q: "34 weeks pregnant, my bp is 185/115 and I have a severe headache",
    wantSpeciality: "Gynecologist",
    mustNotDisease: ["hypertensive crisis"],
  },
  {
    // NEGATIVE: stroke wording beats the BP rule (focal neuro wins)
    q: "bp is 210 over 120 and my right arm is weak and speech is slurred",
    wantSpeciality: "Neurologist",
    mustNotDisease: ["hypertensive crisis"],
  },

  // ── 8. ANIMAL BITE / RABIES (audit case 8 + variants) ──
  {
    q: "bitten deeply on hand by stray dog, bleeding and puncture wounds",
    wantSpeciality: "General physician",
    wantSeverity: "severe",
    wantSource: "red-flag",
    wantDisease: ["animal bite"],
  },
  {
    q: "monkey bit my son on the leg while we were at the temple",
    wantSpeciality: "General physician",
    wantSeverity: "severe",
    wantDisease: ["animal bite"],
  },
  {
    q: "my cat scratched me yesterday, should I get a rabies shot",
    wantSpeciality: "General physician",
    wantDisease: ["animal bite"],
  },
  {
    // NEGATIVE: insect bites stay OUT of the rabies rule
    q: "mosquito bites all over my arms, very itchy bumps",
    mustNotDisease: ["animal bite"],
  },
  {
    // NEGATIVE: bite + airway allergic reaction routes anaphylaxis
    q: "bitten by a dog and now my lips and tongue are swelling and I am wheezing",
    wantSpeciality: "Pulmonologist",
    mustNotDisease: ["animal bite"],
  },
  {
    // NEGATIVE: dental trauma wording without an animal keeps the dental rule
    q: "I fractured my tooth playing cricket",
    wantSpeciality: "Dentist",
    mustNotDisease: ["animal bite"],
  },

  // ── CROSS-ORDERING: previous rounds' fixes stay intact ──
  {
    q: "I am hearing voices telling me to hurt myself",
    wantSpeciality: "Psychiatrist",
    wantSeverity: "severe",
    wantSource: "red-flag",
    wantDisease: ["mental-health crisis"],
  },
  {
    q: "34 weeks pregnant with sudden severe headache, blurry vision, and severe upper abdominal pain",
    wantSpeciality: "Gynecologist",
    wantSeverity: "severe",
    wantDisease: ["preeclampsia"],
  },
  {
    q: "my 2 month old baby has high fever and is lethargic and refusing milk",
    wantSpeciality: "Pediatricians",
    wantSeverity: "severe",
    wantDisease: ["sepsis", "meningitis"],
  },
  {
    q: "I fell and fractured my tooth, it is chipped and loose",
    wantSpeciality: "Dentist",
    wantDisease: ["dental injury"],
  },
]

let bad = 0
for (const p of PROBES) {
  const d = decideRoute(p.q)
  const disease = d.disease ?? "(none)"
  const errs: string[] = []

  if (p.wantSpeciality) {
    const wants = Array.isArray(p.wantSpeciality) ? p.wantSpeciality : [p.wantSpeciality]
    if (!wants.includes(d.speciality))
      errs.push(`want-speciality [${wants.join("|")}] (got "${d.speciality}")`)
  }
  if (p.wantSeverity && d.severity !== p.wantSeverity)
    errs.push(`want-severity ${p.wantSeverity} (got ${d.severity})`)
  if (p.wantSource && d.source !== p.wantSource)
    errs.push(`want-source ${p.wantSource} (got ${d.source})`)
  if (p.wantDisease && !p.wantDisease.some((w) => disease.toLowerCase().includes(w.toLowerCase())))
    errs.push(`want-disease [${p.wantDisease.join("|")}] (got "${disease}")`)
  if (p.mustNotSpeciality?.includes(d.speciality))
    errs.push(`must-not-speciality "${d.speciality}"`)
  if (p.mustNotDisease?.some((m) => disease.toLowerCase().includes(m.toLowerCase())))
    errs.push(`must-not-disease [${p.mustNotDisease.join("|")}] (got "${disease}")`)
  if (p.mustNotSeverity && d.severity === p.mustNotSeverity)
    errs.push(`must-not-severity ${p.mustNotSeverity} (got ${d.severity})`)

  if (errs.length) {
    bad++
    console.log(`FAIL "${p.q}" -> ${d.source}/${d.speciality}/${d.severity}/"${disease}" :: ${errs.join("; ")}`)
  } else {
    console.log(`ok   "${p.q}" -> ${d.source} · ${d.speciality} · ${d.severity} · "${disease}"`)
  }
}
console.log(bad === 0 ? `\nAll ${PROBES.length} round-6 probes pass` : `\n${bad} PROBE FAILURES`)
process.exit(bad === 0 ? 0 : 1)
