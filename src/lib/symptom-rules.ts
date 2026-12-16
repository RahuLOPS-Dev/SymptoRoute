/**
 * symptom-rules.ts — pre-LLM rule router + conversational fallback.
 *
 * When the user types something vague ("doctor i need medicine"), instead of
 * flatly saying "not a medical symptom", the fallback asks a CONVERSATIONAL
 * guiding question that redirects the user to describe their actual symptoms.
 * This makes the checker feel like a chatbot that listens and helps.
 */

// ── Levenshtein (typo tolerance for injury words like "broeken"→"broken") ──
function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length
  if (m === 0) return n; if (n === 0) return m
  const dp = new Array(n + 1)
  for (let j = 0; j <= n; j++) dp[j] = j
  for (let i = 1; i <= m; i++) { let prev = dp[0]; dp[0] = i
    for (let j = 1; j <= n; j++) { const tmp = dp[j]
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = tmp } }
  return dp[n]
}
// Real English words that must never fuzzy-match an injury word (e.g.
// "would"→"wound", "eating"→"sting", "been"→"burn" are all edit-distance
// 1-2 but completely different words). Typos are rarely real words.
const FUZZY_REAL_WORDS = new Set([
  "would","could","should","eating","around","blood","been","head","week",
  "born","turn","still","staff","water","matter","better","little","other",
  "every","about","after","under","never","small","first","right",
  // Time-of-day words must never fuzzy-match injury words — "morning" is
  // edit-distance 2 from "burning" (mo→bu), which turned "crusty eyelashes
  // in morning" into a phantom "skin issue (burning)" route. (External
  // 30-case stress test, case 21.)
  "morning","evening","tonight","yesterday","tomorrow","watery",
])
function fuzzyWordHit(text: string, target: string, maxDist = 2): boolean {
  // Only fuzzy-correct injury words of 5+ chars — short words like "bite",
  // "gash", "burn" have too many real-word neighbours at distance ≤ 2.
  if (target.length < 5) return false
  const t = target.toLowerCase()
  // Distance 1 for 5-6 char words (precision), 2 for 7+ (recall on the
  // long clinical words like "dislocated", "swelling").
  const md = target.length >= 7 ? maxDist : 1
  return text.toLowerCase().split(/[^a-z]+/).some(w => w.length >= 4 && !FUZZY_REAL_WORDS.has(w) && Math.abs(w.length - t.length) <= md && levenshtein(w, t) <= md)
}
function escapeRegex(s: string): string { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") }
function wordBoundaryTest(text: string, term: string): boolean {
  return new RegExp("\\b" + escapeRegex(term) + "\\b", "i").test(text)
}

// ── Emergency bypass (substring match — catches "chokinghard", "cantbreathe") ──
type EmergencyRule = { keywords: string[]; disease: string; speciality: string; note: string }
const EMERGENCIES: EmergencyRule[] = [
  { keywords: ["cardiac arrest","heart attack","myocardial infarction","cardiacarrest","heartattack"], disease: "heart attack", speciality: "Cardiologist", note: "Possible cardiac emergency — seek immediate emergency care (call 108/911)." },
  { keywords: ["stroke","cerebrovascular","transient ischemic"], disease: "stroke", speciality: "Neurologist", note: "Possible stroke — seek immediate emergency care." },
  { keywords: ["seizure","convulsion","epilep"], disease: "seizure", speciality: "Neurologist", note: "Possible seizure event — urgent neurological evaluation." },
  { keywords: ["anaphylax","severe allergic"], disease: "anaphylaxis", speciality: "General physician", note: "Possible anaphylaxis — this is a life-threatening emergency." },
  // (Round-6: bare "poisoning"/"poisoned" substrings removed — they were
  // catching "food poisoning" (a common benign complaint) as a poison-
  // centre emergency. The red-flag rule in red-flags.ts handles true
  // overdose/poison wording with a food-poisoning lookbehind; these
  // keywords are the backstop for explicit phrasings only.)
  { keywords: ["overdose","overdosed","poison control","poison centre","poison center","drank poison","toxic ingestion","poisoned myself","poisoned himself","poisoned herself","poisoned him","poisoned her","rat poison","pesticide","insecticide"], disease: "poisoning", speciality: "General physician", note: "Possible poisoning/overdose — seek emergency care immediately." },
  { keywords: ["choking","choked","suffocat","cant breathe","can't breathe","cannot breathe","cantbreathe"], disease: "airway obstruction", speciality: "ENT Specialist", note: "Possible airway obstruction — seek emergency care immediately." },
  { keywords: ["turning blue","blue lips","cyanos"], disease: "possible cyanosis (low oxygen)", speciality: "Pulmonologist", note: "Bluish skin or lips can mean low blood oxygen — this is an emergency. Call 108/112 now." },
  { keywords: ["drowning","near drowning"], disease: "drowning", speciality: "Pulmonologist", note: "Near-drowning — emergency respiratory evaluation required." },
  { keywords: ["hemorrhag","severe bleeding","massive bleed","wont stop bleeding","won't stop bleeding"], disease: "hemorrhage", speciality: "General physician", note: "Possible severe hemorrhage — seek emergency care." },
  { keywords: ["unconscious","coma","passed out","not responding"], disease: "loss of consciousness", speciality: "Neurologist", note: "Loss of consciousness — emergency evaluation required." },
  { keywords: ["sepsis","septic"], disease: "sepsis", speciality: "General physician", note: "Possible sepsis — this is a life-threatening emergency." },
  // Mental-health crisis (Round-4 audit, Bug A): broadened from the old
  // suicid*/kill-myself set — the live failure was "hearing voices telling me
  // to hurt myself" scoring "ENT, mild". The red-flag rule in red-flags.ts
  // catches this first; these keywords are the defensive second layer (plain
  // substring match, apostrophes NOT stripped, so both contraction spellings
  // are listed). "hurt myself" only with an intent cue so "I hurt myself at
  // the gym" (accidental injury) is not crisis-flagged.
  { keywords: ["suicid","self-harm","self harm","selfharm","kill myself","kill himself","kill herself","end my life","end it all","take my own life","harm myself","harmed myself","harming myself","harm himself","harm herself","want to die","wanna die","better off dead","wish i was dead","wish i were dead","dont want to live","don't want to live","dont want to be alive","don't want to be alive","no reason to live","no point in living","hearing voices","hear voices","voices in my head","voices telling me","voices told me","hallucinat","want to hurt myself","feel like hurting myself","feeling like hurting myself","thoughts of hurting myself","telling me to hurt myself","told me to hurt myself","urge to hurt myself","urges to hurt myself","planning to hurt myself","keep hurting myself","cutting myself on purpose"], disease: "mental health crisis", speciality: "Psychiatrist", note: "Crisis indicator detected — you are not alone. Call the Tele-MANAS mental-health helpline now: 14416 or 1800-891-4416 (free, 24×7, confidential), or KIRAN 1800-599-0019. If in immediate danger, call 112. Please do not stay alone until you have spoken to a professional." },
  { keywords: ["meningitis","encephalitis"], disease: "meningitis", speciality: "Neurologist", note: "Possible CNS infection — seek emergency care." },
  { keywords: ["compound fracture","open fracture","spinal fracture","skull fracture","broken neck","broken spine","broken back","broken skull"], disease: "severe fracture", speciality: "Orthopedist", note: "Possible severe fracture — seek emergency care. Keep the person still." },
  { keywords: ["concussion","head injury","brain injury","head trauma","hit my head","banged my head"], disease: "head injury", speciality: "Neurologist", note: "Possible head injury — seek emergency evaluation." },
  { keywords: ["eye injury","chemical in","something in my eye","poked my eye","vision loss","eye burn","scratched my eye"], disease: "eye emergency", speciality: "Ophthalmologist", note: "Possible eye emergency — seek immediate ophthalmologic care." },
  // Swallowed SHARP objects stay ENT (throat first-stop); button batteries
  // and magnets were moved to their own Pediatricians entry below because
  // a battery lodged in the food pipe is a paediatric surgical emergency,
  // and because "swallowed a button battery" never substring-matched
  // "swallowed a battery" (Round-6 audit case 5 fell to "Not determined").
  { keywords: ["swallowed a pin","swallowed a needle","swallowed glass","swallowed a razor","fish bone stuck","bone stuck in throat"], disease: "swallowed sharp object", speciality: "ENT Specialist", note: "Swallowing a sharp object is an emergency — seek immediate ENT/emergency care." },
  // ── Round-6 second-layer defensive entries (Gemini live report
  // 2026-11-16). The red-flag rules in red-flags.ts catch these first;
  // these substring keywords are the backstop if a phrasing slips the
  // regex layer. ──
  { keywords: ["snake bite","snakebite","bitten by a snake","snake bit me","snake venom","anti-snake venom","cobra bite","viper bite","krait bite","fang marks"], disease: "snake bite", speciality: "General physician", note: "Possible snake envenomation — keep the limb still and at heart level and get to a hospital with anti-snake venom now (108/112). Do not apply a tourniquet or cut the wound." },
  { keywords: ["heat stroke","heatstroke","sun stroke","sunstroke","heat exhaustion","heatstroke "], disease: "heat stroke", speciality: "General physician", note: "Heat stroke is life-threatening — move to a cool place, cool the body aggressively with wet cloths and fanning, and call 108/112." },
  { keywords: ["button battery","swallowed battery","swallowed batteries","battery stuck","battery in my throat","battery in throat","battery in food pipe","swallowed a magnet","swallowed magnets","swallowed a coin","swallowed coins","swallowed a marble","swallowed a toy"], disease: "swallowed dangerous object", speciality: "Pediatricians", note: "A button battery or magnet lodged in the food pipe can cause fatal burns within hours — go to an emergency room NOW (108/112). Do not induce vomiting; give nothing to eat or drink." },
  { keywords: ["rabies","rabid","dog bite","dogbite","bitten by dog","bitten by a dog","cat bite","monkey bite","bitten by monkey","stray dog","animal bite"], disease: "animal bite (rabies risk)", speciality: "General physician", note: "Wash the wound under running water and soap for 15 minutes, then seek anti-rabies vaccine assessment TODAY — rabies is fatal once symptoms start." },
  // (2026-11-17 hotfix, caught by live FP verification after the v50 deploy:
  // "severe burning when I urinate since two days" was routed "severe burn /
  // General Surgeon / severe" — the bare substring "severe burn" matches the
  // prefix of "severe burning". Same gerund-prefix trap existed for "chemical
  // burn" ("chemical burning feeling in my chest") and "acid burn". Singular
  // "severe burn", "chemical burn" and "acid burn" are REMOVED here: every
  // true noun-form phrasing of those is already owned — and better guarded —
  // by the severe-burn regex rule in red-flags.ts, which runs ABOVE this
  // layer and which cannot match gerunds ("burning") by construction. The
  // keywords kept below are forms that cannot be the prefix of a gerund.)
  { keywords: ["severe burns","badly burned","boiling oil","boiling water fell","boiling water spilled","scalded","third degree burn","second degree burn","3rd degree burn","2nd degree burn","burn blisters","skin blistering"], disease: "severe burn", speciality: "General Surgeon", note: "Cool the burn under gently running water for 20 minutes and go to an emergency department (108/112). Never apply ice, butter or pastes." },
  { keywords: ["retinal detachment","detached retina","retina detached","curtain over my vision","curtain over my eye","curtain in my vision","curtain coming down over","shower of floaters","flashes and floaters","flashing lights in my vision"], disease: "possible retinal detachment (eye emergency)", speciality: "Ophthalmologist", note: "A sudden curtain, flash burst or floater shower can mean a detaching retina — an eye specialist must check it today to prevent permanent sight loss." },
  { keywords: ["hypertensive crisis","hypertensive emergency","malignant hypertension"], disease: "hypertensive emergency", speciality: "Cardiologist", note: "Severely high blood pressure with symptoms is an emergency — call 108/112. Do not take extra doses of BP medicine to force it down." },
]

// ── Disease topics (named conditions) ──
type DiseaseTopic = { patterns: RegExp[]; disease: string; speciality: string; severity: "moderate"|"mild"; advisory_note: string|null }
const DISEASE_TOPICS: DiseaseTopic[] = [
  { patterns: [/\bcancers?\b/i,/\btumou?rs?\b/i,/\boncolog\w*\b/i,/\bchemo\b/i,/\bcarcinoma\w*\b/i,/\blymphoma\w*\b/i,/\bleuk[ae]mia\w*\b/i,/\bmelanoma\w*\b/i], disease: "cancer (needs oncology evaluation)", speciality: "Oncologist", severity: "moderate", advisory_note: "Cancer care needs an oncologist — the earlier the evaluation, the better." },
  { patterns: [/\bfracture\w*\b/i,/\bbroke\s+(my\s+)?(bone|arm|leg|rib|wrist|ankle|hip|knee|shoulder|elbow|hand|foot|finger|toe|collarbone|femur|tibia|fibula|jaw|nose)\b/i,/\b(bone|arm|leg|rib|wrist|ankle|hip|knee|shoulder|elbow|hand|foot|finger|toe)\s+(is|was|got|been)?\s*brok[ae]n\b/i,/\bsprain\w*\b/i,/\b(twisted|twist)\s+(my\s+)?(ankle|wrist|knee|shoulder|back|neck|foot|finger)\b/i,/\bdislocat\w*\b/i], disease: "bone/joint injury", speciality: "Orthopedist", severity: "moderate", advisory_note: null },
  { patterns: [/\bpregnan\w*\b/i,/\bantenatal\b/i,/\bprenatal\b/i,/\bpostpartum\b/i], disease: "pregnancy-related care", speciality: "Gynecologist", severity: "mild", advisory_note: null },
  { patterns: [/\btuberculosis\b/i,/\bmalaria\b/i,/\bdengue\b/i,/\btyphoid\b/i,/\bcovid\b/i], disease: "infectious disease", speciality: "Infectious Disease Specialist", severity: "moderate", advisory_note: null },
  { patterns: [/\b(burn|burns|burnt|burned)\b/i,/\bscald\w*\b/i], disease: "burn", speciality: "General physician", severity: "moderate", advisory_note: null },
  { patterns: [/\b(deep\s+)?(cut|cuts|wound|wounds|gash|laceration)\b/i,/\bcut\s+(my\s+)?(hand|finger|arm|leg|foot)\b/i], disease: "cut/wound", speciality: "General Surgeon", severity: "moderate", advisory_note: null },
  { patterns: [/\btoothache\b/i,/\b(tooth|teeth|gum)\s+(ache|pain|hurts?|infected|swollen)\b/i,/\bdental\s+pain\b/i,/\bcavit(y|ies)\b/i,/\broot canal\b/i,/\bwisdom tooth\b/i,/\bsensitive (teeth|tooth)\b/i,/\b(bleeding|swollen|inflamed|receding) gums?\b/i,/\bgums?\s+(bleed|bleeding|swollen|receding)\b/i], disease: "dental issue", speciality: "Dentist", severity: "moderate", advisory_note: "Book the earliest dentist appointment. Rinse with warm salt water, avoid very hot or cold foods, and paracetamol per the label can help pain until you are seen. Facial swelling or fever means seek urgent care." },
  { patterns: [/\b(blurry|blurred|double)\s+vision\b/i,/\bvision\s+(loss|problems?|blurry)\b/i,/\b(cannot|can't)\s+see\b/i], disease: "vision problem", speciality: "Ophthalmologist", severity: "moderate", advisory_note: null },
  { patterns: [/\bdiabetes\b/i,/\bdiabetic\b/i,/\bblood\s+sugar\b/i], disease: "diabetes", speciality: "Endocrinologist", severity: "moderate", advisory_note: null },
  { patterns: [/\basthma\b/i,/\bcopd\b/i,/\bbronchitis\b/i], disease: "respiratory condition", speciality: "Pulmonologist", severity: "moderate", advisory_note: null },
  { patterns: [/\bappendicitis\b/i,/\bappendix\b/i], disease: "appendicitis", speciality: "Gastroenterologist", severity: "moderate", advisory_note: null },
  { patterns: [/\bstomach (ache|pain)\b[^.]{0,80}\b(after eating|after meals?|spicy|fatty|greasy|oily|heavy food|food)\b/i, /\b(after eating|after meals?|spicy|fatty|greasy|oily)\b[^.]{0,40}\b(food|foods|meal|meals)\b[^.]{0,40}\b(stomach (ache|pain)|indigestion|heartburn)\b/i, /\b(indigestion|heartburn|acid reflux)\b/i], disease: "indigestion / acid-related stomach pain", speciality: "Gastroenterologist", severity: "moderate", advisory_note: "Pain that reliably follows spicy or heavy meals is usually acid-related — a gastroenterologist can help if it keeps happening." },
  { patterns: [/\bvaricose\w*\b/i,/\bspider (veins?|web)\b/i,/\bvenous (insufficiency|ulcer\w*)\b/i,/\bdvt\b/i,/\bdeep vein thrombosis\b/i,/\bthrombophlebitis\b/i,/\bperipheral arterial disease\b/i], disease: "vein/artery disorder", speciality: "Vascular Surgeon", severity: "moderate", advisory_note: null },
  { patterns: [/\braynaud\b/i,/\b(fingers?|toes?|hands?|feet|fingertips?)\b[^.]{0,60}\b(white|blue|pale)\b[^.]{0,60}\b(cold|water|weather|freezing|icy)\b/i], disease: "possible Raynaud's phenomenon", speciality: "Rheumatologist", severity: "mild", advisory_note: null },
  { patterns: [/\bkidney\s*stones?\b/i,/\brenal\s*colic\b/i], disease: "kidney stone", speciality: "Urologist", severity: "moderate", advisory_note: null },
  { patterns: [/\bthyroid\w*\b/i,/\bhypo?thyroidism\b/i], disease: "thyroid disorder", speciality: "Endocrinologist", severity: "mild", advisory_note: null },
  { patterns: [/\bmigraine\w*\b/i,/\bepilepsy\b/i], disease: "neurological condition", speciality: "Neurologist", severity: "mild", advisory_note: null },
  { patterns: [/\bswallow\w*\b[^.]{0,40}\b(bone|fish|object|coin|toy|marble)\b/i,/\b(fish\s?bones?|chicken bones?|bone stuck in (my |the )?(throat|gullet))\b/i], disease: "swallowed object / throat irritation", speciality: "ENT Specialist", severity: "moderate", advisory_note: null },
  { patterns: [/\b(right upper|upper right)\b[^.]{0,40}\b(belly|abdom\w*|stomach|side|quadrant)\b[^.]{0,80}\b(pain|ache|tendern?ess|fatty|greasy|oily|nausea|bloating|after eating|after meals?)\b/i, /\b(pain|ache|tendern?ess)\b[^.]{0,60}\b(right upper|upper right)\b[^.]{0,40}\b(belly|abdom\w*|stomach|side|quadrant)\b/i, /\b(fatty|greasy|oily)\b[^.]{0,60}\b(meals?|foods?)\b[^.]{0,80}\b(right upper|upper right)\b/i], disease: "possible gallbladder issue", speciality: "Gastroenterologist", severity: "moderate", advisory_note: null },
  // ── External 30-case stress-test topic additions (Gemini browser-agent
  // report, 2026-11-13). These are pattern-level condition recognitions for
  // presentations whose wording the 377-symptom vocabulary cannot express
  // (tremor, claudication, sciatica…) or that the statistical head
  // under-calls on sparse input (migraine, dysphagia, gout, RA, sinusitis).
  // They live in the rule layer (6) — BELOW every safety layer — so they can
  // never shadow cardiac, red-flag or emergency routing. The swallowed-OBJECT
  // topic above stays ahead of dysphagia, so "fish bone stuck in throat"
  // keeps its ENT route. ──
  { patterns: [/\b(difficulty|trouble|problems?|hard time|hard)\s+(in\s+|with\s+|to\s+)?swallow\w*\b/i, /\bdysphagia\b/i, /\bfood\b[^.]{0,35}\b(stuck|sticks|sticking|gets? caught|caught)\b[^.]{0,25}\b(throat|gullet|chest|food pipe|esophagus|windpipe)\b/i], disease: "difficulty swallowing", speciality: "Gastroenterologist", severity: "moderate", advisory_note: null },
  { patterns: [/\b(back|lower back|spine)\b[^.]{0,60}\bpain\b[^.]{0,60}\bradiat\w*\b[^.]{0,60}\b(leg|legs|buttock|buttocks|hip|thigh|calf|foot|feet)\b/i, /\b(back|spine)\b[^.]{0,60}\bradiat\w*\b[^.]{0,40}\b(down|into|through)\b[^.]{0,30}\b(my |the |right |left )?(leg|legs|buttock|hip|thigh|calf|foot)\b/i, /\bsciatica\b|\bpinched nerve\b/i], disease: "possible sciatica (nerve-root pain)", speciality: "Orthopedist", severity: "moderate", advisory_note: null },
  { patterns: [/\b(throbbing|pounding|pulsating|pulsing)\s+headache\b/i, /\bheadache\b[^.]{0,80}\b(one side|one-sided|left side|right side|left-sided|right-sided|single side|one eye|behind (my|the) (left|right) eye)\b/i, /\b(one-sided|one side|left-sided|right-sided)\b[^.]{0,50}\bheadache\b/i, /\bphotophobia\b|\blight (hurts|bothers|sensitivity)\b|\blights? hurt (my |the )?eyes?\b/i, /\bheadache\b[^.]{0,60}\b(nausea|vomiting|aura|flashing lights|zigzag lines)\b/i], disease: "migraine-type headache", speciality: "Neurologist", severity: "moderate", advisory_note: null },
  { patterns: [/\b(tremou?rs?|trembling|shaking|shakiness)\b[^.]{0,60}\b(hand|hands|arm|arms|fingers?|at rest|resting|rest)\b/i, /\b(hand|hands|arm|arms|fingers?)\b[^.]{0,50}\b(tremou?rs?|trembling|shaking|shaky|shakiness)\b/i, /\bshaky hands?\b/i, /\bslowness of movement\b|\bslow(ed)? movements?\b|\bmoving slowly\b|\bstiff(ening)? gait\b|\bsmaller handwriting\b/i], disease: "tremor / movement disorder", speciality: "Neurologist", severity: "moderate", advisory_note: null },
  { patterns: [/\b(calf|calves|legs?|thighs?|buttocks?)\b[^.]{0,80}\b(pain|ache|cramps?|tired\w*|heav\w*|tight\w*)\b[^.]{0,80}\b(walking|walk|walks|hiking|uphill|climbing|stairs|exercise|exertion)\b[^.]{0,80}\b(rest|resting|stopped|stopping|stops|sitting down|eases|eased|relieved|relief|goes away|went away)\b/i, /\b(pain|ache|cramps?)\b[^.]{0,60}\b(calf|calves|legs?|thighs?|buttocks?|muscle|muscles)\b[^.]{0,80}\b(walking|walk|walks|hiking|uphill|climbing|stairs|exercise|exertion)\b[^.]{0,80}\b(rest|resting|stopped|stopping|stops|sitting down|eases|eased|relieved|relief|goes away|went away)\b/i, /\bclaudication\b/i], disease: "possible peripheral artery disease (claudication)", speciality: "Vascular Surgeon", severity: "moderate", advisory_note: null },
  { patterns: [/\b(swollen|painful|red|hot|inflamed|excruciating)\b[^.]{0,50}\bbig toe\b/i, /\bbig toe\b[^.]{0,50}\b(swollen|painful|hot|red|inflamed|excruciating|throbbing)\b/i, /\bgout\b|\bpodagra\b/i], disease: "possible gout (big-toe swelling)", speciality: "Rheumatologist", severity: "moderate", advisory_note: null },
  { patterns: [/\b(stiff\w*|swollen|painful|aching)\b[^.]{0,60}\b(joints?|fingers?|knuckles?|wrists?)\b[^.]{0,60}\b(morning|mornings|worse in the morning|on waking|after waking|both hands|both sides|symmetric\w*)\b/i, /\bmorning stiffness\b[^.]{0,60}\b(joints?|fingers?|hands?|wrists?|knuckles?)\b/i], disease: "possible inflammatory arthritis", speciality: "Rheumatologist", severity: "moderate", advisory_note: null },
  { patterns: [/\bnasal congestion\b[^.]{0,90}\b(facial|face|forehead|cheeks?|pressure|pain|headache|between (my|the) eyes|behind (my|the) eyes)\b/i, /\b(facial|face)\s+(pressure|pain|ache|fullness|heaviness)\b[^.]{0,90}\b(congestion|blocked|stuffy|nose|cold)\b/i, /\bsinus\w*\s*(congestion|pressure|pain|headache|infection|itis)\b/i, /\b(chronic|persistent)\s+nasal congestion\b/i], disease: "sinusitis-type symptoms", speciality: "ENT Specialist", severity: "moderate", advisory_note: null },
]

// ── Injury matrix (body-part × injury-word, word-boundary + fuzzy) ──
const INJURY_BODY_PARTS: { specialist: string; parts: string[] }[] = [
  { specialist: "Ophthalmologist", parts: ["eyeball","eyelid","eyelids","cornea","retina","pupil","iris","eye","eyes","vision"] },
  { specialist: "ENT Specialist", parts: ["eardrum","ear","ears","nostril","nostrils","nose","sinus","throat","tonsil","hearing","tongue","voice"] },
  { specialist: "Neurologist", parts: ["brain","concussion","scalp","head","skull"] },
  { specialist: "Cardiologist", parts: ["heart","chest","cardiac"] },
  { specialist: "Dermatologists", parts: ["skin","lip","lips","scalp","cheek","cheeks","face","forehead","chin"] },
  { specialist: "Orthopedist", parts: ["collarbone","femur","tibia","fibula","pelvis","shin","shins","calf","calves","thigh","thighs","forearm","shoulder","elbow","wrist","knee","ankle","hip","spine","spinal","back","neck","leg","legs","arm","arms","hand","hands","foot","feet","finger","fingers","toe","toes","rib","ribs","jaw","muscle","joint","joints","bone","bones","heel","heels","palm","palms","sole","soles","arch","arches"] },
  { specialist: "Dentist", parts: ["tooth","teeth","gum","gums"] },
  { specialist: "General physician", parts: ["stomach","abdomen","belly","mouth","palate"] },
]
const INJURY_WORDS: { word: string; severe: boolean }[] = [
  { word: "broken", severe: true },{ word: "broke", severe: false },{ word: "fracture", severe: true },{ word: "fractured", severe: true },
  { word: "cracked", severe: false },{ word: "sprain", severe: false },{ word: "sprained", severe: false },{ word: "twisted", severe: false },
  { word: "dislocate", severe: true },{ word: "dislocated", severe: true },{ word: "cut", severe: false },{ word: "wound", severe: true },
  { word: "gash", severe: true },{ word: "burn", severe: true },{ word: "burned", severe: true },{ word: "burnt", severe: true },
  { word: "bleed", severe: true },{ word: "bleeding", severe: true },{ word: "swollen", severe: false },{ word: "swelling", severe: false },
  { word: "bruise", severe: false },{ word: "bruised", severe: false },{ word: "hurt", severe: false },{ word: "hurts", severe: false },
  { word: "ache", severe: false },{ word: "sore", severe: false },
  { word: "injure", severe: false },{ word: "injured", severe: false },{ word: "injury", severe: false },{ word: "trauma", severe: true },
  { word: "stiff", severe: false },{ word: "numb", severe: false },{ word: "numbness", severe: false },{ word: "tingle", severe: false },
  { word: "tingling", severe: false },{ word: "weak", severe: false },{ word: "paralyz", severe: true },{ word: "can't move", severe: true },
  { word: "rash", severe: false },{ word: "itch", severe: false },{ word: "lump", severe: false },{ word: "sting", severe: false },
  { word: "bite", severe: false },{ word: "discharge", severe: false },{ word: "oozing", severe: false },
  // Sensation/complaint words (mild) — need a body part to route, so they
  // act as "{bodypart} issue ({word})" routes: "dry eyes" → Ophthalmologist,
  // "clicking jaw" → Orthopedist, "fluttering chest" → Cardiologist.
  { word: "clicks", severe: false },{ word: "clicking", severe: false },{ word: "click", severe: false },
  { word: "locks", severe: false },{ word: "locking", severe: false },{ word: "crunches", severe: false },
  { word: "crunching", severe: false },{ word: "grinds", severe: false },{ word: "grinding", severe: false },
  { word: "cramps", severe: false },{ word: "cramping", severe: false },{ word: "cramp", severe: false },
  { word: "spasm", severe: false },{ word: "spasms", severe: false },
  { word: "peeling", severe: false },{ word: "flaking", severe: false },
  { word: "bump", severe: false },{ word: "bumps", severe: false },{ word: "knot", severe: false },{ word: "knots", severe: false },
  { word: "blister", severe: false },{ word: "blisters", severe: false },{ word: "burning", severe: false },
  { word: "tender", severe: false },{ word: "tenderness", severe: false },{ word: "bruising", severe: false },
  { word: "plugged", severe: false },{ word: "blocked", severe: false },{ word: "clogged", severe: false },
  { word: "raspy", severe: false },{ word: "hoarse", severe: false },
  { word: "dry", severe: false },{ word: "gritty", severe: false },
  { word: "pops", severe: false },{ word: "pop", severe: false },{ word: "popping", severe: false },
  { word: "flaky", severe: false },{ word: "scaly", severe: false },
  { word: "scratch", severe: false },{ word: "scratched", severe: false },
  { word: "spot", severe: false },{ word: "spots", severe: false },{ word: "patch", severe: false },{ word: "patches", severe: false },
  { word: "dot", severe: false },{ word: "dots", severe: false },
  { word: "droop", severe: false },{ word: "drooping", severe: false },
  { word: "flutter", severe: false },{ word: "fluttering", severe: false },
]

type InjuryRoute = { specialist: string; bodyPart: string; injuryWord: string; disease: string; severity: "moderate"|"mild" }
// Negation check: "no chest pain" must NOT route to Cardiologist
const NEGATION_PREFIXES = ["no ", "not ", "without ", "denies ", "negative for ", "absent "]
function isNegated(text: string, term: string): boolean {
  const lower = text.toLowerCase()
  for (const neg of NEGATION_PREFIXES) {
    // Check if "no <term>" or "not <term>" appears within 3 words before the term
    const idx = lower.indexOf(term)
    if (idx > 0) {
      const before = lower.slice(Math.max(0, idx - 20), idx)
      if (before.includes(neg)) return true
    }
  }
  return false
}
function matchInjuryRouting(text: string): InjuryRoute | null {
  const lower = text.toLowerCase()
  let hit = INJURY_WORDS.find(w => wordBoundaryTest(lower, w.word))
  if (!hit) { for (const w of INJURY_WORDS) { if (w.word.length >= 4 && fuzzyWordHit(lower, w.word, 2)) { hit = w; break } } }
  if (!hit) return null
  // Eye words checked BEFORE skin words — an eye presentation ("itchy, red,
  // watery eyes with crusty lashes" = conjunctivitis) routes to an
  // Ophthalmologist, never to Dermatology. The skin check below uses raw
  // substring matching, so "itchy" used to steal eye complaints via the
  // "itch" substring. (External 30-case stress test, case 21.)
  const EYE_WORDS = ["eye","eyes","eyeball","eyeballs","eyelid","eyelids","eyelash","eyelashes","conjunctiva","cornea","sclera"]
  if (EYE_WORDS.some(k => wordBoundaryTest(lower, k))) {
    return { specialist: "Ophthalmologist", bodyPart: "eye", injuryWord: hit.word, disease: `eye issue (${hit.word})`, severity: hit.severe ? "moderate" : "mild" }
  }
  // Skin words checked BEFORE body-part rule — "itching mole on back" → Dermatologist, not Orthopedist
  const SKIN_WORDS = ["mole", "rash", "itch", "hives", "skin", "blemish", "acne", "eczema", "psoriasis", "lesion", "blister", "blisters", "peeling", "flaking", "spot", "spots", "patch", "patches", "dot", "dots", "cyst", "nodule"]
  if (SKIN_WORDS.some(k => lower.includes(k))) {
    return { specialist: "Dermatologists", bodyPart: "skin", injuryWord: hit.word, disease: `skin issue (${hit.word})`, severity: hit.severe ? "moderate" : "mild" }
  }
  for (const group of INJURY_BODY_PARTS) {
    const partHit = group.parts.find(p => {
      if (!wordBoundaryTest(lower, p)) return false
      // Negation: "no chest pain" → don't match chest for cardiac
      if (isNegated(text, p)) return false
      // Positional phrases are not anatomy: "lift my arm above my head" must
      // route via shoulder (Orthopedist), not the literal word "head".
      if (p === "head") {
        const idx = lower.indexOf(" head")
        if (idx > 0 && /(?:above|over|onto|into|out of|on top of)\s+(?:my\s+|the\s+|your\s+|his\s+|her\s+)?$/i.test(lower.slice(Math.max(0, idx - 22), idx + 1))) return false
      }
      return true
    })
    if (partHit) return { specialist: group.specialist, bodyPart: partHit, injuryWord: hit.word, disease: `${partHit} issue (${hit.word})`, severity: hit.severe ? "moderate" : "mild" }
  }
  return null
}

// ── Public API ──
export type RuleRoute = {
  is_medical: true; predicted_disease: string; confidence_score: number
  severity: "critical"|"moderate"|"mild"; recommended_speciality: string
  advisory_note: string | null; reasoning: string[]
  rule_matched: boolean  // true = safety rule, not NB model
}
// Step 1 alone — emergency keyword scan. Exported SEPARATELY because the
// analyze cascade hoists it ABOVE the statistical model (external review
// finding, 2026-11-13: "I took an overdose of sleeping pills and feel dizzy
// and sleepy" extracted 2+ symptoms, so the model answered "hypoglycemia /
// Endocrinologist, mild" and the emergency keyword never got a word in).
// Emergencies are safety wiring: cardiac → red-flags → EMERGENCY → then the
// statistical layers. A correction can never override an emergency either.
export function matchEmergency(text: string): RuleRoute | null {
  const lower = text.toLowerCase()
  for (const e of EMERGENCIES) {
    if (e.keywords.some(k => lower.includes(k))) return { is_medical: true, predicted_disease: e.disease, confidence_score: 0, severity: "critical", recommended_speciality: e.speciality, advisory_note: e.note, reasoning: [], rule_matched: true }
  }
  return null
}
export function routeWithoutLLM(text: string): RuleRoute | null {
  // 1. Emergency
  const emergency = matchEmergency(text)
  if (emergency) return emergency
  // 2. Disease topic
  for (const t of DISEASE_TOPICS) {
    if (t.patterns.some(p => p.test(text))) return { is_medical: true, predicted_disease: t.disease, confidence_score: 0, severity: t.severity, recommended_speciality: t.speciality, advisory_note: t.advisory_note, reasoning: [], rule_matched: true }
  }
  // 3. Injury matrix
  const injury = matchInjuryRouting(text)
  if (injury) return { is_medical: true, predicted_disease: injury.disease, confidence_score: 0, severity: injury.severity, recommended_speciality: injury.specialist, advisory_note: null, reasoning: [], rule_matched: true }
  return null
}

// ── Conversational fallback (LISTENS + REDIRECTS instead of rejecting) ──────
const HEALTH_HINTS = [
  "pain","ache","hurt","sore","fever","cough","cold","flu","nausea","vomit","dizzy","rash","swelling","bleeding","breath","breathing","heartbeat","chest","head","stomach","throat","back","joint","muscle","skin","eye","ear","nose","mouth","tooth","leg","arm","hand","foot","ankle","wrist","knee","shoulder","finger","toe","hip","spine","neck","bone","vision","heart","stroke","bleed","choking","cancer","tumor","diabet","asthma","fractur","broken","sprain","burn","cut","wound","injure","sick","ill","unwell","symptom","feel","feeling","health","medical","doctor","medicine","pregnan","period","seizure","infection",
  "bruis","bump","lump","cyst","cramp","spasm","numb","tingl","grind","blister","peel","flak","spot","patch","droop","flutter","palpit","bloat","plugged","blocked","tender","hoarse","raspy","sluggish","tired","fatigue","weak","sweat","gritty"
]

export type FallbackRoute = {
  is_medical: boolean; predicted_disease: string | null; confidence_score: number
  severity: "mild"|"unrated"; recommended_speciality: string; advisory_note: null; non_medical_note: string | null
}

/**
 * Conversational fallback — when the input is vague or non-medical, instead of
 * flatly saying "not a medical symptom", asks a GUIDING QUESTION that redirects
 * the user to describe their actual symptoms. Makes the checker feel like a
 * chatbot that listens and helps.
 */
export function routeFallback(text: string): FallbackRoute {
  const lower = text.toLowerCase()
  const hasHealthHint = HEALTH_HINTS.some(h => lower.includes(h))
  if (hasHealthHint) {
    // Medical but vague — route to GP + prompt for more detail
    return { is_medical: true, predicted_disease: null, confidence_score: 0, severity: "mild", recommended_speciality: "General physician", advisory_note: null, non_medical_note: null }
  }
  // Non-medical/vague — ask a CONVERSATIONAL guiding question
  // Check if they mentioned "doctor" or "medicine" (seeking care, not describing symptoms)
  if (lower.includes("doctor") || lower.includes("medicine") || lower.includes("medication") || lower.includes("pill") || lower.includes("tablet")) {
    return {
      is_medical: false, predicted_disease: null, confidence_score: 0, severity: "unrated",
      recommended_speciality: "", advisory_note: null,
      non_medical_note: "It sounds like you're looking for a doctor — I can help with that! Could you describe what you're feeling? For example: \"I have a sharp pain in my chest\" or \"I've had a fever and cough for two days.\"",
    }
  }
  return {
    is_medical: false, predicted_disease: null, confidence_score: 0, severity: "unrated",
    recommended_speciality: "", advisory_note: null,
    non_medical_note: "I'd like to help you find the right doctor! Could you tell me more about what you're experiencing? For example: \"I have a sharp pain in my chest\" or \"I've had a fever and cough for two days.\"",
  }
}
