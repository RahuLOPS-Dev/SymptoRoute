/**
 * Medical misspelling normalisation (typo tolerance).
 *
 * Live-audit finding: a single-word typo like "i have asthama" fell all the
 * way to the conversational fallback ("tell me more"), because EVERY matcher
 * in the pipeline — the medical-keyword gate, red-flag/emergency regexes,
 * disease-topic rules, the speciality keyword posterior and the 377-word
 * extraction vocabulary — only ever sees correctly-spelled terms.
 *
 * `normalizeMedicalSpellings` maps high-frequency misspellings onto the exact
 * spellings the pipeline already knows, BEFORE any analysis runs, so one fix
 * repairs the whole chain. Scope discipline:
 *   - ONLY unambiguous misspellings are mapped — never valid alternate
 *     spellings (the pipeline's keyword lists use US spellings like
 *     "diarrhea", so mapping UK variants could break existing matches).
 *   - Every canonical target below is verified to be load-bearing in
 *     src/lib/{symptom-rules,red-flags,nb-predict}.ts or the model vocab.
 *   - The user's original text is never altered for DISPLAY or for the
 *     feedback/corrections store — reviewers must see what was actually
 *     typed. Normalisation happens on the analysis copy only.
 */

const MISSPELLINGS: Record<string, string> = {
  // respiratory
  asthama: "asthma", ashtma: "asthma", astma: "asthma", asthuma: "asthma",
  pnumonia: "pneumonia", pnemonia: "pneumonia", pnuemonia: "pneumonia", phenomia: "pneumonia",
  broncitis: "bronchitis", bronchitus: "bronchitis", brondhitis: "bronchitis",
  whezing: "wheezing", wheesing: "wheezing",
  breathlesness: "breathlessness",
  tonsilitis: "tonsillitis", tonsilitus: "tonsillitis",
  sinisitis: "sinusitis", sinusitus: "sinusitis",
  // metabolic / endocrine
  diabetis: "diabetes", diabeties: "diabetes", diabities: "diabetes", diabetese: "diabetes", diabetus: "diabetes",
  thyriod: "thyroid", thryoid: "thyroid", throid: "thyroid",
  // GI
  diahorea: "diarrhea", diahorrea: "diarrhea", diarhea: "diarrhea", diarrohea: "diarrhea",
  diarea: "diarrhea", diarehha: "diarrhea", diahria: "diarrhea", diarhoea: "diarrhea",
  gastrtis: "gastritis", gastritus: "gastritis", gastrites: "gastritis",
  apendicitis: "appendicitis", appendicitus: "appendicitis", appendicites: "appendicitis",
  pancreatitus: "pancreatitis", pancratitis: "pancreatitis",
  constipaton: "constipation", constepation: "constipation", contipation: "constipation",
  ulser: "ulcer", ulsur: "ulcer",
  jandice: "jaundice", jaundis: "jaundice", jondice: "jaundice",
  // infectious
  tuburculosis: "tuberculosis", tuberclosis: "tuberculosis", tubercolosis: "tuberculosis", tubeculosis: "tuberculosis",
  typhiod: "typhoid", typoid: "typhoid", tiphoid: "typhoid",
  dengu: "dengue", maleria: "malaria", malria: "malaria",
  // neuro / psych
  migrain: "migraine", migrane: "migraine", migarine: "migraine",
  veritgo: "vertigo", vertgio: "vertigo",
  seazure: "seizure", sezure: "seizure", seisure: "seizure",
  insomia: "insomnia", insomania: "insomnia",
  anxity: "anxiety", anixety: "anxiety",
  deppression: "depression", depresion: "depression", deprssion: "depression",
  diziness: "dizziness", dizzyness: "dizziness",
  // musculoskeletal / renal / derm / other
  arthiritis: "arthritis", arthritus: "arthritis", arthrities: "arthritis",
  frature: "fracture", fractur: "fracture",
  kidny: "kidney", kideny: "kidney",
  eczma: "eczema", exzema: "eczema",
  psoraisis: "psoriasis", psoriosis: "psoriasis", soriasis: "psoriasis",
  canser: "cancer", cancr: "cancer",
  aneama: "anemia", anmeia: "anemia",
}

// Pre-built word-boundary regexes — \b keeps "ulser" from touching "ulsern"
// style words and vice versa; gi handles sentence-start capitals.
const RULES: [RegExp, string][] = Object.entries(MISSPELLINGS).map(
  ([bad, good]) => [new RegExp(`\\b${bad}\\b`, "gi"), good] as const
) as [RegExp, string][]

export function normalizeMedicalSpellings(text: string): string {
  let out = text
  for (const [re, good] of RULES) out = out.replace(re, good)
  return out
}
