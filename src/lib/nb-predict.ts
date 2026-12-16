/**
 * nb-predict.ts — pure-TypeScript inference (no Python, no ONNX, no ML deps).
 * Loads the trained model from public/nb-model.json. Supported formats:
 *   • v2 — BernoulliNB disease head + BernoulliNB speciality head
 *   • v3 — heads may independently be "bernoulli_nb" or "logreg"
 *     (trained by scripts/kaggle-train-model.py on the 713-disease Kaggle
 *     dataset). Head types are detected from model_type / spec_model_type;
 *     logreg heads score intercept + Σ coef[i] over active symptoms, then
 *     softmax — exactly mirroring sklearn's multinomial LogisticRegression.
 *   • v4 — DEEP LEARNING overlay (public/mlp-v4.json, trained by
 *     scripts/train-mlp-v4.py): a dual-head MLP (377 → 256 → 96 → heads)
 *     distilled from the gate-validated v3 teacher + the real SympScan
 *     corpus, with per-head temperature calibration. When the file is
 *     present AND its 377-symptom vocabulary hash matches nb-model.json,
 *     the SPECIALITY routing head and the URGENCY (severity) head run on
 *     the MLP; otherwise everything falls back to v3 unchanged. The
 *     display-only disease head (top-3 conditions) stays on v3 LogReg.
 *
 *     ANTI-HALLUCINATION CONTRACT (v4):
 *       1. closed output space — the MLP can only emit one of the 18 seeded
 *          specialities and 3 urgency levels; it cannot generate text or
 *          invent conditions (disease labels remain the validated 713-set);
 *       2. deterministic pure-function inference — no sampling, no
 *          randomness, same input → same output (fixed-seed training);
 *       3. temperature-calibrated posteriors — the exported confidence is
 *          a calibrated probability (val ECE ≈ 0.005), not an inflated score;
 *       4. abstain gates — < 2 extracted symptoms → no model route;
 *          calibrated posterior < gates.spec_posterior → fall through to
 *          the safety rules / GP (gate-rate-matched to the v3 abstain
 *          rate); urgency posterior < gates.urgency_posterior → keyword
 *          severity fallback;
 *       5. red-flag / emergency rules ALWAYS run before the model
 *          (cascade order in symptom-pipeline.ts is unchanged).
 *
 * Pipeline: symptom extraction (exact + fuzzy + Hinglish aliases) →
 *           2-symptom gate → speciality head (real posterior) +
 *           disease head (top-3 labels) → cardiac override (before the gate)
 *           → result.
 */
import crypto from "crypto"
import fs from "fs"
import path from "path"

type ModelData = {
  symptoms: string[]           // 377 symptom names
  classes: string[]            // disease names (394 in v2, 713 in v3)
  feature_log_prob?: number[][] // [C][F] log P(feature=1|class) — bernoulli disease head
  class_log_prior?: number[]    // [C] log P(class)
  model_type?: "bernoulli_nb" | "logreg" // disease head format (default bernoulli_nb)
  coef?: number[][]             // [C][F] weights — logreg disease head
  intercept?: number[]          // [C] biases — logreg disease head
  // ── v2/v3 speciality head ──
  specialities?: string[]             // 18 seeded specialities
  spec_feature_log_prob?: number[][]  // [18][377] log P(feature=1|speciality)
  spec_class_log_prior?: number[]     // [18] log P(speciality)
  spec_model_type?: "bernoulli_nb" | "logreg" // speciality head format
  spec_coef?: number[][]              // [18][377] weights — logreg speciality head
  spec_intercept?: number[]           // [18] biases — logreg speciality head
  disease_speciality?: Record<string, string> // v3: curated disease → speciality map
}

let _model: ModelData | null = null
function M(): ModelData {
  if (!_model) {
    const p = path.join(process.cwd(), "public", "nb-model.json")
    _model = JSON.parse(fs.readFileSync(p, "utf-8")) as ModelData
  }
  return _model
}

// ── v4 deep-learning overlay (mlp-v4.json) ──────────────────────────────────
// Loaded lazily; ANY problem (missing file, bad format, vocabulary drift)
// silently disables the overlay and the app keeps running on v3 LogReg —
// deleting public/mlp-v4.json is the documented rollback procedure.
type MLPModel = {
  format: "mlp-v4"
  symptoms: string[]
  specialities: string[]
  urgencies: string[]
  hidden: number[]
  layers: {
    W1: number[][]; b1: number[]      // [377][h1], [h1]
    W2: number[][]; b2: number[]      // [h1][h2],  [h2]
    Wspec: number[][]; bspec: number[] // [h2][18], [18]
    Wurg: number[][]; burg: number[]   // [h2][3],  [3]
  }
  temperature: { spec: number; urgency: number }
  gates: { spec_posterior: number; urgency_posterior: number }
  vocab_sha256: string
  meta?: Record<string, unknown>
}

let _mlp: MLPModel | null | undefined // undefined = not attempted yet
function MLP(): MLPModel | null {
  if (_mlp === undefined) {
    _mlp = null
    try {
      const p = path.join(process.cwd(), "public", "mlp-v4.json")
      const raw = JSON.parse(fs.readFileSync(p, "utf-8")) as MLPModel
      // Vocabulary assertion: the deep head MUST operate on exactly the
      // same 377 symptoms as nb-model.json (feature indices are shared).
      const sha = crypto
        .createHash("sha256")
        .update(M().symptoms.join("\n"))
        .digest("hex")
        .slice(0, 16)
      if (
        raw.format === "mlp-v4" &&
        raw.vocab_sha256 === sha &&
        Array.isArray(raw.symptoms) &&
        raw.symptoms.length === M().symptoms.length
      ) {
        _mlp = raw
      } else {
        console.error(
          "[mlp-v4] overlay disabled: format/vocab mismatch — running on logreg-v3"
        )
      }
    } catch {
      // no overlay file → plain v3 (normal rollback path, not an error)
    }
  }
  return _mlp
}

/** One deterministic forward pass (binary features → calibrated probs). */
function mlpForward(
  features: number[]
): { specProbs: number[]; urgProbs: number[] } | null {
  const m = MLP()
  if (!m) return null
  const { W1, b1, W2, b2, Wspec, bspec, Wurg, burg } = m.layers
  // h1 = relu(b1 + Σ_{active i} W1[i]) — features are binary, so the first
  // layer is a row-sum over active symptoms (exact, no sparsity loss).
  const h1 = b1.slice()
  for (let i = 0; i < features.length; i++) {
    if (features[i] === 1) {
      const row = W1[i]
      for (let j = 0; j < h1.length; j++) h1[j] += row[j]
    }
  }
  for (let j = 0; j < h1.length; j++) if (h1[j] < 0) h1[j] = 0
  const h2 = b2.slice()
  for (let j = 0; j < h1.length; j++) {
    if (h1[j] > 0) {
      const row = W2[j]
      for (let k = 0; k < h2.length; k++) h2[k] += h1[j] * row[k]
    }
  }
  for (let k = 0; k < h2.length; k++) if (h2[k] < 0) h2[k] = 0
  const specLogits = bspec.slice()
  const urgLogits = burg.slice()
  for (let j = 0; j < h2.length; j++) {
    if (h2[j] > 0) {
      const rs = Wspec[j]
      for (let s = 0; s < specLogits.length; s++) specLogits[s] += h2[j] * rs[s]
      const ru = Wurg[j]
      for (let u = 0; u < urgLogits.length; u++) urgLogits[u] += h2[j] * ru[u]
    }
  }
  return {
    specProbs: softmaxT(specLogits, m.temperature.spec),
    urgProbs: softmaxT(urgLogits, m.temperature.urgency),
  }
}

function softmaxT(logits: number[], T: number): number[] {
  const scaled = logits.map(l => l / T)
  const mx = Math.max(...scaled)
  const exps = scaled.map(l => Math.exp(l - mx))
  const sum = exps.reduce((a, b) => a + b, 0)
  return exps.map(e => e / sum)
}

/** Active routing gate: model-specific when the v4 overlay is live. */
function specGate(): number {
  return MLP()?.gates.spec_posterior ?? SPEC_POSTERIOR_GATE
}

// ── Hinglish aliases → English symptom keywords ─────────────────────────────
const HINGLISH_MAP: Record<string, string[]> = {
  "bukhar": ["fever"], "bukhaar": ["fever"],
  "khansi": ["cough"], "khaansi": ["cough"],
  "sir dard": ["headache", "head pain"], "sirdard": ["headache", "head pain"],
  "pet dard": ["stomach pain", "abdominal pain"], "petdard": ["stomach pain"],
  "seene mein dard": ["chest pain", "sharp chest pain"], "seene dard": ["chest pain"],
  "ulti": ["vomiting", "nausea"], "ulti aana": ["vomiting"],
  "chakkar": ["dizziness", "fainting"], "chakkar aana": ["dizziness"],
  "saans phoolna": ["shortness of breath", "breathlessness"], "saans": ["shortness of breath"],
  "kamzori": ["weakness", "fatigue"], "kamjori": ["weakness"],
  "dast": ["diarrhea", "loose motion"], "dast lagna": ["diarrhea"],
  "haddi tuti": ["fracture", "broken bone"], "haddi": ["bone pain"],
  "jalna": ["burning sensation", "burn"], "jaln": ["burning sensation"],
  "khoon": ["bleeding", "blood"], "khoon aana": ["bleeding"],
  "thand lagna": ["chills", "cold sensation"],
  "khalii": ["skin rash", "itching"],
  "dil dhadkana": ["palpitations", "irregular heartbeat"],
  "pair dard": ["leg pain"], "haath dard": ["arm pain"],
  // v68 owner transcript: appetite loss + gas wordings ("bhook nahi lag
  // rahi", "pet me gas ban rahi hai") mapped onto the real 377-vocab
  // symptoms so the Hinglish expansion feeds the same aliases as English.
  "bhook nahi": ["decreased appetite"], "bhook nahi lag rahi": ["decreased appetite"], "bhook nahi lagti": ["decreased appetite"],
  "pet me gas": ["flatulence"], "gas ban rahi": ["flatulence"], "pet gas": ["flatulence"],
}

// ── Levenshtein for fuzzy symptom matching ──────────────────────────────────
function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length
  if (m === 0) return n; if (n === 0) return m
  const dp = new Array(n + 1)
  for (let j = 0; j <= n; j++) dp[j] = j
  for (let i = 1; i <= m; i++) { let prev = dp[0]; dp[0] = i
    for (let j = 1; j <= n; j++) { const t = dp[j]
      dp[j] = Math.min(dp[j]+1, dp[j-1]+1, prev+(a[i-1]===b[j-1]?0:1)); prev = t } }
  return dp[n]
}

// ── Symptom extraction (v4): normalize → split run-together words → correct typos
//    → whole-phrase match → alias match → negation. NO single-word fuzzy matching.
const COMMON_WORDS = new Set(("the and with for from that this have has had are was were been being very much more most less some any all one two three four five six seven eight nine ten day days week weeks month months year years since after before when while during about around over under into onto than then also just only even still again always never often sometimes right left side both back front head feet foot hand hands face sudden severe mild bad worse better chronic persistent prolonged heavy light high low extreme extremely frequent constant constantly little lot lots my me mine our your his her their its child children kid baby mother father wife husband friend neighbour neighbor brother sister son daughter man woman old young like feel feels feeling felt having get gets getting got going goes does did done doing cannot cant dont doesnt isnt wont help need want please doctor medicine morning night evening afternoon today yesterday tomorrow hours hour minutes minute eating drinking sleeping walking running standing sitting lying radiating spreading spicy food won't stop red bumps interest loss sleep slept asleep bedtime nap naps locks").split(/\s+/))
const EXTRA_WORDS = ["wheezing","numbness","sadness","choking","breathing","breathe","breath","toothache","earache","migraine","itchy","itching","bleeding","urinating","urination","vomiting","dizziness","diarrhea","headache","stomach","cramps","stiffness","fatigue","lymph","nodes","swollen","varicose","veins","blurry","blurred","vision","hearing","muffled","chest","pain","fever","cough","rash","nausea","palpitations","fainting","insomnia","depression","anxiety","constipation","stool","thirst","lump","breast","sprained","ankle","knee","joint","skin","eyes","ear","tooth","gums","menstrual","periods","period","crying","drooping","slurred","speech","weakness","paralysis","seizure","unconscious","fluttering","popping","scaly","flaky","sleepy","drowsy","sluggish","gritty","croaky","lightheaded","clammy"]
let _vocab: Set<string> | null = null
function vocabWords(): Set<string> {
  if (_vocab) return _vocab
  const v = new Set<string>(EXTRA_WORDS)
  for (const s of M().symptoms) for (const w of normalizeText(s).split(" ")) if (w.length >= 3) v.add(w)
  return (_vocab = v)
}
function normalizeText(t: string): string {
  return t.toLowerCase().replace(/[^a-z\s]/g, " ").replace(/(.)\1{2,}/g, "$1$1").replace(/\s+/g, " ").trim()
}
function splitRunTogether(tok: string, vocab: Set<string>): string[] {
  if (tok.length < 8 || vocab.has(tok) || COMMON_WORDS.has(tok)) return [tok]
  for (let i = 3; i <= tok.length - 3; i++) {
    const a = tok.slice(0, i), b = tok.slice(i)
    if ((vocab.has(a) || COMMON_WORDS.has(a)) && (vocab.has(b) || COMMON_WORDS.has(b))) return [a, b]
  }
  return [tok]
}
function correctToken(tok: string, vocab: Set<string>): string {
  if (tok.length < 5 || vocab.has(tok) || COMMON_WORDS.has(tok)) return tok
  const maxd = tok.length >= 9 ? 2 : 1
  let best: string | null = null, bd = 99, tie = false
  for (const w of vocab) {
    if (w.length < 4 || Math.abs(w.length - tok.length) > maxd) continue
    const d = levenshtein(tok, w)
    if (d <= maxd) { if (d < bd) { best = w; bd = d; tie = false } else if (d === bd && w !== best) tie = true }
  }
  return best && !tie ? best : tok
}
// Phrase aliases: colloquial wording → exact symptom names from the 377 list (extend freely)
const ALIASES: [RegExp, string[]][] = [
  [/\b(blurry|blurred|blur) vision\b|\bvision (is )?blurr?y\b/, ["diminished vision"]],
  [/\bitch\w*[^.]{0,25}\beyes?\b|\beyes?\b[^.]{0,25}\bitch\w*/, ["itchiness of eye"]],
  [/\b(red|bloodshot|irritated)\s+eyes?\b|\beyes?\s+(are\s+|look\s+|feel\s+|were\s+|is\s+)*(red|bloodshot|irritated)\b/, ["eye redness"]],
  [/\bbumps?\b(?!\s+into)/, ["skin rash"]],
  [/\bdizzy\b|\blightheaded\b|\blight headed\b|\bdizziness\b|\bvertigo\b/, ["dizziness"]],
  [/\brunny (nose|nostrils?)\b|\b(stuffy|blocked|blocked\u2011?up) nose\b/, ["nasal congestion"]],
  [/\bswelling in (my |the )?(legs?|calves)\b|\b(swollen|puffy) (legs?|calves)\b/, ["leg swelling"]],
  [/\bswelling in (my |the )?(feet|foot)\b|\b(swollen|puffy) (feet|foot)\b/, ["foot or toe swelling"]],
  [/\bear ?ache\b/, ["ear pain"]],
  [/\bmuffled hearing\b|\bhearing (loss|problem|problems)\b|\bcant hear\b|\bears?\b[^.]{0,30}\bmuffled\b|\bmuffled\b[^.]{0,30}\bears?\b/, ["diminished hearing"]],
  [/\bmigraine\b/, ["headache"]],
  [/\bstomach ?(ache|pain)\b|\btummy (ache|pain)\b/, ["sharp abdominal pain"]],
  [/\bradiat\w* (to|down|into|through) (the |my )?(left |right )?(arm|jaw)\b/, ["arm pain", "jaw pain"]],
  // General chest→arm pain (MI wording): "pain in my chest and left arm",
  // "heavy feeling in my left arm", "arm hurts". Needed so the cardiac
  // override sees the arm-pain adjacent symptom even without "radiating".
  [/\bpain\b[^.]{0,45}\b(my |the |left |right |both )?arms?\b|\barms?\b[^.]{0,30}\b(pain|ache|aches|hurts?|sore|numb\w*|tingl\w*|heav\w*)\b|\b(pain|ache|numb\w*|tingl\w*|heav\w*)\b[^.]{0,40}\b(in |on )?(my |the |left |right |both )?arms?\b/, ["arm pain"]],
  // "about to pass out" / "feel faint" — near-syncope wording must map to the
  // fainting token so it counts as cardiac-adjacent (benchmark MI gap).
  [/\bpass(ed|ing)? out\b|\bfeel(s|ing)? faint\b|\babout to faint\b|\bnear-?syncope\b|\bsyncope\b/, ["fainting"]],
  [/\bflutter\w*[^.]{0,40}\bchest\b|\bchest\b[^.]{0,40}\bflutter\w*|\bpalpitat\w*/, ["palpitations", "irregular heartbeat"]],
  [/\b(dry|gritty|sandy|irritated)\b[^.]{0,30}\beyes?\b|\beyes?\b[^.]{0,30}\b(dry|gritty|sandy|irritated)\b/, ["foreign body sensation in eye"]],
  [/\b(plugged|blocked|full|clogged|congested)\s+ears?\b|\bears?\s+(feel|feels|are|seem|seems|is)?\s*(plugged|blocked|full|clogged)\b|\bpressure in (my |the )?ears?\b/, ["plugged feeling in ear"]],
  [/\b(raspy|hoarse|croaky)\s+voice\b|\bvoice\b[^.]{0,25}\b(raspy|hoarse|croaky)\b/, ["hoarse voice"]],
  [/\b(bloated|bloating)\b|\bpassing (a lot of )?(gas|wind)\b/, ["stomach bloating", "flatulence"]],
  // Appetite loss → "decreased appetite" (owner transcript 2026-11-19: "i feel
  // very less hunger" extracted ZERO tokens → GP fallback). Covers the
  // standard clinical wording ("loss of appetite") and Indian-English
  // phrasings ("very less hunger", "low hunger"). The negation-words are
  // INSIDE the pattern so "dont feel hungry" is not double-negated by the
  // alias negation check.
  [/\b(loss|losing|no|poor|less|reduced|decreased|little|low)\s+(of\s+|my\s+)?(appetite|hunger)\b|\b(appetite|hunger)\s+(is|has|was)?\s*(gone|lost|less|lessened|way down)\b|\b(dont|cant|not|hardly|barely)\s+feel\s+(like\s+)?(hungry|eating)\b|\b(dont|cant|not|hardly|barely)\s+feeling\s+(hungry|like eating)\b|\b(no|little)\s+(desire|interest)\s+to\s+eat\b|\b(eating|eat)\s+(much\s+)?less\b/, ["decreased appetite"]],
  // Excessive gas → "flatulence" — the bloating alias above needs the literal
  // words "bloated"/"passing gas", so "gas formation", "too much gas" and the
  // classic Indian-English "gas problem" all extracted nothing. Deliberately
  // NO bare \bgas\b match ("smelled gas", "gas stove", "gas leak" must not
  // produce a GI symptom).
  [/\bgas\s+(formation|problem|problems|trouble|issues?)\b|\b(too much|excess\w*|a lot of|lots of|so much|constant|frequent|bad|terrible|horrible)\s+gas\b|\bfull of gas\b|\bgassy\b|\bflatulen\w*\b|\bburp\w*\s+(a lot|all day|constant\w*|nonstop|non-stop)\b/, ["flatulence"]],
  [/\bmuscle cramps?\b|\bcramps?\s+in\s+(my\s+)?(calf|calves|legs?|feet|foot|muscles)\b|\b(leg|night|calf)\s+cramps?\b/, ["cramps and spasms"]],
  [/\bcough\w*[^.]{0,30}\b(blood\w*|sputum|phlegm)\b|\b(blood\w*|sputum|phlegm)\b[^.]{0,30}\bcough\w*/, ["coughing up sputum"]],
  [/\bblood\b[^.]{0,15}\b(urine|pee)\b|\b(urine|pee)\b[^.]{0,15}\bblood\b|\bhematuria\b|\b(bloody|pink|red)\s+(urine|pee)\b/, ["blood in urine"]],
  [/\bcold sweats?\b|\bclammy skin\b|\bsweating (profusely|heavily|uncontrollably|nonstop)\b|\b(drenched|soaked|covered) (in|with) sweat\b/, ["sweating"]],
  [/\bdry mouth\b/, ["mouth dryness"]],
  [/\bdry lips?\b/, ["dry lips"]],
  [/\bitchy(?!\s+(\w+ )?eyes?)\b|\bitching(?!\s+(\w+ )?eyes?)\b|\bitch\b/, ["itching of skin"]],
  [/\brash\b/, ["skin rash"]],
  [/\b(pain|painful|burning|burns?|hurts?) (while|when|on|during) urinat\w*/, ["painful urination"]],
  [/\bfrequent urinat\w*|\burinat\w* (a lot|often|frequently)\b/, ["frequent urination"]],
  [/\b(extreme|excessive|constant) thirst\b|\bvery thirsty\b|\bthirsty all the time\b/, ["thirst"]],
  [/\bheavy (menstrual|period|periods)( bleeding| flow)?\b|\bheavy bleeding during (my )?period/, ["heavy menstrual flow"]],
  [/\bperiod (cramps|pain)\b|\bmenstrual (cramps|pain)\b|\bmenstrual\b.{0,30}\bcramps?\b|\bcramps?\b.{0,30}\bmenstrual\b/, ["painful menstruation"]],
  [/\bbloody stool\b|\bblood in (my )?(stool|poop)\b/, ["blood in stool"]],
  [/\b(sad|sadness|hopeless|low mood|loss of interest|feeling down)\b/, ["depression"]],
  [/\bcant sleep\b|\bsleepless\w*\b|\btrouble sleeping\b/, ["insomnia"]],
  [/\bhigh fever\b|\bfeverish\b/, ["fever"]],
  [/\b(wont|not) stop crying\b|\bcrying (a lot|nonstop|constantly)\b/, ["irritable infant"]],
  [/\b(persistent|constant) fatigue\b|\btired all the time\b|\bexhausted\b|\bsluggish\b|\bno energy\b|\brun ?down\b/, ["fatigue"]],
  [/\blump in (the |my )?breast\b|\bbreast lump\b/, ["lump or mass of breast"]],
  [/\btooth ?ache\b/, ["toothache"]],
  [/\b(short(ness)? of breath|breathless\w*|cant breathe)\b/, ["shortness of breath"]],
  [/\b(trouble|hard|difficult\w*) (to )?breath\w*/, ["difficulty breathing"]],
  [/\bsprain\w*\b/, ["ankle pain"]],
  [/\bswollen ankle\b|\bankle (is )?swollen\b/, ["ankle swelling"]],
  [/\bknee pain\b|\bpain in (my |the )?knees?\b/, ["knee pain"]],
  [/\bmorning stiffness\b|\bstiff (in the )?morning\b/, ["joint stiffness or tightness"]],
  [/\bstiff neck\b|\bneck stiffness\b/, ["neck stiffness or tightness", "neck pain"]],
  [/\bstiff back\b|\bback stiffness\b/, ["back stiffness or tightness", "back pain"]],
  [/\b(back|neck)\b[^.]{0,25}\bstiffness\b|\bstiffness\b[^.]{0,25}\b(back|neck)\b/, ["stiffness all over"]],
  [/\bjoint pain\b|\bpain in (my |the )?joints?\b/, ["joint pain"]],
  [/\bfeel(ing)? cold\b|\balways cold\b|\bcold all the time\b|\bcold intoleran\w*|\bunusual\w* cold\b|\bcold sensitiv\w*|\b(sensitive|sensitivity) to cold\b|\bcant (stand|tolerate) (the )?cold\b|\bget(ting)? cold easily\b/, ["feeling cold"]],
  [/\bsleepy\b|\bdrows(y|iness)\b|\bsleeping (a lot|too much)\b/, ["sleepiness"]],
  [/\bchest pain\b|\bchest (ache|hurts?)\b|\b(pain|ache) (in|around) (my |the )?chest\b/, ["chest tightness"]],
  [/\bmole\b[^.]{0,100}\b(bigger|larger|grow\w*|asymmetr\w*|chang\w*|colou?rs?)\b|\b(chang\w*|grow\w*|bigger|asymmetr\w*|multi\w* colou?rs?)\b[^.]{0,60}\bmole\b/, ["change in skin mole size or color"]],
  [/\b(drooping|droopy|sagging)\s+(left |right |both |my |the )?eyelids?\b|\beyelids?\b[^.]{0,25}\b(drooping|droopy|sagging|droop)\b|\bptosis\b/, ["abnormal movement of eyelid"]],
  [/\bmetallic taste\b|\b(bad|strange|odd|funny|weird) taste\b|\btaste (odd|funny|weird|metallic)\b/, ["disturbance of smell or taste"]],
  // ── Body-part + complaint-word phrases (benchmark fix): conversational
  // complaints ("heel hurts", "knee locks", "ache behind my ear") previously
  // extracted ZERO tokens, so the ML heads could never back the anatomical
  // rule's routing. These aliases map them to real vocab symptoms so cards
  // can show "ML model independently agrees" instead of empty pills. ──
  [/\b(aches?|pain|hurts?|throbb\w*|dull|sore)\b[^.]{0,25}\b(behind |in |around |on |near )?(my |the |right |left )?ears?\b|\bears?\b[^.]{0,25}\b(aches?|pain|hurts?|throbb\w*|dull)\b/, ["ear pain"]],
  [/\bknees?\b[^.]{0,35}\b(pain|ache|aches|hurts?|sore|tender)\b|\b(pain|ache|aches)\b[^.]{0,25}\b(in |on )?(my |the )?knees?\b/, ["knee pain"]],
  [/\bknees?\b[^.]{0,35}\b(locks?|locking|stiff\w*|clicks?|clicking|pops?|popping|grind\w*|crunch\w*)\b|\b(locks?|locking|stiff\w*|clicks?|clicking|pops?|popping|grind\w*|crunch\w*)\b[^.]{0,25}\b(in |on )?(my |the )?knees?\b/, ["knee pain", "knee stiffness or tightness"]],
  [/\b(toes?|big toe|feet|foot|heels?|soles?|arch(es)?|ankles?)\b[^.]{0,40}\b(pain|ache|aches|hurts?|sore|tender|throbb\w*|dull|sharp|burning)\b|\b(pain|ache|aches|burning|throbb\w*)\b[^.]{0,40}\b(in |on |near )?(my |the |right |left )?(toes?|big toe|feet|foot|heels?)\b/, ["foot or toe pain"]],
  [/\b(lower|low)\s?back\b[^.]{0,40}\b(pain|ache|aches|hurts?|sore|tender|burning|spasms?|cramps?|stiff\w*)\b|\b(pain|ache|burning|spasms?|cramps?|stiffness)\b[^.]{0,40}\b(my |the )?(lower|low)\s?back\b/, ["low back pain", "back pain"]],
  [/\b(upper|mid|middle)\s?back\b[^.]{0,40}\b(pain|ache|aches|hurts?|sore|tender|burning|stiff\w*)\b|\b(pain|ache|burning|stiffness)\b[^.]{0,40}\b(my |the )?(upper|mid|middle)\s?back\b/, ["back pain"]],
  [/\bback\b[^.]{0,40}\b(pain|ache|aches|hurts?|sore|tender|burning|spasms?|cramps?|stiff\w*)\b|\b(pain|ache|burning|spasms?|cramps?|stiffness)\b[^.]{0,40}\b(my |the )?back\b/, ["back pain"]],
  [/\bshoulders?\b[^.]{0,35}\b(pain|ache|aches|hurts?|sore|tender)\b|\b(pain|ache|aches)\b[^.]{0,25}\b(in |on )?(my |the )?shoulders?\b/, ["shoulder pain"]],
  [/\bshoulders?\b[^.]{0,35}\b(locks?|locking|stiff\w*|clicks?|clicking|pops?|popping|grind\w*|crunch\w*)\b|\b(locks?|locking|clicks?|clicking|pops?|popping|grind\w*|crunch\w*)\b[^.]{0,25}\b(in |on )?(my |the )?shoulders?\b/, ["shoulder stiffness or tightness"]],
  [/\bjaw\b[^.]{0,35}\b(pain|ache|aches|hurts?|sore|tender|clicks?|clicking|pops?|popping|grind\w*)\b|\b(pain|ache|clicking|popping)\b[^.]{0,25}\b(my |the )?jaw\b/, ["jaw pain"]],
  // throat: sore/painful/scratchy only — "throat feels tight" (anxiety)
  // deliberately NOT mapped so it keeps its GP fallback routing.
  [/\bthroat\b[^.]{0,35}\b(sore|pain|ache|aches|hurts?|scratchy|scratched|scratch|burning|raw)\b|\b(sore|scratchy|scratched|burning)\b[^.]{0,25}\b(my |the )?throat\b/, ["sore throat"]],
  [/\bgums?\b[^.]{0,35}\b(bleed\w*|blood)\b|\b(bleeding|blood)\b[^.]{0,25}\b(my |the )?gums?\b/, ["bleeding gums"]],
  [/\bgums?\b[^.]{0,35}\b(pain|ache|aches|hurts?|sore|swollen|inflamed|tender)\b/, ["gum pain"]],
  [/\b(palms?|hands?|fingers?|knuckles?|fingertips?)\b[^.]{0,40}\b(lumps?|bumps?|nodules?|knots?|masses?|cysts?)\b|\b(lumps?|bumps?|nodules?|knots?|cysts?)\b[^.]{0,40}\b(on |in |under |near )?(my |the )?(palms?|hands?|fingers?|knuckles?)\b/, ["hand or finger lump or mass"]],
  [/\b(peel\w*|flak\w*|scal(y|iness)|rough(ness)?|dry\w*)\b[^.]{0,30}\bskin\b|\bskin\b[^.]{0,30}\b(peel\w*|flak\w*|scal(y|iness)|rough(ness)?|dry\w*)\b/, ["skin dryness peeling scaliness or roughness"]],
  [/\b(?:(?:right|left)\s+)?upper\s+(?:right\s+|left\s+)?(belly|abdom\w*|stomach|side|quadrant)\b[^.]{0,60}\b(pain|ache|aches|tender\w*|discomfort|sore)\b|\b(pain|ache|tender\w*|discomfort|sore)\b[^.]{0,60}\b(?:right\s+|left\s+)?upper\s+(?:right\s+|left\s+)?(belly|abdom\w*|stomach|side|quadrant)\b/, ["upper abdominal pain"]],
  [/\b(?:(?:right|left)\s+)?lower\s+(?:right\s+|left\s+)?(belly|abdom\w*|stomach|side|quadrant)\b[^.]{0,60}\b(pain|ache|aches|tender\w*|discomfort|sore)\b|\b(pain|ache|tender\w*|discomfort|sore)\b[^.]{0,60}\b(?:right\s+|left\s+)?lower\s+(?:right\s+|left\s+)?(belly|abdom\w*|stomach|side|quadrant)\b/, ["lower abdominal pain"]],
  [/\bjoints?\b[^.]{0,30}\bstiff\w*\b|\bstiff\w*\b[^.]{0,30}\bjoints?\b/, ["joint stiffness or tightness"]],
  // ── External 30-case stress-test vocabulary gaps (Gemini browser-agent
  // report, 2026-11-13). Jaundice, menstrual, dysphagia, UTI, testicular,
  // sinusitis, anemia and calf-pain wording all extracted ZERO tokens, so
  // every one of those presentations fell to the GP fallback. Mapped here to
  // real 377-vocab symptoms so both the pills and the ML heads see them. ──
  [/\byellow\w*\s+(skin|eyes?|sclera|tint|tinge|discoloration)\b|\b(skin|eyes?|eyeballs?|sclera)\b[^.]{0,25}\byellow\w*\b|\bjaundice\w*\b/, ["jaundice"]],
  [/\b(dark|darkish|tea[- ]?colou?red|brown|cola[- ]?colou?red|amber)\s+(urine|pee)\b|\b(urine|pee)\b[^.]{0,15}\b(dark|darkish|tea[- ]?colou?red|brown|cola)\b/, ["unusual color or odor to urine"]],
  [/\b(pale|clay[- ]?colou?red|white|grey|gray|putty|chalky)\s+(stools?|poop|faeces|feces|motions?)\b|\b(stools?|poop|faeces|feces|motions?)\b[^.]{0,15}\b(pale|clay|white|grey|gray|putty|chalky)\b/, ["changes in stool appearance"]],
  [/\b(cloudy|turbid|murky|smelly|foul|strong[- ]smelling|pus\w*)\s+(urine|pee)\b|\b(urine|pee)\b[^.]{0,15}\b(cloudy|turbid|murky|smelly|foul|strong[- ]smelling|pus\w*)\b/, ["pus in urine"]],
  [/\b(testicular|testicle|testicles)\b[^.]{0,50}\b(pain|ache|aches|hurts?|swelling|swollen|tender|tenderness|heavy|lump)\b|\b(pain|ache|swelling|lump|heaviness)\b[^.]{0,40}\b(testicles?|testicular|scrotum|scrotal)\b/, ["pain in testicles"]],
  [/\b(difficulty|trouble|problems?|hard time|hard)\s+(in\s+|with\s+|to\s+)?swallow\w*\b|\bdysphagia\b|\bfood\b[^.]{0,35}\b(stuck|sticks|sticking|gets? caught|caught)\b[^.]{0,25}\b(throat|gullet|chest|food pipe|esophagus|windpipe)\b/, ["difficulty in swallowing"]],
  [/\birregular\w*\s+(menstrual\s+|menstruation\s+|period\s+)?(periods?|cycles?|bleeding|menstruation)\b|\b(periods?|cycles?|bleeding|menstruation)\b[^.]{0,30}\birregular\w*\b/, ["intermenstrual bleeding", "long menstrual periods"]],
  [/\bheavy bleeding\b[^.]{0,80}\b(periods?|menstrual|menstruation|cycles?)\b|\b(periods?|menstrual|menstruation|cycles?)\b[^.]{0,80}\bheavy bleeding\b|\bbleeding very heavily\b[^.]{0,60}\bperiod/, ["heavy menstrual flow"]],
  [/\bpelvic (cramps?|pain|ache|aches|discomfort|pressure)\b/, ["pelvic pain"]],
  [/\b(facial|face)\s+(pressure|pain|ache|fullness|heaviness|congestion)\b|\b(pressure|pain|ache|fullness|heaviness)\b[^.]{0,40}\b(behind (my |the )?(eyes?|nose|cheeks?)|around (my |the )?(eyes?|forehead)|in (my |the )?(face|forehead|cheeks?)|over (my |the )?(eyes?|forehead))\b/, ["facial pain", "painful sinuses"]],
  [/\bhair (thinning|loss|falling|falling out|fall out|shedding)\b|\bthinning hair\b|\blosing (my |a lot of )?hair\b/, ["too little hair"]],
  [/\b(brittle|weak|breaking|ridged|spoon[- ]?shaped|pale|peeling|dry)\s+nails?\b|\bnails?\b[^.]{0,20}\b(brittle|breaking|weak|pale|ridged|peeling|dry)\b/, ["irregular appearing nails"]],
  [/\bpale\s+(inner\s+)?(eyelids?|lids?|conjunctiva|palms?|nail beds?|face|tongue|skin)\b|\bpallor\b/, ["pallor"]],
  [/\b(pain|ache|cramps?|tightness|soreness|heaviness)\b[^.]{0,40}\b(calf|calves|calf muscle)\b|\b(calf|calves)\b[^.]{0,40}\b(pain|ache|cramps?|tight|hurts?|sore|heavy|heaviness)\b/, ["leg pain"]],
  [/\b(watery|watering|tearing|teary)\s+eyes?\b|\beyes?\b[^.]{0,30}\b(watery|watering|tearing|teary)\b|\bwatering from (my |the )?eyes?\b/, ["eye redness"]],
  [/\b(crusty|crusted|matted|sticky|gooey|gunky)\s+(eyes?|eyelashes?|eyelids?|lids?|discharge)\b|\b(eyes?|eyelashes?|eyelids?|lids?)\b[^.]{0,30}\b(crusty|crusted|matted|sticky|gooey|gunky|discharge)\b|\bdischarge from (my |the )?eyes?\b/, ["white discharge from eye"]],
  // ── Hardcore-30 vocabulary gaps (Gemini browser-agent report, 2026-11-14).
  // Halos, bulging eyes, facial droop, saddle anesthesia, incontinence,
  // greasy stools, aural fullness, heat intolerance, night sweats, jaw
  // claudication, purpura and eye-pain wording all extracted ZERO tokens, so
  // the symptom pills stayed empty even when the red-flag layer routed
  // correctly. Mapped to real 377-vocab symptoms. ──
  [/\bhalos?\b[^.]{0,40}\b(lights?|lamps?|glow|glare|around)\b|\bseeing halos?\b/, ["spots or clouds in vision"]],
  [/\b(severe|excruciating|intense|bad|constant|sharp|throbbing)\s+(eye|eye ?ball)s?\s+(pain|pressure|ache)\b|\beye (pain|aches?|hurts?)\b|\b(pain|ache|pressure)\s+(in|behind|around)\s+(my |the |one |right |left )?eyes?\b|\beyes?\b[^.]{0,30}\b(pain|aches?|hurts?|painful)\b/, ["pain in eye"]],
  [/\b(bulging|protruding|prominent|wide[- ]open|staring) (eyes?|eyeballs?)\b|\bexophthalmos\b|\bproptosis\b/, ["symptoms of eye"]],
  [/\b(face|facial)\s+(droop\w*|paraly\w*|weakness|drop\w*|sag\w*)\b|\b(droop\w*|paraly\w*|weakness|sag\w*|no movement)\s+(of|on|affecting)\s+(one side of\s+)?(my |the )?face\b|\b(one side of (my |the )?face)\b[^.]{0,50}\b(droop\w*|weak|paraly\w*|cannot|cant|no movement|sag\w*)\b|\b(cannot|cant) close (my |the |right |left )?eyes?\b|\b(mouth|corner of (my |the )?mouth)\s+(droop\w*|sag\w*|pulls? (down|to one side))\b/, ["symptoms of the face"]],
  [/\bsaddle\s+(anesthe\w*|numb\w*|sensation|paraesthe\w*)\b|\bnumb\w*\s+(in|around|over)\s+(my |the )?(groin|buttocks?|perine\w*|inner thighs?|saddle)\b|\b(groin|buttocks?|perine\w*|inner thighs?)\b[^.]{0,35}\bnumb\w*\b/, ["paresthesia"]],
  [/\b(bowel|stool|fecal|urinary|bladder)\s*(and|or)?\s*(bladder|urinary)?\s*incontinen\w*\b|\bincontinen\w*\s+(of|with)\s+(bowel|stool|bladder|urine)\b|\b(loss|losing|lost)\s+of\s+(bowel|bladder|both\s+bowel\s+and\s+bladder|stool|urine)\b|\bno\s+(bowel|bladder)\s+control\b|\b(bowel|bladder)\s+(accidents|leak\w*|leaking|control (problems?|issues?|loss))\b/, ["incontinence of stool", "involuntary urination"]],
  [/\b(greasy|fatty|float\w*|pale|bulky|oily)\s+(stools?|poop|faeces|feces|motions?)\b|\b(stools?|poop|faeces|feces|motions?)\b[^.]{0,20}\b(greasy|fatty|floating|oily|bulky|pale)\b|\bsteatorrhea\b/, ["changes in stool appearance"]],
  [/\b(fullness|pressure|blocked feeling|congested feeling)\s+in\s+(my |the |one )?ears?\b|\b(aural|ear)\s+fullness\b/, ["plugged feeling in ear"]],
  [/\bheat\s+intoleran\w*\b|\bintoleran\w*\s+to\s+heat\b|\bcant\s+(stand|tolerate)\s+(the\s+)?heat\b|\bhot\s+all\s+the\s+time\b|\balways\s+(feeling\s+)?hot\b|\btoo\s+hot\s+all\s+the\s+time\b/, ["feeling hot"]],
  [/\bnight\s+sweats?\b|\bsweating\s+at\s+night\b|\bsweats?\s+at\s+night\b|\bdrench\w*\s+sweats?\b/, ["sweating"]],
  [/\bjaw\s+claudication\b|\bjaw\b[^.]{0,40}\b(tires?|tired|fatigue\w*|wear\w*\s*out|claudication)\b|\b(chew\w*|eating)\b[^.]{0,45}\b(jaw\s+(tires?|aches?|pain|hurts?|gets?\s+tired))\b/, ["jaw pain"]],
  [/\b(purpura|petechiae|purple\s+spots?|purple\s+dots?|purple\s+(bumps?|rash|patches?)|red\s+or\s+purple\s+(spots?|bumps?)|bruise[- ]like\s+(bumps?|spots?))\b/, ["skin rash"]],
  [/\b(spots?|dots?|bumps?)\s+(that|which)\s+(are\s+)?(raised|palpable|can\s+be\s+felt)\b/, ["skin rash"]],
]
const NEG = new Set(["no", "not", "without", "denies", "never", "dont", "doesnt", "hasnt", "havent", "isnt"])

export function extractSymptoms(text: string): { matched: string[]; count: number } {
  const m = M(), vocab = vocabWords()
  const raw = text.toLowerCase().replace(/[’']/g, "")
  let expanded = raw
  // Word-boundary match — plain substring matching made "ulti" (Hinglish for
  // vomiting) fire inside English words like "multiple", injecting phantom
  // vomiting/nausea symptoms into unrelated descriptions (e.g. moles).
  for (const [hing, eng] of Object.entries(HINGLISH_MAP))
    if (new RegExp("\\b" + hing.replace(/ /g, "\\s+") + "\\b").test(raw)) expanded += " " + eng.join(" ")
  const tokens: string[] = []
  for (const t of normalizeText(expanded).split(" ").filter(Boolean))
    for (const p of splitRunTogether(t, vocab)) tokens.push(correctToken(p, vocab))
  const joined = " " + tokens.join(" ") + " "
  const symSet = new Set(m.symptoms)
  const matched: string[] = []
  const add = (s: string) => { if (symSet.has(s) && !matched.includes(s)) matched.push(s) }
  // exact whole-phrase matches with negation check (2 words back)
  for (const s of m.symptoms) {
    const phrase = " " + normalizeText(s) + " "
    const at = joined.indexOf(phrase)
    if (at >= 0) {
      const before = joined.slice(0, at).trim().split(" ").slice(-2)
      if (!before.some(w => NEG.has(w))) add(s)
    }
  }
  for (const [re, syms] of ALIASES) {
    const mm = re.exec(joined.trim())
    if (mm) {
      const before = joined.trim().slice(Math.max(0, mm.index - 14), mm.index).split(" ")
      if (!before.some(w => NEG.has(w))) syms.forEach(add)
    }
  }
  // "itchy (red) eyes": when an eye-itch matched but the text has no
  // skin-context word, the generic skin-itch alias must not double-fire.
  if (matched.includes("itchiness of eye") && matched.includes("itching of skin")) {
    const skinWord = /\b(skin|rash|bumps?|arms?|legs?|body|hands?|feet|foot)\b/.test(joined)
    if (!skinWord) matched.splice(matched.indexOf("itching of skin"), 1)
  }
  // "bump under my tongue": an oral/mucosal bump is NOT a skin rash. When the
  // generic bump alias produced the skin-rash token and the text is clearly
  // oral (tongue/mouth/gums/throat) with no skin-surface word, drop it so the
  // extracted pills stay clinically honest (benchmark fix, tongue-bump case).
  if (matched.includes("skin rash") && /\bbumps?\b/.test(joined) && !/\brash\b/.test(joined)) {
    const oralWord = /\b(tongue|mouth|gums?|palate|tonsil|throat|oral)\b/.test(joined)
    const skinWord = /\b(skin|arms?|legs?|face|cheeks?|forehead|neck|back|chest|shoulders?|hands?|palms?|soles?|scalp|wrists?|elbows?|ankles?|knees?|feet|foot|toes?|fingers?|nose|nostrils?)\b/.test(joined)
    if (oralWord && !skinWord) matched.splice(matched.indexOf("skin rash"), 1)
  }
  return { matched, count: matched.length }
}

// ── Cardiac override (runs BEFORE the 4-symptom gate) ───────────────────────
const CARDIAC_SYMPTOMS = ["sharp chest pain", "burning chest pain", "chest tightness", "chest pain"]
const CARDIAC_ADJACENT = ["palpitations", "shortness of breath", "fainting", "irregular heartbeat", "dizziness", "arm pain", "jaw pain", "sweating"]
export type CardiacOverride = {
  triggered: boolean
  reason: string
}

export function checkCardiacOverride(text: string, matched: string[]): CardiacOverride {
  // Typo tolerance for the safety-critical cardiac wording (external review
  // case B1: "chest pian and dizzy" fell through to a vague GP route). Only
  // the typo neighbourhood of "pain"/"chest" is rewritten, and every later
  // check — including negation — runs on the FIXED text, so "no chest pian"
  // still counts as negated. The fixed text is never displayed.
  const lower = text
    .toLowerCase()
    .replace(/\bpian\b/g, "pain")
    .replace(/\bpane\b/g, "pain")
    .replace(/\bches\b/g, "chest")
    .replace(/\bchset\b/g, "chest")
    .replace(/\bchrst\b/g, "chest")
  // v80 security/safety fix: negation must directly negate a chest-PAIN
  // phrase ("no chest pain", "denies chest pain"). The old check matched a
  // bare "no chest" ANYWHERE in the message — e.g. a genuine MI description
  // ("crushing chest pain, cold sweats … but no chest congestion") was
  // silently routed away from the emergency cardiac layer. Negated spans
  // are stripped from the text and the remaining evidence still evaluated,
  // so "no chest pain, but crushing tightness + sweating" STILL triggers
  // (fail-toward-emergency).
  const CHEST_PAIN_TEXT = /\b(crushing|squeeze|squeezing|pressure|tightness|tight|heavy|gripping)\b[^.]{0,60}\bchest\b|\bchest\b[^.]{0,60}\b(crushing|squeeze|squeezing|pressure|tightness|tight|heavy|gripping)\b/
  const NEGATED_CHEST_PAIN =
    /\b(?:no|not|without|never|denies|denied|denying|negative for|free of|absence of)\s+(?:any\s+|a\s+|my\s+|history\s+of\s+|prior\s+|previous\s+)?(?:crushing\s+|severe\s+|sudden\s+|bad\s+|heavy\s+)?chest\s+(?:pain|ache|discomfort|pressure|tightness|heaviness|hurts?)\b/g
  const cleaned = lower.replace(NEGATED_CHEST_PAIN, " ")
  if (NEGATED_CHEST_PAIN.test(lower) && !CHEST_PAIN_TEXT.test(cleaned)) {
    // everything chest-pain-shaped in the message was explicitly negated
    return { triggered: false, reason: "negated" }
  }
  // Don't trigger on "congestion in chest" (not cardiac)
  if (lower.includes("congestion in chest") && !cleaned.includes("chest pain")) {
    return { triggered: false, reason: "congestion not cardiac" }
  }
  // Check for chest pain symptom + cardiac-adjacent symptom. Textual
  // variants ("crushing pain in my chest", "chest feels tight") count too.
  const hasChestPain = CARDIAC_SYMPTOMS.some(s => matched.includes(s)) || cleaned.includes("chest pain") || CHEST_PAIN_TEXT.test(cleaned)
  // Text-level adjacent signs (belt-and-braces — catches classic MI wording
  // even when the tokenizer missed the token): "sweating heavily",
  // "drenched in sweat", "feeling like I might pass out", "feel faint".
  const ADJACENT_TEXT = /\bcold sweats?\b|\bclammy\b|\bsweating (heavily|profusely|uncontrollably)\b|\b(drenched|soaked|covered) (in|with) sweat\b|\bpass(ed|ing)? out\b|\bfeel(s|ing)? faint\b|\babout to faint\b/
  const hasAdjacent = CARDIAC_ADJACENT.some(s => matched.includes(s)) || ADJACENT_TEXT.test(lower)
  // Don't fire if only fever + cough (no cardiac signs)
  const hasOnlyFeverCough = (matched.includes("fever") || matched.includes("cough")) && !hasChestPain && !hasAdjacent
  if (hasOnlyFeverCough) return { triggered: false, reason: "fever+cough only" }

  if (hasChestPain && hasAdjacent) {
    return { triggered: true, reason: "chest pain + cardiac-adjacent symptom" }
  }
  return { triggered: false, reason: "not triggered" }
}

// ── Speciality mapping ──────────────────────────────────────────────────────
const SPECIALITY_RULES: [string, string[]][] = [
  ["Cardiologist", ["heart","cardiac","angina","coronary","myocardial","arrhythmia","hypertension","chest"]],
  ["Neurologist", ["brain","nerve","neurologic","seizure","epilepsy","migraine","stroke","paralysis","meningitis"]],
  ["Pulmonologist", ["lung","respiratory","asthma","pneumonia","bronchitis","pulmonary","tuberculosis","copd"]],
  ["Gastroenterologist", ["stomach","gastric","liver","hepatitis","bowel","colon","intestin","esophag","ulcer","pancreat","gallbladder","cirrhosis","appendic"]],
  ["Orthopedist", ["bone","joint","fracture","arthritis","spine","knee","hip","shoulder","ligament","osteoporosis","spondyl"]],
  ["Dermatologists", ["skin","rash","acne","eczema","dermatitis","psoriasis","hair","nail","melanoma","hives"]],
  ["Endocrinologist", ["diabetes","thyroid","hormone","adrenal","pituitary","metabolic","hypoglycemia"]],
  ["Urologist", ["kidney","urinary","bladder","prostate","renal","ureter","uti"]],
  ["ENT Specialist", ["ear","nose","sinus","tonsil","pharyng","laryng","hearing","tinnitus"]],
  ["Ophthalmologist", ["eye","vision","cataract","glaucoma","conjunctiv","retina","corneal","optic"]],
  ["Gynecologist", ["menstrual","uterus","ovarian","cervical","vaginal","pregnancy","pcos","endometri"]],
  ["Hematologist", ["blood","anemia","leukemia","lymphoma","platelet","clotting","hemophilia","thrombosis"]],
  ["Rheumatologist", ["lupus","rheumatoid","autoimmune","fibromyalgia","vasculitis"]],
  ["Infectious Disease Specialist", ["sepsis","malaria","dengue","typhoid","hiv","infection","abscess"]],
  ["Oncologist", ["cancer","tumor","tumour","oncolog","chemo","carcinoma","lymphoma","leukemia","leukaemia","melanoma","metastas","malignan"]],
  ["General physician", []],
]

// ── Disease-specific speciality overrides (fix mapping bugs) ────────────────
// "sick sinus syndrome" contains "sinus" → keyword rule sends to ENT, but
// it's a CARDIAC condition. These overrides catch such cases BEFORE keyword matching.
const DISEASE_SPECIALITY_OVERRIDES: Record<string, string> = {
  "sick sinus syndrome": "Cardiologist",
  "postpartum depression": "Neurologist",
  "postnatal depression": "Neurologist",
}

function getSpeciality(disease: string): string {
  const d = disease.toLowerCase()
  // 1. Disease-specific overrides (highest priority)
  for (const [key, spec] of Object.entries(DISEASE_SPECIALITY_OVERRIDES)) {
    if (d.includes(key)) return spec
  }
  // 2. Keyword matching
  for (const [spec, kws] of SPECIALITY_RULES) {
    if (kws.some(k => d.includes(k))) return spec
  }
  return "General physician"
}


// ── Severity mapping ────────────────────────────────────────────────────────
const CRITICAL = ["heart","cardiac","angina","stroke","seizure","sepsis","hemorrhage","rupture","anaphylaxis","overdose","poisoning","meningitis","encephalitis","embolism","thrombosis"]
const MODERATE = ["fracture","infection","pneumonia","bronchitis","asthma","diabetes","hypertension","ulcer","gallstone","kidney","liver","thyroid","anemia","migraine","arthritis"]

function getSeverity(disease: string): "critical" | "moderate" | "mild" {
  const d = disease.toLowerCase()
  if (CRITICAL.some(k => d.includes(k))) return "critical"
  if (MODERATE.some(k => d.includes(k))) return "moderate"
  return "mild"
}

// ── Main prediction function ──────────────────────────────────────────────
export type NBPrediction = {
  predicted_disease: string
  model_confidence: number          // real speciality posterior (0-100) in v2
  top_3: { disease: string; probability: number }[]
  severity: "critical" | "moderate" | "mild"
  speciality: string
  matched_symptoms: string[]
  symptom_count: number
  cardiac_override: CardiacOverride
  rule_triggered: boolean           // true if cardiac override fired
  model_version: "mlp-v4" | "logreg-v3" // which statistical head produced this
}

/**
 * Speciality-head inference over the 18 seeded classes.
 * Supports both v2 (BernoulliNB) and v3 (multinomial LogReg) head formats.
 * Returns null when the model file has no speciality head (v1 legacy file).
 */
function predictSpeciality(m: ModelData, features: number[]): { speciality: string; posterior: number } | null {
  if (!m.specialities) return null
  const S = m.specialities.length
  const scores = new Array<number>(S)
  if (m.spec_model_type === "logreg" && m.spec_coef && m.spec_intercept) {
    // v3 logreg head: score = intercept + Σ coef[i] over active symptoms
    for (let s = 0; s < S; s++) {
      let score = m.spec_intercept[s]
      const w = m.spec_coef[s]
      for (let i = 0; i < features.length; i++) if (features[i] === 1) score += w[i]
      scores[s] = score
    }
  } else if (m.spec_feature_log_prob && m.spec_class_log_prior) {
    // v2 BernoulliNB head
    for (let s = 0; s < S; s++) {
      let score = m.spec_class_log_prior[s]
      const flp = m.spec_feature_log_prob[s]
      for (let i = 0; i < features.length; i++) {
        score += features[i] === 1 ? flp[i] : Math.log1p(-Math.exp(flp[i]))
      }
      scores[s] = score
    }
  } else {
    return null
  }
  const maxScore = Math.max(...scores)
  const exps = scores.map(s => Math.exp(s - maxScore))
  const sum = exps.reduce((a, b) => a + b, 0)
  let top = 0
  for (let s = 1; s < S; s++) if (exps[s] > exps[top]) top = s
  return { speciality: m.specialities[top], posterior: exps[top] / sum }
}

// Minimum speciality posterior required to route (below this the case is
// handed to the safety rules / GP fallback — mirrors the v1 0.30 gate).
const SPEC_POSTERIOR_GATE = 0.35

// Broad speciality-level condition categories. When a sparse input (only 2
// extracted symptoms) has weak disease-head evidence (top label < 10%), the
// model overstates its case by naming a specific disease — "colonic polyp"
// off "bloated + gassy", "alopecia" off "itchy + rash". Showing the broad
// category keeps the card honest without weakening the routing itself.
const BROAD_CONDITION: Record<string, string> = {
  Cardiologist: "possible heart-related condition",
  Neurologist: "possible neurological condition",
  Pulmonologist: "possible respiratory condition",
  Gastroenterologist: "possible digestive condition",
  Orthopedist: "possible bone/joint condition",
  Rheumatologist: "possible joint/autoimmune condition",
  Dermatologists: "possible skin condition",
  Endocrinologist: "possible hormonal/metabolic condition",
  Urologist: "possible urinary tract condition",
  "ENT Specialist": "possible ear/nose/throat condition",
  Ophthalmologist: "possible eye condition",
  Gynecologist: "possible gynecological condition",
  "General physician": "needs a general examination",
  Pediatricians: "needs a pediatric check-up",
  Oncologist: "needs an oncology evaluation",
  "General Surgeon": "needs a surgical evaluation",
  "Vascular Surgeon": "possible vein/artery condition",
  "Infectious Disease Specialist": "possible infection",
}
// Disease-head posterior (0-100) below which a sparse input's named disease
// label is replaced by the broad category above.
const SPARSE_DISEASE_FLOOR = 10

/**
 * Speciality-head posterior for ONE named speciality (0-1), used to show
 * "model agreement" on rule-routed cases (cardiac override, red flags,
 * injuries). Runs on whatever symptoms were extracted — even a single one —
 * because it never decides routing, it only reports how strongly the model
 * backs a routing that a deterministic rule already made.
 */
export function specPosteriorFor(symptomsText: string, speciality: string): number {
  const m = M()
  if (!m.specialities) return 0
  const idx = m.specialities.indexOf(speciality)
  if (idx < 0) return 0
  const { matched } = extractSymptoms(symptomsText)
  if (matched.length === 0) return 0
  const feats = new Array(m.symptoms.length).fill(0)
  for (let i = 0; i < m.symptoms.length; i++)
    if (matched.includes(m.symptoms[i])) feats[i] = 1
  // v4 deep head (calibrated posterior) when the overlay is live
  const mlp = mlpForward(feats)
  if (mlp) return mlp.specProbs[idx] ?? 0
  const scores = new Array<number>(m.specialities.length)
  if (m.spec_model_type === "logreg" && m.spec_coef && m.spec_intercept) {
    for (let s = 0; s < scores.length; s++) {
      let x = m.spec_intercept[s]
      const w = m.spec_coef[s]
      for (let i = 0; i < feats.length; i++) if (feats[i] === 1) x += w[i]
      scores[s] = x
    }
  } else if (m.spec_feature_log_prob && m.spec_class_log_prior) {
    for (let s = 0; s < scores.length; s++) {
      let x = m.spec_class_log_prior[s]
      const flp = m.spec_feature_log_prob[s]
      for (let i = 0; i < feats.length; i++)
        x += feats[i] === 1 ? flp[i] : Math.log1p(-Math.exp(flp[i]))
      scores[s] = x
    }
  } else return 0
  const mx = Math.max(...scores)
  const exps = scores.map(s => Math.exp(s - mx))
  const sum = exps.reduce((a, b) => a + b, 0)
  return exps[idx] / sum
}

/** Which statistical head is active in this deployment (API transparency). */
export function activeModelVersion(): "mlp-v4" | "logreg-v3" {
  return MLP() ? "mlp-v4" : "logreg-v3"
}

/**
 * v4 urgency head with keyword fallback (anti-hallucination abstain): the
 * deep severity opinion only applies when its calibrated posterior clears
 * the urgency gate — AND it may only RAISE urgency above the validated
 * keyword baseline, never downplay it (one-sided safety gate: deep learning
 * can add caution here, not remove it).
 */
function modelSeverity(
  mlp: { urgProbs: number[] } | null,
  disease: string
): "critical" | "moderate" | "mild" {
  const base = getSeverity(disease) // validated keyword baseline
  if (mlp) {
    const m = MLP()!
    let top = 0
    for (let u = 1; u < mlp.urgProbs.length; u++)
      if (mlp.urgProbs[u] > mlp.urgProbs[top]) top = u
    if (mlp.urgProbs[top] >= m.gates.urgency_posterior) {
      const label = m.urgencies[top]
      const rank = { mild: 0, moderate: 1, critical: 2 } as const
      if (
        (label === "critical" || label === "moderate" || label === "mild") &&
        rank[label] > rank[base]
      ) {
        return label // raise only — never downplay the keyword baseline
      }
    }
  }
  return base
}

export function nbPredict(symptomsText: string): NBPrediction {
  const m = M()
  const { matched, count } = extractSymptoms(symptomsText)
  const mv = activeModelVersion()

  // Cardiac override — runs BEFORE the 2-symptom gate
  const cardiac = checkCardiacOverride(symptomsText, matched)
  if (cardiac.triggered) {
    return {
      predicted_disease: "possible heart-related problem",
      model_confidence: 0, // rule-based, no fake %
      top_3: [],
      severity: "critical",
      speciality: "Cardiologist",
      matched_symptoms: matched,
      symptom_count: count,
      cardiac_override: cardiac,
      rule_triggered: true,
      model_version: mv,
    }
  }

  // 2-symptom gate (lowered from 4 — some valid inputs have only 2-3 strong matches)
  if (count < 2) {
    return {
      predicted_disease: "",
      model_confidence: 0,
      top_3: [],
      severity: "mild",
      speciality: "General physician",
      matched_symptoms: matched,
      symptom_count: count,
      cardiac_override: cardiac,
      rule_triggered: false,
      model_version: mv,
    }
  }

  // Build binary feature vector
  const features = new Array(m.symptoms.length).fill(0)
  for (let i = 0; i < m.symptoms.length; i++) {
    if (matched.includes(m.symptoms[i])) features[i] = 1
  }

  // ── speciality head: v4 deep (calibrated) when the overlay is live,
  //    otherwise the v2/v3 linear head over the 18 seeded classes ──
  const mlp = mlpForward(features)
  let spec: { speciality: string; posterior: number } | null
  if (mlp) {
    let top = 0
    for (let s = 1; s < mlp.specProbs.length; s++)
      if (mlp.specProbs[s] > mlp.specProbs[top]) top = s
    spec = { speciality: m.specialities![top], posterior: mlp.specProbs[top] }
  } else {
    spec = predictSpeciality(m, features)
  }

  // Disease head (v2 BernoulliNB or v3 LogReg): top-3 disease labels for display
  const scores: number[] = []
  if (m.model_type === "logreg" && m.coef && m.intercept) {
    for (let c = 0; c < m.classes.length; c++) {
      let score = m.intercept[c]
      const w = m.coef[c]
      for (let i = 0; i < features.length; i++) if (features[i] === 1) score += w[i]
      scores.push(score)
    }
  } else {
    for (let c = 0; c < m.classes.length; c++) {
      let score = m.class_log_prior![c]
      const flp = m.feature_log_prob![c]
      for (let i = 0; i < features.length; i++) {
        score += features[i] === 1 ? flp[i] : Math.log1p(-Math.exp(flp[i]))   // true BernoulliNB
      }
      scores.push(score)
    }
  }
  const maxScore = Math.max(...scores)
  const expScores = scores.map(s => Math.exp(s - maxScore))
  const sumExp = expScores.reduce((a, b) => a + b, 0)
  const probs = expScores.map(e => e / sumExp)
  const indexed = probs.map((p, i) => ({ disease: m.classes[i], probability: p }))
  indexed.sort((a, b) => b.probability - a.probability)
  // v3 coherence: the displayed conditions should belong to the routed
  // speciality (e.g. polyuria+thirst must show diabetes, not a skin disease
  // that happens to edge it on raw posterior). Uses the exported curated
  // disease→speciality map; v2 models without the map keep the raw ranking.
  let rankedDiseases = indexed
  const dsMap = m.disease_speciality
  if (spec && dsMap) {
    const inSpec = indexed.filter(t => dsMap[t.disease] === spec.speciality)
    if (inSpec.length > 0) rankedDiseases = [...inSpec, ...indexed.filter(t => dsMap[t.disease] !== spec.speciality)]
  }
  const top3 = rankedDiseases.slice(0, 3).map(t => ({
    disease: t.disease,
    probability: Math.round(t.probability * 1000) / 10,
  }))
  const top = top3[0]

  // v2/v3/v4 path: speciality head is authoritative
  if (spec && spec.posterior >= specGate()) {
    // Data-artifact guard: the Kaggle dataset ties many generic symptom pairs
    // (e.g. headache + mouth dryness, common in pregnancy rows) to
    // Gynecologist. Routing a user who mentioned zero gynaecological wording
    // there is an artifact — hand the case to the safety rules / GP instead.
    const GYN_EVIDENCE = /vagin|breast|menstru|period|pregnan|ovar|uter|cervix|pelvic|menopaus|nursing|breastfeed|lactat|discharge|contracep|fertility|pcos/i
    if (spec.speciality === "Gynecologist" && !GYN_EVIDENCE.test(symptomsText)) {
      return { predicted_disease: "", model_confidence: 0, top_3: top3, severity: "mild", speciality: "General physician",
        matched_symptoms: matched, symptom_count: count, cardiac_override: cardiac, rule_triggered: false, model_version: mv }
    }
    return {
      // Sparse-evidence guard (benchmark fix): with fewer than 3 extracted
      // symptoms the speciality head can still be confident, but a NAMED
      // disease label overstates the input. Discount the displayed
      // confidence by 15%, and swap in the broad speciality-level category
      // when the disease head itself gives the top label < 10%. Routing,
      // severity and the agreement gate all stay on the raw posterior.
      predicted_disease: matched.length < 3 && top.probability < SPARSE_DISEASE_FLOOR
        ? (BROAD_CONDITION[spec.speciality] ?? "possible condition needing specialist evaluation")
        : top.disease,
      model_confidence: matched.length < 3
        ? Math.round(spec.posterior * 1000 * 0.85) / 10 // sparse-input discount
        : Math.round(spec.posterior * 1000) / 10, // REAL calibrated posterior
      top_3: top3,
      // v4: symptom-pattern urgency head (with keyword abstain fallback)
      severity: modelSeverity(mlp, top.disease),
      speciality: spec.speciality, // always one of the 18 seeded specialities
      matched_symptoms: matched,
      symptom_count: count,
      cardiac_override: cardiac,
      rule_triggered: false,
      model_version: mv,
    }
  }
  if (spec) {
    // head present but posterior below the gate → let the safety rules / GP take it
    return { predicted_disease: "", model_confidence: 0, top_3: top3, severity: "mild", speciality: "General physician",
      matched_symptoms: matched, symptom_count: count, cardiac_override: cardiac, rule_triggered: false, model_version: mv }
  }

  // ── Legacy path (v1 model file without a speciality head) ──
  // Aggregate probability per speciality over ALL diseases
  const specProb: Record<string, number> = {}
  m.classes.forEach((c: string, i: number) => { const sp = getSpeciality(c); specProb[sp] = (specProb[sp] || 0) + probs[i] })
  const ranked = Object.entries(specProb).sort((a, b) => b[1] - a[1])
  const bestSpecific = ranked.find(([sp]) => sp !== "General physician")
  const [bestSpec, bestSpecP] = bestSpecific && bestSpecific[1] >= 0.30 ? bestSpecific : ["General physician", 1]
  if (bestSpecP < 0.30) {   // no clear speciality -> do not guess
    return { predicted_disease: "", model_confidence: 0, top_3: top3, severity: "mild", speciality: "General physician",
      matched_symptoms: matched, symptom_count: count, cardiac_override: cardiac, rule_triggered: false, model_version: mv }
  }
  return {
    predicted_disease: top.disease,
    model_confidence: top.probability, // legacy: disease posterior
    top_3: top3,
    severity: getSeverity(top.disease),
    speciality: bestSpec,
    matched_symptoms: matched,
    symptom_count: count,
    cardiac_override: cardiac,
    rule_triggered: false,
    model_version: mv,
  }
}
