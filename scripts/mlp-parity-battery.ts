/**
 * mlp-parity-battery.ts — v4 (deep) vs v3 (LogReg) behavioral diff.
 *
 * Runs a fixed battery of inputs through decideRoute() and prints one JSON
 * line per case (the fields that shape user-visible behavior). Run it twice:
 *
 *   bun run scripts/mlp-parity-battery.ts > /tmp/parity-v4.json
 *   mv public/mlp-v4.json /tmp/mlp-v4.json
 *   bun run scripts/mlp-parity-battery.ts > /tmp/parity-v3.json
 *   mv /tmp/mlp-v4.json public/mlp-v4.json
 *   diff /tmp/parity-v3.json /tmp/parity-v4.json
 *
 * Gates (gold/gemini/hardcore/pipeline) already prove parity on their 110
 * clinical cases; this battery extends the evidence to everyday inputs and
 * random symptom salads, and quantifies where the deep head differs.
 */
import { decideRoute } from "../src/lib/symptom-pipeline"
import modelJson from "../public/nb-model.json"

function rng(seed: number) {
  let a = seed
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// 54 realistic everyday presentations (all 18 specialities represented)
const REALISTIC = [
  "frequent urination, excessive thirst and unexplained weight loss",
  "severe throbbing headache with nausea and light sensitivity",
  "itchy red rash on both arms with dry flaky skin",
  "lower abdominal pain with burning urination and cloudy urine",
  "knee pain and swelling after a fall, cannot bear weight",
  "sore throat, runny nose and mild fever",
  "chest tightness and wheezing at night",
  "heartburn and sour taste in mouth after meals",
  "dizziness when standing up and feeling faint",
  "persistent dry cough for three weeks",
  "bloated stomach and passing gas after eating",
  "sharp lower back pain radiating down the leg",
  "painful joints in fingers with morning stiffness",
  "ear pain with reduced hearing and discharge",
  "blurred vision and eye strain while reading",
  "heavy menstrual bleeding with severe cramps",
  "swollen legs and visible veins with aching",
  "unusual mole changing shape and color",
  "fever with chills and body ache for two days",
  "child with barking cough and fever",
  "burning pain in stomach when hungry, relieved by eating",
  "numbness and tingling in both hands at night",
  "excessive sweating and rapid heartbeat at rest",
  "weight gain, feeling cold and constipation",
  "painful lump in the groin appearing after lifting",
  "blood in stool and constipation",
  "waking up at night to urinate many times",
  "red itchy eye with discharge in the morning",
  "twisting ankle with immediate swelling",
  "nagging hip pain worse after walking",
  "difficulty sleeping and waking up tired",
  "loss of smell and taste with mild fever",
  "cramping pain in calf after long walk",
  "patches of hair loss on the scalp",
  "frequent cold sores on the lip",
  "clicking jaw with pain when chewing",
  "sensation of lump in throat when swallowing",
  "increased appetite but losing weight",
  "yellowness of eyes with dark urine",
  "tingling sensation in the feet",
  "nosebleed every morning",
  "tremor in hands when holding things",
  "shortness of breath when climbing stairs",
  "abdominal cramps with alternating diarrhea and constipation",
  "pain and stiffness in neck after sleeping wrong",
  "swollen glands in the neck with low fever",
  "burning feet sensation at night",
  "irregular periods with facial hair growth",
  "bedwetting in a seven year old",
  "snoring loudly with daytime sleepiness",
  "heel pain when taking first steps in morning",
  "forgetfulness and difficulty concentrating",
  "crying spells and loss of appetite",
]

function salads(n: number, seed: number): string[] {
  const vocab = (modelJson as { symptoms: string[] }).symptoms
  const rand = rng(seed)
  const out: string[] = []
  for (let i = 0; i < n; i++) {
    const k = 2 + Math.floor(rand() * 5)
    const picked = new Set<string>()
    while (picked.size < k) picked.add(vocab[Math.floor(rand() * vocab.length)])
    out.push([...picked].join(", "))
  }
  return out
}

const battery = [
  ...REALISTIC.map((t, i) => ({ tag: `real-${i + 1}`, text: t })),
  ...salads(60, 20260714).map((t, i) => ({ tag: `salad-${i + 1}`, text: t })),
]

for (const { tag, text } of battery) {
  const d = decideRoute(text)
  console.log(
    JSON.stringify({
      tag,
      text,
      source: d.source,
      speciality: d.speciality,
      severity: d.severity,
      disease: d.disease,
      confidence: d.confidence,
      version: d.nb.model_version,
    })
  )
}
