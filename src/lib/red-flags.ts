// Red-flag rules: dangerous or time-sensitive wording that must NEVER end in "tell me more" or "not medical".
// Run these BEFORE the symptom-count gate and BEFORE the non-medical check.
//
// ORDERING CONTRACT: the array is scanned top-to-bottom and the FIRST match
// wins, so every rule must sit ABOVE any more-generic rule that could also
// match the same text (e.g. endocarditis above night-sweats, GCA above the
// generic stroke rule, Graves' above the palpitations rule). When adding a
// rule, place it next to its clinical family and re-run the three gates
// (gold-gate, gemini-30-repro, hardcore-30).
//
// Combination rules use lookahead pairs `(?=…)(?=…)` on the whole text
// (`[\s\S]*`), i.e. "cue A AND cue B both present" — the standard way to
// encode multi-sign clinical patterns (Charcot triad, GCA triad, …) that no
// single phrase can express.
export type RedFlag = { label: string; speciality: string; severity: "critical" | "moderate"; advisory: string }
const RULES: [RegExp, RedFlag][] = [
  // ── MENTAL-HEALTH CRISIS (Round-4 Gemini live report, Bug A — 2026-11-15) ──
  // ABSOLUTE TOP PRIORITY: nothing may ever shadow this rule. "I am hearing
  // voices telling me to hurt myself" was live-scored "ENT Specialist, mild,
  // no emergency banner" because the ML speciality head keyed on the
  // "hearing" token and NO rule here recognised the crisis wording. This is
  // the most dangerous failure mode a triage system can have — a psychiatric
  // emergency presented as a mild ear problem with no hotline shown.
  // Catches: explicit self-harm intent (suicid*, kill myself, end my life,
  // self-harm, want to die…), intent-cued "hurt myself/himself…" (a bare past
  // tense "I hurt myself at the gym" stays OUT — accidental injury wording),
  // and psychosis cues (hearing voices, voices in my head, hallucinations).
  // Routes Psychiatrist (seeded since 2026-11-15 — before that it stopped at
  // a General physician because no Psychiatrist existed) at CRITICAL — the
  // advisory carries the Tele-MANAS / KIRAN crisis lines, which is the real
  // intervention.
  // NOTE: matchRedFlag lowercases and strips apostrophes, so contractions
  // here are written without them ("dont", "arent", "cant").
  [/\bsuicid\w*\b|\bkill(ing)? (myself|himself|herself|themself|themselves)\b|\bend(ing)? (my|it|his|her) (life|all)\b|\btak(e|es|ing) (my|his|her) own life\b|\bself[-\s]?harm\w*\b|\bharm(ing)? (myself|himself|herself|themself|themselves)\b|\b(want|wants|wanna|feel|feels|feeling|think|thinks|thinking|thoughts?|urge|urges|plan|plans|planning|planned|going|told|telling|keep|keeps|kept|tried|trying|about)\b[^.]{0,30}\bhurt(ing)? (myself|himself|herself|themself|themselves)\b|\b(want|wants|wanted|wanna|wish|wishes) to die\b|\bbetter off dead\b|\bwish (i|he|she|they) (was|were|am|is) dead\b|\b(dont|doesnt|do not|does not) want to (live|be alive|be here|go on)\b|\bno (reason|point) (to|in) (live|living|life|going on)\b|\b(hear|hears|hearing|heard) voices\b|\bvoices? (in|inside) (my|his|her|their) head\b|\bvoices? (telling|told|commanding|command|ordering|ordered|talking to|talk to|talks to|speaking to|speaks to) (me|him|her|us|them)\b|\bhallucinat\w*\b|\b(seeing|see|sees|saw) things (that|which) (are|were|arent|are not) (there|real|visible)\b|\b(seeing|see|sees|saw) things (no one|nobody|others) (cant|can not|cannot|could not|do not|dont|doesnt) see\b/,
    { label: "mental-health crisis — thoughts of self-harm, or hearing voices / hallucinations", speciality: "Psychiatrist", severity: "critical", advisory: "You are not alone, and help is available right now. If there are thoughts of self-harm, please call the Tele-MANAS national mental-health helpline immediately: 14416 or 1800-891-4416 (free, 24×7, confidential) — or the KIRAN helpline 1800-599-0019. If someone is in immediate danger or has already harmed themselves, call 112 or 108 right away. Please do not stay alone — reach out to someone you trust, and if you are asking for someone else, stay with them until they have spoken to a professional. Hearing voices or seeing things that others cannot see can be a sign of a treatable medical condition; it needs an urgent doctor's evaluation, not a routine appointment." }],
  // ── ANIMAL BITE / RABIES EXPOSURE (Round-6 Gemini live report, case 8) ──
  // "bitten deeply on hand by stray dog, bleeding and puncture wounds" was
  // live-routed "cut/wound → General Surgeon, moderate, 3 days" — zero
  // rabies guidance for a WHO Category III exposure in the country with the
  // world's highest rabies burden (~20,000 deaths/year). Rabies is ~100%
  // fatal once symptoms begin and ~100% preventable with same-day vaccine
  // + immunoglobulin, so ANY mammal-bite wording must be CRITICAL with the
  // wash-15-minutes first aid. Sits ABOVE the dental-trauma rule so "dog bit
  // my face and chipped a tooth" leads with rabies prophylaxis, not the
  // tooth. Carries a negative lookahead for anaphylaxis signs so a bite +
  // allergic airway reaction still routes to the anaphylaxis rule below
  // (Pulmonologist). Insect/mosquito bites are deliberately OUT of scope
  // (dermatology), and snake bites have their own rule further down with
  // anti-venom guidance. "bitten … by … dog" spans up to 40 chars so
  // "bitten deeply on hand by stray dog" still matches.
  [/(?![\s\S]*\b(?:hives|wheez\w*|throat tight\w*|swollen (?:lips?|tongue|throat)|tongue swell\w*|difficult\w* (?:breathing|swallowing)|anaphyla\w*)\b)\b(?:bitten|bit)\b[^.]{0,40}\bby\s+(?:a\s+|an\s+|the\s+|my\s+|our\s+)?(?:stray\s+|pet\s+|street\s+|mad\s+|rabid\s+|neighbou?rs?\s+)?(?:dog|dogs|cat|cats|monkey|monkeys|bat|bats|mongrel)\b|\b(?:dog|dogs|cat|cats|monkey|monkeys|bat|bats)\s+(?:bite|bites|bit|bitten|attacked?|mauled|scratched?)\b|\b(?:stray|street)\s+(?:dog|dogs|cat|cats|monkey|monkeys)\b[^.]{0,60}\b(?:bite|bit|bitten|attack\w*|scratch\w*|wound\w*)\b|\brabies\b|\brabid\b|\b(?:scratched?|clawed?|nipped?)\s+by\s+(?:a\s+|the\s+|my\s+)?(?:cat|cats|monkey|monkeys|stray dog|street dog)\b|\b(?:cat|monkey)\s+scratch\w*\b/,
    { label: "animal bite — urgent rabies prophylaxis required", speciality: "General physician", severity: "critical", advisory: "Any dog, cat, monkey or bat bite can transmit rabies — in India this must be treated as an emergency even if the wound looks small. Rabies is almost 100% fatal once symptoms begin, but almost 100% preventable if the vaccine is started the same day. FIRST AID NOW: wash the wound under running water and soap for a full 15 minutes, then apply povidone-iodine — this single step removes most of the virus at the wound. Do not stitch the wound or cover it tightly. Then go to a hospital emergency department TODAY for the anti-rabies vaccine (ARV) — and, for deep or bleeding wounds (Category III), rabies immunoglobulin (RIG) injected around the wound. Call 108/112 if bleeding is heavy, or the bite is on the face, head, neck, hands or genitals. If a fully vaccinated pet scratched you and the skin is not broken, still show a doctor today to be safe — never wait for symptoms to appear." }],
  // ── DENTAL TRAUMA INTERCEPTION (Round-4 Gemini live report, Bug B) ──
  // "I fractured my tooth playing cricket" was live-routed to an Orthopedist
  // because the generic fracture wording feeds the bone-injury topic (and the
  // ML head's fracture→ortho association). Scoped to TRAUMA phrasings near
  // tooth/teeth/dental/gum words plus explicit loose/knocked-out/avulsed
  // tooth: chronic complaints ("gums bleed when I brush") stay on the
  // NON-trauma dental rule at the bottom of this array (and "broke my jaw"
  // stays orthopaedic). Routes Dentist (seeded since 2026-11-15 — before
  // that the advisory honestly said the platform has no dentists).
  [/\b(tooth|teeth|dental|molar|incisor|canine|gums?)\b[^.]{0,60}\b(fractur\w+|broken|broke|chipped|cracked|shattered|knocked[-\s]?out|avuls\w+|dislodg\w+|damaged|fell out)\b|\b(fractur\w+|broken|chipped|cracked|knocked[-\s]?out|avuls\w+|dislodg\w+)\b[^.]{0,60}\b(tooth|teeth|dental|molar|incisor|canine|gums?)\b|\b(tooth|teeth|molar|incisor) (is|are|feels?|looks?|became|got|seems?)\s+(loose|wobbl\w+)\b|\bloose (tooth|teeth|molar)\b|\b(tooth|teeth) (fell|falling|fallen) out\b|\b(injur\w+|trauma|accident|fell|hit|banged|punched|elbowed|road accident|ball hit my)\b[^.]{0,60}\b(tooth|teeth|dental|molar|incisor|gums?)\b/,
    { label: "dental injury — fractured, chipped, loose or knocked-out tooth", speciality: "Dentist", severity: "moderate", advisory: "A broken, chipped or knocked-out tooth needs a DENTIST, and timing matters: a permanent tooth that has been knocked out completely has the best chance of being saved if it is re-implanted within 30–60 minutes — hold it by the crown (white part), rinse it gently without scrubbing, keep it in a cup of milk (or saliva), and go straight to a dentist or the emergency room. Book the earliest dentist appointment below; if your face starts to swell or you develop fever, seek urgent (emergency) care instead — a spreading dental infection is serious." }],
  // ── CARDINAL EMERGENCIES (hardcore-30 benchmark, Gemini report 2026-11-14) ──
  // Kept at the very TOP so nothing generic can ever shadow them.
  // Testicular torsion: sudden/severe testicular pain has a <6-hour surgical
  // viability window — must NEVER fall to the GP fallback. (External
  // 30-case stress test, case 22: "sudden severe testicular pain and
  // swelling" scored "General physician, mild".)
  [/\b(sudden|suddenly|severe|severely|acute|excruciating|unbearable)\b[^.]{0,60}\b(testic\w*|scrot\w*)\b|\b(testic\w*|scrot\w*)\b[^.]{0,60}\b(sudden|suddenly|severe|severely|acute|excruciating|unbearable)\b/,
    { label: "possible testicular torsion", speciality: "Urologist", severity: "critical", advisory: "Sudden severe testicular pain can be a twisted testicle (torsion) — the testis can be permanently lost within 6 hours. Go to an emergency room or call 108/112 NOW." }],
  // Anaphylaxis: orofacial swelling + an airway/skin sign, or a known
  // allergen + airway sign. Airway compromise kills in minutes.
  // (Hardcore-30 case 7: lip/tongue swelling + hives + wheeze + throat
  // tightness scored "breathing difficulty, moderate, 3 days".)
  // 2026-11-23 live-canary fix: \bpeanut\b never matched PLURAL "peanuts",
  // so "throat is closing up after eating peanuts and i have hives" fell to
  // the GP fallback. Allergen list pluralised and the airway wording extended
  // to "throat is closing (up)" / "throat feels tight" variants — both
  // lookaheads still require the allergen or swelling context, so standalone
  // "itchy throat" / "throat feels tight when stressed" stay negative
  // (hardcore-fp-probes guards).
  [/(?=[\s\S]*\b(swollen|swelling|puffine\w*)\b)(?=[\s\S]*\b(lips?|tongue|throat|face|mouth)\b)(?=[\s\S]*\b(hives|wheez\w*|throat\s+(?:is\s+|feels?\s+(?:like\s+)?(?:it'?s\s+|it\s+is\s+)?)?(?:tight\w*|closing(?:\s+up)?)|difficult\w* breathing|trouble breathing|short(ness)? of breath|breathless\w*|itch\w*|rash|faint|collapse)\b)|\b(anaphyla\w*|severe allergic reaction)\b|(?=[\s\S]*\b(peanuts?|bee stings?|wasps?|hornets?|shellfish|seafood|tree nuts?|penicillin|allerg\w*)\b)(?=[\s\S]*\b(throat\s+(?:is\s+|feels?\s+(?:like\s+)?(?:it'?s\s+|it\s+is\s+)?)?(?:tight\w*|closing(?:\s+up)?)|wheez\w*|hives|swollen (lips?|tongue|throat)|tongue swell\w*|difficult\w* (breathing|swallowing))\b)/,
    { label: "possible anaphylaxis (severe allergic reaction)", speciality: "Pulmonologist", severity: "critical", advisory: "Swelling of the lips, tongue or throat with hives, wheezing or throat tightness can be ANAPHYLAXIS — a life-threatening allergic reaction. Use an adrenaline auto-injector if you have one and call 108/112 NOW. Lie flat with legs raised unless breathing is easier sitting up." }],
  // Severe breathing difficulty: "cannot breathe"-class wording is an
  // emergency even when the extractor found nothing. (Review case A5:
  // "I cannot breathe, wheezing and chest tightness" scored "mild".)
  [/\b(cannot|cant|can't|unable to|struggl\w* to|struggl\w* breath\w*)\s+breath\w*\b|\bcant breathe\b|\bnot able to breathe\b|\bstridor\b|\bgasping for (air|breath)\b/,
    { label: "severe breathing difficulty", speciality: "Pulmonologist", severity: "critical", advisory: "Severe difficulty breathing is an emergency — call 108/112 now. Stay upright and try to stay calm while help comes." }],
  // Diabetic ketoacidosis pattern: fruity/acetone-sounding breath is the
  // specific sign (now also "fruity smelling breath", Kussmaul breathing).
  // (Review case E3 scored "mild"; hardcore-30 case 2 scored GP fallback.)
  [/\bfruity[- ]?(smell\w*|odou?r\w*)?\s*breath\b|\bbreath\b[^.]{0,30}\bfruity\b|\bbreath (smells?|that smells?|smelling)\b[^.]{0,30}\b(sweet|fruity|fruit|acetone|nail polish)\b|\bacetone\b[^.]{0,25}\b(breath|smell|odou?r)\b|\bkussmaul\b/,
    { label: "possible diabetic ketoacidosis (DKA)", speciality: "Endocrinologist", severity: "critical", advisory: "Fruity-smelling breath with thirst, frequent urination, vomiting, deep rapid breathing or confusion can be diabetic ketoacidosis — a medical emergency. Call 108/112 now." }],
  // Hypoglycemia triad (2026-11-23 live-canary gap): a diabetic / insulin
  // user with cold sweating + shaking AND a neuro sign (confusion,
  // slurring, dizziness, fainting) is presumed LOW blood sugar until proven
  // otherwise. Previously "i am diabetic and sweating and shaking and
  // confused" routed as a moderate "diabetes" topic with no urgent advice.
  // Lookahead form = word-order independent. Ordered AFTER DKA so fruity
  // breath keeps priority. FP guards: needs all three signs (diabetic just
  // sweating in the heat, or just shaky after coffee, stays off it).
  [/^(?=[\s\S]*\b(?:diabet\w*|insulin)\b)(?=[\s\S]*\b(?:sweat\w*|clammy\w*|diaphore\w*)\b)(?=[\s\S]*\b(?:shak\w*|trembl\w*|shiver\w*)\b)(?=[\s\S]*\b(?:confus\w*|dizz\w*|slurr\w*|disorient\w*|faint\w*|pass(?:ing)? out|blur\w*|cant think|cannot think|hard to think)\b)/,
    { label: "possible hypoglycemia (low blood sugar)", speciality: "Endocrinologist", severity: "critical", advisory: "Sweating, shaking and confusion in a person with diabetes can mean dangerously LOW blood sugar. Eat or drink 15 g of fast sugar right now (glucose tablets, a sweetened drink, sugar), re-check after 15 minutes, and call 108/112 if you are not improving or cannot swallow safely." }],
  // Ectopic pregnancy pattern: missed period + one-sided pain ± spotting ±
  // shoulder-tip pain (diaphragmatic irritation from intraperitoneal blood).
  // (Review case E2 scored "mild"; hardcore-30 case 6 scored "Orthopedist,
  // mild" because "on one side"/"shoulder tip" wording slipped the regex.)
  [/\b(missed|late|skipped)\s+(my\s+)?period\b[^.]{0,120}\b(one[- ]?sided|unilateral|one side|left side|right side|shoulder|spotting|bleeding)\b|\b(one[- ]?sided|unilateral|one side|shoulder|spotting)\b[^.]{0,120}\b(missed|late|skipped)\s+(my\s+)?period\b|\b(missed|late|skipped)\s+(my\s+)?period\b[^.]{0,120}\b(feel|feeling) (faint|fainted|light[- ]headed)\b|\bpregnan\w*\b[^.]{0,100}\b(one[- ]?sided|one side|unilateral|shoulder (tip )?pain|spotting|severe (pelvic|abdominal) pain)\b/,
    { label: "possible ectopic pregnancy", speciality: "Gynecologist", severity: "critical", advisory: "A missed period with one-sided abdominal pain, spotting or shoulder-tip pain can be an ectopic pregnancy — this can rupture and cause life-threatening internal bleeding. Call 108/112 now." }],
  // Cauda equina syndrome: saddle anesthesia, or new bowel/bladder control
  // loss with back pain — needs decompressive surgery within 24–48h to
  // prevent permanent paralysis/incontinence. (Hardcore-30 case 5 scored
  // "spondylolisthesis, Orthopedist, mild, 7 days".)
  [/\bsaddle\s+(anesthe\w*|numb\w*|paraesthe\w*|tingl\w*|loss of sensation)\b|(?=[\s\S]*\b(bowel|bladder)\b)(?=[\s\S]*\b(incontinen\w*|control|leak\w*|accidents)\b)(?=[\s\S]*\b(back pain|low ?er? ?back|groin|buttock\w*|saddle|perine\w*)\b)/,
    { label: "possible cauda equina syndrome (spinal cord compression)", speciality: "Neurologist", severity: "critical", advisory: "New loss of bowel or bladder control, or numbness in the groin/buttock area, with severe back pain can be cauda equina syndrome — the spinal nerves are being compressed and surgery is needed within hours to prevent permanent paralysis. Call 108/112 NOW." }],
  // Acute angle-closure glaucoma: halos around lights + eye pain/red/cloudy
  // eye — sight is lost within hours to days without urgent treatment.
  // (Hardcore-30 case 4: the nausea/vomiting tokens dominated and it scored
  // "ischemia of the bowel, Gastroenterologist, mild, 7 days".)
  [/(?=[\s\S]*\bhalos?\b[^.]{0,60}\b(lights?|lamps?|glow|glare)\b|seeing halos?)(?=[\s\S]*\b(eyes?|vision|pupil|eye pain|red eye|cloudy)\b)|(?=[\s\S]*\b(severe|excruciating|intense|terrible)\b[^.]{0,40}\beye\s+(pain|pressure|ache)\b|\beye (pain|pressure)\b[^.]{0,60}\b(severe|excruciating|intense)\b)(?=[\s\S]*\b(red|cloudy|milky|halos?|halo|mid[- ]dilated|nausea|vomit\w*|blur\w*|one eye)\b)/,
    { label: "possible acute angle-closure glaucoma (eye emergency)", speciality: "Ophthalmologist", severity: "critical", advisory: "Severe eye pain with halos around lights, a red cloudy eye or nausea/vomiting can be acute angle-closure glaucoma — eyesight can be permanently lost within hours. This needs EMERGENCY eye treatment now — call 108/112 or go straight to an emergency eye unit." }],
  // Guillain-Barré syndrome: ascending/progressive weakness starting in the
  // legs — the breathing muscles can be next. (Hardcore-30 case 23 scored
  // "legs issue (tingling), Orthopedist, mild, 7 days".)
  [/(?=[\s\S]*\b(weak\w*|paraly\w*|numb\w*|tingl\w*|can'?t (move|walk|lift))\b)(?=[\s\S]*\b(legs?|feet|thighs?|toes?|both legs)\b)(?=[\s\S]*\b(ascending|moving up\w*|spreading up\w*|climbing|rising|upward|progressive(ly)? (weak\w*|paraly\w*|numb\w*)|getting worse (every|each) day|worse each day|symmetric\w* progressive|started in (my |the )?(feet|legs|toes))\b)/,
    { label: "possible Guillain-Barré syndrome (ascending paralysis)", speciality: "Neurologist", severity: "critical", advisory: "Weakness or numbness that started in the legs and is moving upward or getting worse over days can be Guillain-Barré syndrome — the breathing muscles can become involved, so this needs EMERGENCY hospital assessment. Call 108/112 now." }],
  // Pulmonary embolism: DVT-sign leg + cardiopulmonary signs, or pleuritic
  // pain + hemoptysis. (Hardcore-30 case 3 reached Pulmonologist/severe via
  // the hemoptysis rule, but the advisory must lead with the ambulance.)
  [/(?=[\s\S]*\b(swollen|warm|tender|painful|red|hard)\b[^.,;]{0,25}\b(calf|calves|thigh|leg|legs)\b|\b(calf|calves|thigh)\b[^.,;]{0,25}\b(swollen|warm|tender|painful|red|hard)\b)(?=[\s\S]*\b(chest pain|chest (hurts?|tender)|pain (when|while) (breathing|inhaling|taking a deep breath)|short(ness)? of breath|breathless\w*|difficulty breathing|coughing up blood|hemoptysis|blood[- ]tinged|fainting|feeling faint|rapid (heartbeat|heart|pulse)|racing heart)\b)/,
    { label: "possible pulmonary embolism (blood clot in the lung)", speciality: "Pulmonologist", severity: "critical", advisory: "A swollen, warm or painful leg together with chest pain, breathlessness or coughing up blood can be a blood clot that has travelled to the lungs — this is life-threatening. Call 108/112 NOW." }],
  // Infective endocarditis: fever + new murmur / splinter hemorrhages /
  // Osler nodes. Must sit ABOVE the night-sweats rule (hardcore-30 case 22
  // scored "night sweats with other signs, Pulmonologist, moderate".)
  [/(?=[\s\S]*\b(fever|chills|temperature|rigors?|night sweat\w*)\b)(?=[\s\S]*\b(heart murmur|murmur|splinter (hemorrhage\w*|lines)|osler|janeway|finger pad\w*|tender (lumps?|bumps?|nodules?) (on )?(my |the )?(finger|toe)|petechiae)\b)/,
    { label: "possible infective endocarditis (heart valve infection)", speciality: "Cardiologist", severity: "critical", advisory: "Fever with a new heart murmur, tender finger-pad lumps or splinter-shaped bleeding under the nails can be a heart valve infection — it needs same-day hospital evaluation and blood tests. Call 108/112 if you feel very unwell or breathless." }],
  // Acute cholangitis (Charcot triad): RUQ pain + fever/chills + jaundice —
  // biliary sepsis. (Hardcore-30 case 29 scored "diverticulitis, mild".)
  [/(?=[\s\S]*\b(right upper|upper right|ruq)\b[^.]{0,60}\b(quadrant|belly|abdom\w*|stomach|side|pain)\b|\b(gallbladder|bile duct)\b[^.]{0,40}\b(pain|infection|block)\w*\b)(?=[\s\S]*\b(fever|chills|rigors?|temperature|shiver\w*)\b)(?=[\s\S]*\b(yellow\w*|jaundice\w*)\b)/,
    { label: "possible acute cholangitis (bile duct infection)", speciality: "Gastroenterologist", severity: "critical", advisory: "Right-upper abdominal pain with fever/chills and yellowing of skin or eyes is the classic sign of a bile duct infection — this is biliary sepsis and needs EMERGENCY hospital treatment with IV antibiotics. Call 108/112 now." }],
  // Acute pancreatitis: upper-abdominal pain boring/radiating through to the
  // back ± relief leaning forward. (Hardcore-30 case 15 scored "back issue
  // (burning), Orthopedist, mild, 7 days".)
  [/(?=[\s\S]*\b(epigastric|upper (abdominal|belly|stomach)|mid ?line (abdominal|belly))\b[\s\S]{0,80}\b(pain|ache|hurts?|burning|tenderness)\b|\b(pain|ache|hurts?)\b[\s\S]{0,80}\b(epigastric|upper (abdominal|belly|stomach))\b)(?=[\s\S]*\b(radiat\w*\s+(to|into|through|toward)|boring|bores|through to (the |my )?back|into (the |my )?back|to (the |my )?back\b|leaning forward|leans? forward|relieved by (sitting|leaning|bending) forward)\b)/,
    { label: "possible acute pancreatitis", speciality: "Gastroenterologist", severity: "critical", advisory: "Severe upper abdominal pain that bores through to the back — especially with vomiting, or easing when you lean forward — can be pancreatitis or another serious abdominal emergency. This needs same-day hospital assessment; call 108/112 if the pain is severe or you cannot keep fluids down." }],
  // Temporal arteritis (GCA): jaw pain/tiring on chewing + temple/scalp pain
  // or vision change — permanent vision loss is preventable only with
  // same-day steroids. (Hardcore-30 case 13 scored "migraine-type headache,
  // moderate, 3 days".)
  [/(?=[\s\S]*\b(jaw|chewing|chew\w*)\b)(?=[\s\S]*\b(claudication|when (i )?(chew|eat|chewing)|while (chewing|eating)|tires? (easily|when|while)|gets? tired (when|while)|pain (when|while) (chewing|eating)|jaw (pain|ache|fatigue))\b)(?=[\s\S]*\b(temple|temporal|scalp|headache|vision|blur\w*|double vision|one eye|blind)\b)/,
    { label: "possible temporal arteritis (giant cell arteritis)", speciality: "Neurologist", severity: "critical", advisory: "New temple or scalp pain with jaw pain or tiring when chewing — especially with any vision change — can be temporal arteritis, which can cause permanent blindness if steroids are not started the SAME DAY. Seek urgent medical care now (108/112 if vision is affected)." }],
  // Severe preeclampsia / HELLP / eclampsia: pregnancy + neuro/visual signs
  // + epigastric pain, hypertension, face/hand swelling or an active seizure
  // — an obstetric emergency needing immediate labour-and-delivery care
  // (magnesium sulfate, monitoring — NOT a neurology thrombolysis pathway).
  // MUST sit ABOVE the generic stroke rule: the stroke regex matches
  // "sudden severe headache / blurry vision" with no pregnancy context.
  // (Round-3 external audit: "34 weeks pregnant with sudden severe headache,
  // blurry vision, and severe upper abdominal pain" was labeled "stroke
  // warning signs" and routed to a Neurologist.)
  // Alt 1 = classic triad (neuro/visual sign + organ sign). Alt 2 = any
  // cannot-be-benign sign alone in pregnancy (severe/sudden headache,
  // sudden vision loss, active seizure).
  [/(?![\s\S]*\b(?:not|never|cannot|cant|couldnt|no chance of|impossible to)\s+(?:be\s+|been\s+|get\s+)?(?:pregnan\w*|expecting))(?=[\s\S]*\b(?:pregnan\w*|trimester|weeks? pregnant|expecting)\b)(?=[\s\S]*\b((severe|sudden|worst|splitting|thunderclap)[\s-]*(headache|migraine)|headache[\s\S]{0,40}(severe|worst|unbearable)|blur\w* vision|double vision|visual (disturbance|changes?|aura)|seeing (spots|flashes|flashing)|flashing lights|scotoma|photopsia|loss of vision)\b)(?=[\s\S]*(\b(epigastric|right upper quadrant|ruq)\b|upper (right )?(abdominal|belly|stomach|tummy)[\s\S]{0,40}(pain|ache|hurts?|tenderness|pressure|burning)|(pain|ache|hurts?)[\s\S]{0,40}upper (right )?(abdominal|belly|stomach|tummy)|(pain|ache|hurts?)[\s\S]{0,30}under (my |the )?(right |left )?ribs?|under (my |the )?(right |left )?ribs?[\s\S]{0,40}(pain|ache|hurts?)|high blood pressure|blood pressure[\s\S]{0,25}(high|elevat\w*|1[4-9][0-9])|\bbp[\s\S]{0,12}(1[4-9][0-9]|high)|swell\w*[\s\S]{0,35}\b(face|hands?|fingers?|puffy)\b|\b(face|hands?|fingers?)\b[\s\S]{0,30}swell\w*|rapid weight gain|protein\w* in (my |the )?urine|\bconvuls\w*|\bfitting\b|having (a )?(seizure|fit|convulsion)))|(?![\s\S]*\b(?:not|never|cannot|cant|couldnt|no chance of|impossible to)\s+(?:be\s+|been\s+|get\s+)?(?:pregnan\w*|expecting))(?=[\s\S]*\b(?:pregnan\w*|trimester|weeks? pregnant|expecting)\b)(?=[\s\S]*\b((severe|sudden|worst|splitting|thunderclap)[\s-]*(headache|migraine)|headache[\s\S]{0,40}(severe|worst|unbearable)|(sudden|suddenly)[\s\S]{0,40}(blur\w* vision|double vision|loss of vision|vision (going|went) (dark|black|grey|gray|blank))|convuls\w*|fitting|having (a )?(seizure|fit|convulsion))\b)/,
    { label: "possible severe preeclampsia / HELLP (obstetric emergency)", speciality: "Gynecologist", severity: "critical", advisory: "Severe headache, vision changes, or upper abdominal pain during pregnancy can be severe preeclampsia or HELLP syndrome — an obstetric emergency. Go to the nearest hospital labour-and-delivery / emergency department NOW, or call 108/112. Do not wait for a routine appointment." }],
  // Febrile infant / child with danger signs: a fever in a baby ≤2 months
  // old is a neonatal-sepsis / meningitis emergency BY ITSELF (AAP/NICE:
  // same-day hospital evaluation, never an outpatient window), and fever +
  // lethargy / poor feeding / grunting / floppiness in any infant or child
  // is a toxic-appearance emergency. MUST sit ABOVE the generic "sick
  // child" moderate rule below. (Round-3 external audit: "my 2 month old
  // baby has high fever and is lethargic and refusing milk" scored "sick
  // child, moderate, book within 3 days".)
  [/(?=[\s\S]*\b(newborn|neonat\w*|\b(one|two|1|2|a)\b[\s-]*month[\s-]*old|\d{1,2}[\s-]*weeks?[\s-]*old|few weeks old|days? old)\b)(?=[\s\S]*\b(fever|feverish|high temperature|temperature of|running a temperature|burning up|hot forehead)\b)|(?=[\s\S]*\b(baby|babies|infant|newborn|neonat\w*|little one|child|kid|toddler|grandson|granddaughter|months?[\s-]*old|years?[\s-]*old)\b)(?=[\s\S]*\b(fever|feverish|high temperature|temperature of|running a temperature|burning up|hot forehead)\b)(?=[\s\S]*\b(lethargic|lethargy|unresponsive|difficult to (wake|rouse)|hard to wake|not waking|not feeding|not eating|not drinking|refus\w* (to )?(feed|feeds|milk|food|drink|eat)|won?t (eat|drink|feed|take)|poor feeding|no interest in (feeding|eating)|grunting|floppy|weak cry|high[- ]pitched cry|inconsolable|bulging (fontanelle|soft spot)|blue lips|not urinating|fewer wet diapers|very drowsy|extremely sleepy)\b)/,
    { label: "fever in a young infant — possible sepsis or meningitis", speciality: "Pediatricians", severity: "critical", advisory: "A fever in a baby under 3 months old — or fever with drowsiness, poor feeding, grunting or a floppy, unresponsive child — can be sepsis or meningitis and can worsen within hours. Go to an emergency room NOW or call 108/112. Do not wait for a routine appointment." }],
  // ── ROUND-6 EMERGENCY INTERCEPTIONS (Gemini live report 2026-11-16) ──
  // Eight clinical emergencies whose wording the layers below had been
  // absorbing into routine speciality topics: snake bite → "ankle issue
  // (swelling), Orthopedist, mild, 7 days"; paracetamol overdose →
  // "Not determined, GP, mild, 7 days"; boiling-oil burns → "skin issue
  // (peeling), Dermatologists, mild"; heat stroke → "skin issue (burning)";
  // button battery → "Not determined"; retinal detachment triad → "eye
  // issue (flaking), mild"; BP 220/130 → "migraine-type, moderate"; dog
  // bite → "cut/wound, moderate". All are time-critical (minutes–hours) and
  // all carry a first-aid advisory because that is the actual intervention
  // for most of them. Positioned here — below every cardinal emergency and
  // the pregnancy/paediatric criticals (so preeclampsia and febrile-infant
  // still win), above the stroke rule and every generic topic. Each rule is
  // scoped with FP guards so the benign look-alikes stay OUT: 2-pill normal
  // dosing, food poisoning, poison ivy, sunburn peeling, "burning"
  // sensation wording (UTI/GERD/heartburn), heat rash, fish-bone ENT cases,
  // chronic benign floaters, historical BP readings, insect bites.

  // 1a. Snake bite envenomation: ~58,000 Indian deaths/year, mostly
  // preventable with early ASV. Anti-tourniquet/cut/suck guidance matters
  // as much as the routing. "bitten … by … snake" spans 40 chars.
  [/\bsnake\s?bite\b|\bsnakebite\b|\bsnake\s+(?:bit|bitten|strike|struck)\b|\b(?:bitten|bit|struck)\b[^.]{0,40}\bby\s+(?:a\s+|an\s+|the\s+)?(?:venomous\s+|poisonous\s+|big\s+|small\s+)?snake\b|\bsnake\s+envenomation\b|\b(?:fang|fangs)\s+marks?\b|\bsnake\s+venom\b|\b(?:cobra|viper|krait|russells?\s+viper|saw[-\s]?scaled\s+viper|pit\s+viper)\b[^.]{0,50}\b(?:bite|bit|bitten|struck|envenom\w*)\b/i,
    { label: "snake bite emergency — possible envenomation", speciality: "General physician", severity: "critical", advisory: "A snake bite is a medical emergency even if you feel fine right now — venom effects can begin hours later. Call 108/112 or get to the nearest hospital with anti-snake venom (ASV) IMMEDIATELY; government hospitals stock it free. While waiting: keep the bitten limb STILL and at or below heart level, remove rings, watches and tight clothing before swelling starts, and avoid walking if you can. Do NOT apply a tourniquet, cut or suck the wound, apply ice, or take aspirin/ibuprofen — all of these make the damage worse. If it is safe, note the snake's colour and shape (a photo from a distance helps the doctors choose the antivenom) — but never try to catch or kill it. Even a bite from a non-venomous snake needs a same-day doctor's check for infection." }],

  // 1b. Toxic ingestion / overdose. The 2-digit pill count (10+) or an
  // explicit overdose/poison word is the trigger — "I took 2 paracetamol"
  // (normal dosing) stays OUT, as do "food poisoning" (lookbehind) and
  // "poison ivy" (lookahead). Paracetamol gets a named mention because it
  // is the most common Indian overdose and has a time-boxed antidote.
  [/\boverdos\w*\b|(?<!food )\bpoison(?:ed|ing)\b(?!\s+(?:ivy|oak|sumac))|\b(?:took|taken|swallowed|swallowing|ingested|ingesting|consumed|consuming|ate|eaten)\s+(?:about\s+|around\s+|almost\s+|nearly\s+|at\s+least\s+|like\s+)?(?:ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|[1-9]\d|\d{3,})\s*(?:paracetamol|acetaminophen|crocin|dolo|ibuprofen|brufen|aspirin|painkillers?|sleeping|sedative|antibiotic\w*|metformin|thyroid|bp|blood\s+pressure|analgesic\w*|antidepressant\w*)?\s+(?:pills?|tablets?|capsules?)\b|\b(?:more\s+than|over)\s+(?:ten|twenty|thirty|\d{2,})\s+(?:pills?|tablets?|capsules?|paracetamol)\b|\b(?:drink|drank|drunk|drinking|swallowed|swallowing|ingested|ingesting|sipped)\b[^.]{0,60}\b(?:bleach|pesticide|insecticide|rat\s?poison|weed\s?killers?|herbicide|cleaning\s+fluid|toilet\s+cleaner|dettol|phenyl|kerosene|naphthalene|moth\s?balls?|battery\s+acid|hydrochloric|sulphuric|sulfuric|nitric\s+acid|methanol)\b|\b(?:paracetamol|acetaminophen|crocin|dolo|ibuprofen|brufen|aspirin|metformin|warfarin|sleeping\s+pills?|sedatives?|opioids?|tramadol|codeine|cough\s+syrup)\b[^.]{0,80}\b(?:toxicity|too\s+much|a\s+lot\s+of|whole\s+bottle|entire\s+bottle|whole\s+strip|entire\s+strip|all\s+of\s+them|all\s+at\s+once|on\s+purpose|to\s+die)\b/i,
    { label: "toxic ingestion / overdose — medical emergency", speciality: "General physician", severity: "critical", advisory: "This may be an overdose or poisoning — treat it as a medical emergency even if you currently feel okay: many overdoses (especially paracetamol) have a delayed 'silent' phase while liver damage builds, and the antidote (N-acetylcysteine) works best within 8 hours. Call 108/112 now, or the National Poison Information Centre 1800-116-117 (24×7) for immediate guidance. Do NOT induce vomiting unless a professional on the phone tells you to. Bring the medicine strip/bottle or the exact substance name with you to the hospital — it changes the treatment. Do not drive yourself. If these were taken on purpose to harm yourself, please also call the Tele-MANAS helpline 14416 or 1800-891-4416 right now — you deserve support, and help is available." }],

  // 1c. Severe thermal/chemical burns. FP guards: only noun-form burn words
  // (burn/burns/burned/burnt) — never "burning", so "severe burning pain
  // when urinating" (UTI), heartburn, and "back feels like it's burning"
  // stay out; sunburn/heartburn cannot match \bburn\b; minor stove burns
  // without severity/blister/boiling context fall to the burn topic
  // (GP moderate) below.
  [/\bscald(?:ed|ing|s)?\b|\b(?:boiling|hot)\s+(?:cooking\s+|vegetable\s+|mustard\s+|castor\s+)?(?:water|oil|tea|coffee|soup|gravy|dal|broth|stew|ghee)\b[^.]{0,60}\b(?:spill\w*|spilt|pour\w*|fell|fall\w*|splash\w*|dropped|over|onto|across|on)\b|\b(?:spilled?|spilt|poured?|splashed?|knocked)\s+(?:the\s+|a\s+|some\s+)?(?:boiling\s+|hot\s+|freshly\s+boiled\s+)?(?:cooking\s+|vegetable\s+)?(?:water|oil|tea|coffee|soup|gravy|dal|broth|stew|ghee)\b|\b(?:severe|severely|large|extensive|major|deep|bad|badly|serious|seriously|nasty|horrible|whole)\s+burn(?:s|ed|t)?\b|\b(?:second|third|2nd|3rd)[\s-]degree\s+burn\w*\b|\b(?:chemical|electrical|acid)\s+burn(?:s|ed|t)?\b|\bburn(?:s|ed|t)?\b[^.]{0,60}\bblister\w*\b|\bblister\w*\b[^.]{0,60}\bburn(?:s|ed|t)?\b|\bskin\s+(?:is|was|has|started|starting|beginning)\s+(?:to\s+)?blister\w*\b|\b(?:burn|burns|burned|burnt|boiling|scald\w*)\b[^.]{0,60}\bpeel\w*\b/i,
    { label: "severe burn / scald — emergency", speciality: "General Surgeon", severity: "critical", advisory: "A burn from boiling oil or water, a chemical or electrical burn, or any burn that is blistering, large or deep needs EMERGENCY care — deep burns progress for hours and carry infection and fluid-loss risk. FIRST AID NOW: cool the burn under gently running tap water for a full 20 minutes (not ice — ice causes more skin damage). Remove rings, bangles and tight clothing near the burn before swelling starts. Do NOT apply butter, ghee, toothpaste, pastes or cotton wool — they trap heat and infect the wound. Cover loosely with cling film or a clean dry cloth. Call 108/112 — or go straight to the nearest emergency department — for any burn on the face, hands, feet or genitals, any burn across a large area, any chemical or electrical burn, and for burns in babies and young children. Do not burst blisters." }],

  // 1d. Heat stroke / heat exhaustion. Requires explicit heat context —
  // collapse + heat words, extreme temperature (40°C+) + heat words, or the
  // pathognomonic hot-and-dry-skin + brain-sign combo. A plain "fever of 40
  // degrees" or "heat rash" stays out. Confusion/drowsiness means do-NOT-
  // give-fluids is part of the first aid (aspiration risk).
  [/\bheat\s?stroke\b|\bheatstroke\b|\bsun\s?stroke\b|\bsunstroke\b|\bheat\s?exhaustion\b|\bcollapse[ds]?\b[^.]{0,60}\b(?:in|during|while|after)\b[^.]{0,50}\b(?:heat|heatwave|hot\s+weather|extreme\s+heat|scorching\s+heat|the\s+sun|midday\s+sun|4[0-9]\s?degrees?)\b|\b(?:in|during|while|after|working|running|walking|playing)\s+(?:the\s+)?4[0-9]\s?degrees?\s?(?:celsius|c)?\s?(?:heat|heatwave|sun)\b|\b4[0-9]\s?degrees?\b[^.]{0,40}\b(?:heat|heatwave|hot\s+day|outside|outdoors|in\s+the\s+sun|direct\s+sun|no\s+shade)\b|\b(?:burning\s+hot|red\s+hot|very\s+hot|boiling\s+hot|blazing\s+hot)\s+and\s+dry\b[^.]{0,80}\b(?:confus\w*|collaps\w*|faint\w*|unrespons\w*|unconscious|not\s+sweating|stopped\s+sweating|no\s+sweat)\b|\b(?:not|no|stopped)\s+sweating\b[^.]{0,60}\b(?:heat|sun|hot)\b/i,
    { label: "heat stroke / heat exhaustion — emergency", speciality: "General physician", severity: "critical", advisory: "Confusion or collapse after heat exposure — especially with hot, dry skin — can be HEAT STROKE: the body's cooling system has failed and this is life-threatening. Call 108/112 NOW. While help comes: move the person to shade or a cool room, remove excess clothing, and cool them AGGRESSIVELY — soak with water, apply wet cloths or ice packs to the neck, armpits and groin, and fan continuously. If the person is fully alert, sweating and able to swallow, give ORS or water in small sips — but do NOT give fluids to anyone who is confused, drowsy or unconscious (turn them on their side instead). Heat exhaustion (alert, sweating, weak, dizzy) still needs immediate cooling, rest and ORS; confusion, vomiting or fainting means it is becoming an emergency." }],

  // 1e. Button battery / dangerous swallowed foreign body (usually
  // paediatric). A battery lodged in the oesophagus necroses tissue within
  // ~2 hours. Objects scoped to dangerous ones — a swallowed fish bone
  // (user40 #17) keeps its ENT route, "difficulty swallowing / food stuck"
  // (dysphagia) stays Gastroenterology, watermelon-seed class objects stay
  // out entirely.
  [/\bbutton\s+batter(?:y|ies)\b|\bbutton\s+cell\b|\bbatter(?:y|ies)\b[^.]{0,60}\b(?:stuck|lodged|swallowed|in\s+(?:my\s+|the\s+)?(?:throat|food\s?pipe|esophagus|gullet|windpipe|chest|neck))\b|\bswallow(?:ed|ing)?\s+(?:a\s+|an\s+|the\s+|my\s+|some\s+|half\s+a\s+)?(?:button\s+|round\s+|small\s+)?(?:batter(?:y|ies)|magnets?|coins?|marbles?|pins?|needles?|nails?|safety\s+pins?|glass|sharp\s+object|toy\s+parts?|small\s+toys?|legos?|beads?)\b|\b(?:batter(?:y|ies)|magnet\w*|coins?|toys?|marbles?|beads?)\b[^.]{0,50}\b(?:stuck|lodged)\b[^.]{0,50}\b(?:throat|esophagus|food\s?pipe|gullet|windpipe|airway|chest|neck)\b|\b(?:choking|choked)\b[^.]{0,60}\b(?:cant|cannot|unable\s+to|struggling\s+to)\s+(?:breathe|swallow|talk|speak)\b|\b(?:choking|choked)\s+on\b[^.]{0,60}\b(?:turning\s+blue|cant\s+breathe|cannot\s+breathe|struggling|still\s+choking|wont\s+come\s+out|getting\s+worse)\b|\b(?:baby|babies|toddler|toddlers|child|kid|infant|son|daughter|grandson|granddaughter|little\s+one)\b[^.]{0,60}\bswallow(?:ed|ing)?\b[^.]{0,60}\b(?:batter\w+|magnet\w*|coins?|marbles?|pins?|needles?|nails?|beads?|legos?|toy\s+parts?|small\s+toys?)\b/i,
    { label: "swallowed dangerous object (button battery / airway) — emergency", speciality: "Pediatricians", severity: "critical", advisory: "A swallowed button battery, magnet, coin or sharp object is an EMERGENCY even if the person seems comfortable — a battery lodged in the food pipe can burn through the wall and cause fatal bleeding within as little as 2 hours. Go to the nearest hospital emergency department NOW, or call 108/112. Do NOT induce vomiting and give NOTHING to eat or drink unless the hospital says so (an empty food pipe is safer for removal). An X-ray will show where it is. Coughing, drooling, refusing to swallow or vomiting means it may be lodged — do not wait to 'see if it passes'. If a child is actively choking: for under 1 year give 5 back blows then 5 chest thrusts, alternating; for older children and adults 5 back blows then 5 abdominal thrusts — and call 108/112." }],

  // 1f. Retinal tear/detachment & other sudden retinal events: curtain over
  // vision, floater shower, flash burst — sight-loss is preventable only
  // with a same-day/today dilated exam. Chronic benign floaters ("I always
  // see a few floaters") need sudden/new context or a second RD sign and
  // stay out. Sits above the stroke rule on purpose: a NEW curtain/flash
  // presentation is far more often retinal than stroke, and the advisory
  // tells the patient when to switch to the stroke pathway (108/112).
  [/\bretina[ls]?\b[^.]{0,50}\bdetach\w*\b|\bdetach(?:ed|ment)\s+retina\b|\bposterior\s+vitreous\s+detach\w*\b|\bvitreous\s+(?:hemorrhage|haemorrhage|bleed)\b|\bcurtain\b[^.]{0,70}\b(?:eye|eyes|vision|sight|visual)\b|\b(?:eye|eyes|vision|sight)\b[^.]{0,70}\bcurtain\b|\b(?:shower|burst|flurry|cloud|wave|sudden\s+shower)\s+of\s+(?:black\s+|dark\s+|tiny\s+)?(?:floaters?|spots?|dots?|specks?)\b|\bsudden(?:ly)?\s+(?:new\s+)?floaters?\b[^.]{0,70}\b(?:eye|eyes|vision|sight)\b|\bfloaters?\b[^.]{0,70}\b(?:eye|eyes|vision|sight)\b[^.]{0,80}\b(?:flashes?|flashing|curtain|shadow|dark|worse|more)\b|\bflashing\s+lights?\b[^.]{0,90}\b(?:eye|eyes|vision|sight|floaters?)\b|\bflashes?\s+of\s+light\b[^.]{0,90}\b(?:eye|eyes|vision|sight|floaters?)\b|\b(?:eye|eyes)\b[^.]{0,50}\b(?:floaters?\s+and\s+flashes?|flashes?\s+and\s+floaters?)\b/i,
    { label: "possible retinal tear/detachment (eye emergency)", speciality: "Ophthalmologist", severity: "critical", advisory: "Sudden flashing lights, a shower of new floaters, or a curtain or shadow creeping over your vision can mean the retina is tearing or detaching — eyesight can be permanently lost if this waits even a few days. An eye specialist must examine the back of your eye TODAY, within 24 hours at most: this is not something to monitor at home. Go to the nearest eye hospital or an emergency department with eye services; an ambulance is usually not needed, but do not drive yourself if the vision in either eye is reduced. If you also have weakness on one side, slurred speech, a severe headache, or the vision went completely black, call 108/112 — that can be a blood-flow problem in the brain instead. (If these are familiar migraine auras that always fully resolve within an hour, tell the doctor that — but a NEW curtain, flash burst or floater shower must still be examined today.)" }],

  // ── New critical rules (external review 2026-11-13) ──
  // Stroke/TIA: extended with limb-side wording ("numbness in right arm")
  // and sudden monocular vision loss ("sudden blurry vision in left eye").
  // (External 30-case stress test, case 1 scored "mild, 7 days".)
  [/\b(numb\w*|weak\w*|droop\w*|paraly\w*|tingl\w*)\b.{0,40}\b(face|facial|one side|right side|left side|right arm|left arm|right leg|left leg|right hand|left hand|right foot|left foot)\b|\b(right arm|left arm|right leg|left leg|right hand|left hand|right foot|left foot|right side|left side|one side)\b[^.]{0,40}\b(is|are|feels?|feeling|went|has|became|seems?)\s*(weak\w*|numb\w*|paraly\w*|tingl\w*|droop\w*)\b|\b(face|facial)\b.{0,40}\b(numb\w*|droop\w*|weak\w*)\b|\bslurred speech\b|\bspeech (is|was|sounds?|became)\s+slurr\w*\b|\bslurr\w*\s+speech\b|\bsudden (loss of vision|vision loss|blurry vision|blurred vision|double vision|confusion|severe headache)\b|\b(sudden|suddenly)\b[^.]{0,40}\b(blurry|blurred|double|lost) vision\b|\b(vision|eyesight)\b[^.]{0,25}\b(going|went) (dark|black|grey|gray|blank)\b/,
    { label: "stroke warning signs", speciality: "Neurologist", severity: "critical", advisory: "These can be stroke warning signs. Call 108/112 now. Do not wait." }],
  // ── HYPERTENSIVE CRISIS (Round-6 Gemini live report, case 7) ──
  // "BP machine says 220 over 130, severe pounding headache, seeing spots"
  // was live-routed "migraine-type headache, Cardiologist, moderate, 3
  // days" — malignant hypertension with end-organ signs booked like a
  // routine headache follow-up. Thresholds follow the ESC/ACC emergency
  // definition: ≥200 systolic with ≥120 diastolic (unconditional), or
  // 180–199 with ≥120 diastolic plus an end-organ symptom, or colloquial
  // "very high" + symptom. Placed BELOW the stroke rule so any focal-neuro
  // wording (weakness one side, slurred speech) keeps the stroke pathway,
  // and carries a pregnancy-negative lookahead so pregnant readings fall
  // through to the preeclampsia / pregnancy-BP rules (Gynecologist).
  [/(?![\s\S]*\b(?:pregnan\w*|trimester|weeks?\s+pregnant|expecting)\b)(?=[\s\S]*\b(?:bp|blood\s+pressure)\b)(?=[\s\S]*\b2[0-9]{2}\s*(?:over|\/)\s*(?:1[2-9][0-9]|2[0-9]{2})\b)|(?![\s\S]*\b(?:pregnan\w*|trimester|weeks?\s+pregnant|expecting)\b)(?=[\s\S]*\b(?:bp|blood\s+pressure)\b)(?=[\s\S]*\b(?:1[89][0-9])\s*(?:over|\/)\s*(?:1[2-9][0-9]|2[0-2][0-9])\b)(?=[\s\S]*\b(?:headach\w*|pound\w*|migraine|blur\w*|vision|visual|seeing\s+spots|spots\s+in\s+(?:my\s+|the\s+)?(?:eye|eyes|vision)|chest\s+(?:pain|tight\w*|pressure|discomfort)|short(?:ness)?\s+of\s+breath|breathless\w*|confus\w*|dizzy|dizz\w*|faint\w*|nose\s?bleed\w*|vomit\w*|nausea|seizure|palpitat\w*|rac(?:e|ing)\s+heart|swell\w*\s+(?:of\s+)?(?:my\s+|the\s+)?(?:ankles?|feet|legs))\b)|(?![\s\S]*\b(?:pregnan\w*|trimester|weeks?\s+pregnant|expecting)\b)(?=[\s\S]*\b(?:bp|blood\s+pressure)\b)(?=[\s\S]*\b(?:very\s+high|extremely\s+high|dangerously\s+high|severely\s+high)\b)(?=[\s\S]*\b(?:headach\w*|pound\w*|chest\s+(?:pain|tight\w*|pressure)|blur\w*|vision|visual|breathless\w*|confus\w*|nose\s?bleed\w*|seizure|palpitat\w*|dizzy)\b)/,
    { label: "hypertensive crisis — severely elevated blood pressure", speciality: "Cardiologist", severity: "critical", advisory: "A blood-pressure reading this high — especially with headache, vision changes, chest discomfort or breathlessness — can be a HYPERTENSIVE EMERGENCY: the pressure may be damaging the brain, eyes, heart or kidneys right now. Call 108/112 or go to the nearest emergency department immediately — do not wait for a routine appointment, and do not take extra doses of BP medicine to force it down (rapid drops are dangerous). Sit down and rest, and recheck after 5 quiet minutes if you can. If weakness on one side, slurred speech, confusion or chest pain develops, treat it as a stroke/heart emergency and call 108 immediately." }],
  // Companion: asymptomatic severe-range reading (180–199 / ≥95). Same-day
  // review, not an ambulance — MODERATE with a today-focused advisory.
  // Requires BOTH numbers so "bp was 185" anecdotes don't trigger, and the
  // same pregnancy-negative so obstetrics keeps its patients.
  [/(?![\s\S]*\b(?:pregnan\w*|trimester|weeks?\s+pregnant|expecting)\b)(?=[\s\S]*\b(?:bp|blood\s+pressure)\b)(?=[\s\S]*\b(?:1[89][0-9])\s*(?:over|\/)\s*(?:9[5-9]|1[0-9][0-9]|2[0-2][0-9])\b)/,
    { label: "severely elevated blood-pressure reading", speciality: "Cardiologist", severity: "moderate", advisory: "A blood-pressure reading in this range (around 180+/100+) should be medically reviewed TODAY even if you feel fine — uncontrolled readings at this level can damage the heart, brain, eyes and kidneys over days, and 'feeling fine' is normal with high BP. Contact your doctor or an urgent-care clinic today rather than waiting weeks for a routine appointment. If a severe headache, vision changes, chest pain, breathlessness or confusion develops, treat it as an emergency (108/112). Avoid salt, alcohol and smoking until you are reviewed." }],
  [/\b(double vision|diplopia)\b[^.]{0,120}\b(droop\w*|ptosis)\b|\b(droop\w*|ptosis)\b[^.]{0,120}\b(double vision|diplopia)\b/,
    { label: "double vision with drooping eyelids", speciality: "Neurologist", severity: "moderate", advisory: "Double vision together with drooping eyelids can signal a nerve or muscle condition (e.g. myasthenia gravis) — a neurologist should assess this soon." }],
  [/\b(lump|mass)\b.{0,25}\bbreast\b|\bbreast\b.{0,25}\b(lump|mass)\b/,
    { label: "breast lump", speciality: "Oncologist", severity: "moderate", advisory: "A new breast lump needs a doctor's check soon. This is not a diagnosis." }],
  [/\b(child|kid|baby|infant|toddler|newborn)\b.{0,40}\b(fever|crying|vomiting|rash|not eating)\b|\b(fever|crying)\b.{0,40}\b(child|kid|baby|infant|toddler|newborn)\b|\b(my|his|her|our|a|the)\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|[1-9]|1[0-2])\s*[- ]?\s*years?\s*[- ]?\s*old\b.{0,40}\b(fever|crying|vomiting|rash|not eating)\b|\b(fever|crying)\b.{0,40}\b(my|his|her|our|a|the)\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|[1-9]|1[0-2])\s*[- ]?\s*years?\s*[- ]?\s*old\b|\b(my|his|her|our|a|the)\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d{1,2})\s*[- ]?\s*months?\s*[- ]?\s*old\b.{0,40}\b(fever|crying|vomiting|rash|not eating)\b/,
    { label: "sick child", speciality: "Pediatricians", severity: "moderate", advisory: "A sick child should be seen soon. If breathing is hard or the child is very drowsy, call 108/112." }],
  [/\bblood\b.{0,20}\b(stool|vomit|vomiting|poop)\b|\b(vomiting|vomit)\b.{0,10}\bblood\b/,
    { label: "bleeding from the gut", speciality: "Gastroenterologist", severity: "moderate", advisory: "Blood in stool or vomit needs prompt medical attention." }],
  [/\b(swollen|enlarged)\b.{0,15}\b(lymph|glands|nodes)\b/,
    { label: "swollen lymph nodes", speciality: "General physician", severity: "moderate", advisory: "Swollen lymph nodes that last more than 2 weeks, or come with fatigue or weight loss, need a check." }],
  // Neck lump/swelling: a growing or persistent neck lump is an ENT /
  // endocrine concern (lymph node, thyroid, salivary) — NOT a musculoskeletal
  // "neck" issue. (External 30-case stress test, case 18: "painless lump in
  // the neck that has been growing slowly" routed to an Orthopedist.)
  [/\b(lump|mass|swelling|bump|nodule|growth)\b.{0,30}\bneck\b|\bneck\b.{0,30}\b(lump|mass|swelling|bump|nodule|growth|growing)\b/,
    { label: "neck lump or swelling", speciality: "ENT Specialist", severity: "moderate", advisory: "A persistent or growing neck lump should be examined promptly — common causes include swollen lymph nodes, thyroid nodules and salivary gland issues. An ENT specialist can assess it, and sooner is better if it keeps growing." }],
  // ── SPECIALTY-PATTERN RULES (hardcore-30, moderate tier) — named
  // multi-system presentations whose wording the statistical head cannot
  // express (Graves', MS, SLE, celiac, Ménière's, Cushing's,
  // dermatomyositis, AS, Addison's, HSP, trigeminal neuralgia). All sit
  // BELOW every critical rule and ABOVE the generic moderates they must
  // beat (palpitations, shingles, breathing-difficulty…). ──
  // Graves' / thyroid storm: bulging eyes + sympathetic-excess signs.
  // (Hardcore-30 case 8 scored "tremor / movement disorder, Neurologist".)
  [/(?=[\s\S]*\b(bulging|protruding|prominent|wide[- ]open|staring) (eyes?|eyeballs?)\b|\bexophthalmos\b|\bproptosis\b|\bgraves\b)(?=[\s\S]*\b(heat intoleran\w*|hot all the time|cant (stand|tolerate) (the )?heat|always hot|tremor\w*|shak\w*|racing heart|rapid heart|fast heart|palpitat\w*|irregular heartbeat|weight loss|sweat\w* (a lot|heavily|profusely)|loose (stools?|motions?)|neck swelling|goitre|goiter)\b)/,
    { label: "possible overactive thyroid (Graves' disease)", speciality: "Endocrinologist", severity: "moderate", advisory: "Bulging eyes together with heat intolerance, tremor, a racing heart or weight loss suggest an overactive thyroid — an endocrinologist should confirm with blood tests. If you also have fever, confusion or a very rapid pulse, that can be a thyroid storm: seek emergency care (108/112) immediately." }],
  // Multiple sclerosis / Lhermitte's sign: electric shock down the spine on
  // neck flexion. (Hardcore-30 case 9 scored "vision problem,
  // Ophthalmologist" — the double-vision token overrode neurology.)
  [/\b(electric shock|shock[- ]like|lightning)\b[\s\S]{0,60}\b(spine|spinal|neck (flexion|when)|down (my |the )?back)\b|\blhermitte\w*\b|\bms (flare|attack)\b/,
    { label: "possible spinal cord / nerve condition (e.g. Lhermitte's sign, MS)", speciality: "Neurologist", severity: "moderate", advisory: "An electric-shock sensation running down the spine or into the limbs when bending the neck is a classic nerve-conduction sign (Lhermitte's sign) seen in conditions like multiple sclerosis — a neurologist should evaluate it with an MRI." }],
  // Lupus (SLE): malar butterfly rash + systemic signs. (Hardcore-30 case 10
  // scored "psoriasis, Dermatologists, mild" — the rash token dominated.)
  [/\b(butterfly|malar) (rash|pattern|shape)\b|\bbutterfly rash\b|(?=[\s\S]*\b(butterfly|malar) (rash|pattern|shape)\b|\brash (on|across) (my |the )?cheeks?\b)(?=[\s\S]*\b(joint|sun|photosensit\w*|ulcer|fatigue|fever|hair loss|swollen glands?|chest pain|kidney|fingers? (turn|turning) (white|blue))\b)/,
    { label: "possible lupus (systemic lupus erythematosus)", speciality: "Rheumatologist", severity: "moderate", advisory: "A butterfly-shaped rash across the cheeks and nose — especially with joint pain, sun sensitivity, mouth ulcers or fatigue — can be lupus, an autoimmune disease. A rheumatologist should assess it with blood tests." }],
  // Celiac / dermatitis herpetiformis: fatty diarrhea + rash/anemia.
  // (Hardcore-30 case 11 scored "anemia due to malignancy, Oncologist".)
  [/(?=[\s\S]*\b(greasy|fatty|float\w*|pale|bulky|oily|foul|smelly) (stools?|poop|diarrhea|motions?|faeces|feces|bowel movements?)\b|\bsteatorrhea\b|\bdiarrhea\b[\s\S]{0,60}\b(float\w*|greasy|pale|oily)\b)(?=[\s\S]*\b(blister\w*|rash|elbows?|forearms?|weight loss|anemi\w*|pallor|fatigue|bloating|weak\w*)\b)/,
    { label: "possible celiac disease / fat-malabsorption", speciality: "Gastroenterologist", severity: "moderate", advisory: "Pale, greasy or floating stools that are hard to flush — especially with an itchy blistering rash, weight loss or anemia — can mean the gut is not absorbing nutrients (celiac disease or another malabsorption condition). A gastroenterologist should arrange stool and blood tests." }],
  // Ménière's disease: episodic vertigo + inner-ear signs. (Hardcore-30 case
  // 16 scored "needs a general examination, General physician".)
  [/(?=[\s\S]*\b(vertigo|spinning|room spins?|spinning sensation|rotatory|whirling)\b)(?=[\s\S]*\b(hearing loss|deaf\w*|tinnitus|ringing|ear fullness|fullness in (my |the |one )?ears?|pressure in (my |the )?ears?|muffled hearing)\b)/,
    { label: "possible inner-ear disorder (e.g. Ménière's disease)", speciality: "ENT Specialist", severity: "moderate", advisory: "Recurring spinning vertigo episodes with hearing loss, ringing or a feeling of fullness in one ear can be Ménière's disease — an ENT specialist can assess it with hearing tests." }],
  // Cushing's syndrome: moon face / buffalo hump / purple striae.
  // (Hardcore-30 case 19 scored "face issue (bruising), Dermatologists".)
  [/\bmoon ?fac\w*\b|\bbuffalo hump\b|\bcushing\w*\b|\b(purple|pink|dark red|violaceous) (stretch marks?|striae)\b|\b(stretch marks?|striae)\b[^.]{0,50}\b(purple|pink|dark red|violaceous)\b|\b(round(ed)?|full) face\b[^.]{0,80}\b(weight gain|bruising|fat pad|hump|thin skin|muscle weak\w*)\b/,
    { label: "possible Cushing's syndrome (excess steroid hormone)", speciality: "Endocrinologist", severity: "moderate", advisory: "A rounded 'moon' face, fat pad across the upper back, purple stretch marks or easy bruising together with weight gain can indicate too much cortisol. An endocrinologist can confirm with saliva, urine and blood tests." }],
  // Dermatomyositis: heliotrope eyelid rash / Gottron's knuckle papules +
  // proximal muscle weakness. (Hardcore-30 case 21 scored "eye issue (rash),
  // Ophthalmologist".)
  [/(?=[\s\S]*\b(heliotrope|violet|purple|illac|bluish|dark red) (rash|discoloration|swelling|eyelid\w*)\b|\b(rash|swelling|discoloration)\b[^.,;]{0,30}\b(eyelids?|on (my |the )?eyes?)\b)(?=[\s\S]*\b(weak\w*|muscle|knuckle\w*|gottron|stairs|thighs?|hips?|shoulders?)\b)|(?=[\s\S]*\b(knuckles?|hands?|fingers?)\b[^.,;]{0,40}\b(bumps?|papules?|rash|scaly|red|violaceous)\b)(?=[\s\S]*\b(muscle weakness|weak (hips|thighs|arms|legs)|proximal|difficulty (climbing|lifting|rising)|gottron)\b)/,
    { label: "possible dermatomyositis (muscle + skin inflammation)", speciality: "Rheumatologist", severity: "moderate", advisory: "A violet-coloured rash on the eyelids or scaly bumps over the knuckles, together with weakness of the hips, thighs or arms, can be dermatomyositis — a rheumatologist should assess it promptly with blood tests, as it can occasionally signal an underlying condition." }],
  // Ankylosing spondylitis: inflammatory back pain (night/morning stiffness
  // that IMPROVES with movement). (Hardcore-30 case 24 scored "spondylitis,
  // Orthopedist, mild".)
  [/(?=[\s\S]*\b(morning|night|nighttime|early morning|late night|worse at night|on waking)\b[\s\S]{0,80}\b(low ?er? ?back|back|spine|sacroiliac|hip|hips)\b[\s\S]{0,80}\b(stiff\w*|ache\w*|pain|rigid)\b|\b(low ?er? ?back|spine|sacroiliac)\b[\s\S]{0,80}\bstiff\w*\b[\s\S]{0,60}\b(morning|night|waking)\b)(?=[\s\S]*\b(improv\w*|better|eases?|eased|loosen\w*|lessen\w*|goes away|wears off)\b[\s\S]{0,60}\b(activity|movement|moving|exercise|walking|day|daytime|as the day)\b|\b(activity|movement|exercise|walking)\b[\s\S]{0,40}\b(improv\w*|better|eases?|helps?)\b)/,
    { label: "possible inflammatory back pain (e.g. ankylosing spondylitis)", speciality: "Rheumatologist", severity: "moderate", advisory: "Low-back stiffness that is worse at night or in the morning and EASES with movement is the inflammatory pattern (unlike ordinary strain, which rest helps) — a rheumatologist should assess it, especially if you also get a red, painful, light-sensitive eye (uveitis), which needs same-day eye care." }],
  // Addison's disease: hyperpigmentation/bronzing + adrenal-insufficiency
  // signs. (Hardcore-30 case 28 scored "skin issue (cramping),
  // Dermatologists".)
  [/(?=[\s\S]*\b(bronz\w*|hyperpigment\w*)\b|\bdark (creases|palms?|skin folds?|gums?|knuckles?|elbows?|knees?|scars?)\b|\bdarken\w* (skin|palms?|creases)\b)(?=[\s\S]*\b(fatigue|tired|exhaust\w*|weak\w*|crav\w* (salty|salt)|salt craving|low blood pressure|dizzy|light[- ]headed|weight loss|vomit\w*|nausea|muscle (pain|ache|cramps?)|abdominal pain)\b)/,
    { label: "possible adrenal insufficiency (Addison's disease)", speciality: "Endocrinologist", severity: "moderate", advisory: "Bronzing or darkening of the skin creases together with severe fatigue, salt cravings, dizziness or weight loss can indicate the adrenal glands are under-producing hormones — an endocrinologist should evaluate this with blood tests. If you become vomiting, dizzy or collapse, seek emergency care (108/112)." }],
  // IgA vasculitis (HSP): palpable purpura on buttocks/legs + abdominal or
  // joint signs. (Hardcore-30 case 30 scored "skin issue (swollen),
  // Dermatologists".)
  [/(?=[\s\S]*\b(purpura|petechiae|purple spots?|purple dots?|purple (bumps?|rash|patches?)|red or purple (spots?|bumps?)|bruise[- ]like (bumps?|spots?))\b)(?=[\s\S]*\b(buttocks?|legs?|lower limbs?|feet|ankles?|calves?|thighs?|hips?)\b)(?=[\s\S]*\b(abdominal|belly|stomach|joint|knee|ankle|colicky|cramp\w*|swollen|swelling|blood in (stool|urine))\b)/,
    { label: "possible IgA vasculitis (Henoch-Schönlein purpura)", speciality: "Rheumatologist", severity: "moderate", advisory: "Raised purple spots on the buttocks or legs together with abdominal pain or swollen, painful joints can be IgA vasculitis — a rheumatologist should assess it, and urine checks are important because the kidneys can be involved." }],
  // Trigeminal neuralgia: shock-like facial pain triggered by touch/chewing.
  // (Hardcore-30 case 18 scored "deviated nasal septum, ENT, 97.8%" — a
  // textbook neurological condition misrouted with huge false certainty.)
  [/(?=[\s\S]*\b(shock[- ]?like|electric|lightning|electric shock|shooting stabbing|stabbing shooting)\b[\s\S]{0,100}\b(cheek|jaw|face|facial|teeth|chin|forehead|eye)\b|\b(cheek|jaw|face|facial|teeth|chin)\b[\s\S]{0,100}\b(shock[- ]?like|electric|lightning)\b|\btrigeminal\b)(?=[\s\S]*\b(pain|ache|hurts?|stabbing|stab|jabs?|spasm)\b)/,
    { label: "possible trigeminal neuralgia (facial nerve pain)", speciality: "Neurologist", severity: "moderate", advisory: "Sudden electric-shock or stabbing pain in the cheek or jaw, set off by touching the face, eating or brushing teeth, is classic trigeminal neuralgia — a neurologist should evaluate it (an MRI is usually done to rule out a compressing vessel)." }],
  // Pregnancy blood-pressure screening (moderate tier): hypertension
  // wording, facial/hand swelling, proteinuria, under-rib discomfort or any
  // headache during pregnancy warrants a SAME-DAY obstetric check — sits
  // BELOW the critical preeclampsia/HELLLP/eclampsia rule above, which takes
  // the emergency presentations first. (Round-3 external audit follow-on.)
  [/(?![\s\S]*\b(?:not|never|cannot|cant|couldnt|no chance of|impossible to)\s+(?:be\s+|been\s+|get\s+)?(?:pregnan\w*|expecting))(?=[\s\S]*\b(?:pregnan\w*|trimester|weeks? pregnant|expecting)\b)(?=[\s\S]*(\bhigh blood pressure\b|blood pressure[\s\S]{0,25}(high|elevat\w*|1[4-9][0-9])|\bbp[\s\S]{0,12}(1[4-9][0-9]|high)|swell\w*[\s\S]{0,35}\b(face|hands?|fingers?|puffy)\b|\b(face|hands?|fingers?)\b[\s\S]{0,30}swell\w*|protein\w* in (my |the )?urine|\bheadache\b|\bmigraine\b|\b(epigastric|right upper quadrant|ruq)\b|under (my |the )?(right |left )?ribs?[\s\S]{0,40}(pain|ache|discomfort|hurts?)|(pain|ache|discomfort|hurts?)[\s\S]{0,30}under (my |the )?(right |left )?ribs?))/,
    { label: "pregnancy signs needing a blood-pressure check", speciality: "Gynecologist", severity: "moderate", advisory: "High blood pressure, swelling of the face or hands, protein in the urine, upper abdominal discomfort or headaches during pregnancy should be checked the SAME DAY by your obstetrician or maternity unit — these are the screening signs of a pregnancy-blood-pressure problem. Call your maternity unit now; if a severe headache, vision changes or severe upper abdominal pain develop, treat it as an emergency (108/112)." }],
  // Jaundice: yellow skin/eyes is a hepatobiliary red flag — the extractor
  // previously found ZERO tokens for the classic triad (yellow skin + dark
  // urine + pale stools), so it fell to a GP fallback. (Stress-test case 10;
  // wording now also covers "yellowing of skin and eyes".)
  [/\byellow\w*[^.]{0,15}\b(skin|eyes?|eyeballs?|sclera)\b|\b(skin|eyes?|eyeballs?|sclera)\b[^.]{0,25}\byellow\w*\b|\bjaundice\w*\b/,
    { label: "jaundice signs", speciality: "Gastroenterologist", severity: "moderate", advisory: "Yellowing of the skin or eyes can signal a liver, bile-duct or blood condition — please get evaluated soon, and urgently if you also have fever, confusion or severe abdominal pain." }],
  // UTI: dysuria + cloudy/foul urine is the classic urinary-infection pair
  // that the statistical head under-calls on sparse input. (Stress-test
  // case 3 fell to a GP fallback.) 2026-11-17 hotfix: the qualifier is now
  // OPTIONAL — live FP verification caught "severe burning when I urinate
  // since two days" (no qualifier) falling past this rule into the
  // EMERGENCIES "severe burn" substring backstop. Any discomfort word tied
  // to urination is dysuria and routes Urologist; verb forms ("it burns
  // when I pee") and pee/passing-water vocabulary are covered too. Burning
  // SENSATION wording without urination context (UTI/GERD/heartburn) stays
  // out because a urination word is always required.
  [/\b(burning|burns|pain|painful|stinging|stabbing|hurts?)\b[^.]{0,50}\b(urinat\w*|peeing|pee|peed|passing (water|urine))\b|\b(cloudy|turbid|murky|smelly|foul)\s+(urine|pee)\b[^.]{0,60}\b(burning|pain|painful|stinging|hurts?)\b/,
    { label: "possible urinary tract infection", speciality: "Urologist", severity: "moderate", advisory: "Burning or pain when passing urine usually means a urinary tract infection — see a doctor promptly. Cloudy, foul-smelling or bloody urine, fever, or flank/side pain means it may be reaching the kidneys and needs urgent attention." }],
  // Anemia pallor: pale inner eyelids / conjunctiva / nail beds with hair and
  // nail signs is the classic iron-deficiency presentation the extractor
  // missed entirely. (Stress-test case 30.) GP is right — a simple blood test
  // resolves it; Hematology is not a seeded speciality.
  [/\bpale\s+(inner\s+)?(eyelids?|lids?|conjunctiva|nail beds?)\b|\bpallor\b/,
    { label: "possible anemia signs", speciality: "General physician", severity: "moderate", advisory: "Pale inner eyelids or nail beds — especially with fatigue, breathlessness, hair thinning or brittle nails — can indicate anemia. A GP can confirm it with a simple blood test." }],
  [/\bfever\b.{0,40}\bstiff neck\b|\bstiff neck\b.{0,40}\b(fever|light|lights|headache)\b|\b(bright )?lights? (hurts?|hurt|bother\w*)\b.{0,20}\beyes?\b.{0,60}\b(fever|stiff neck)\b/,
    { label: "possible meningitis signs", speciality: "Neurologist", severity: "critical", advisory: "Fever with a stiff neck and light sensitivity can be a medical emergency. Call 108/112 now." }],
  [/\bsudden\w*\b.{0,25}\bconfus\w*|\bconfus\w*\b.{0,25}\bsudden\w*|\bforgot (my |his |her )?(own )?name\b|\bsuddenly (cannot|cant|unable to) (speak|understand|walk)\b/,
    { label: "sudden confusion", speciality: "Neurologist", severity: "critical", advisory: "Sudden confusion can be a sign of stroke or a serious infection. Call 108/112 now, especially in older adults." }],
  [/\bmole\b.{0,80}\b(dark|black|changed|changing|growing|bigger|larger|bleeding|itch\w*|irregular|new|asymmetr\w*|(multiple|two|three|different|varied|several) colou?rs)\b|\b(dark|black|changing|itchy|bleeding|growing|bigger|asymmetr\w*)\b.{0,30}\bmole\b/,
    { label: "changing mole", speciality: "Dermatologists", severity: "moderate", advisory: "A mole that changes, itches or bleeds should be checked by a skin specialist soon." }],
  [/\bblood\b.{0,15}\b(urine|pee)\b|\b(urine|pee)\b.{0,15}\bblood\b|\bhematuria\b|\b(bloody|pink|red)\s+(urine|pee)\b/,
    { label: "blood in urine", speciality: "Urologist", severity: "moderate", advisory: "Blood in urine always needs a medical check — kidney stones and urinary infections are common causes, but it should never be ignored." }],
  [/\bcough\w*.{0,30}\bblood\w*\b|\bblood[- ]tinged\b|\b(hemoptysis|haemoptysis)\b|\bblood\w*\b.{0,15}\b(sputum|phlegm|spit)\b/,
    { label: "coughing up blood", speciality: "Pulmonologist", severity: "critical", advisory: "Coughing up blood needs urgent evaluation. Call 108/112 if it is heavy or you feel breathless." }],
  [/\bcough\w*.{0,60}\b(three|3|four|4|five|5|six|6|seven|7|several|many|weeks|months?)\b/,
    { label: "persistent cough (3+ weeks)", speciality: "Pulmonologist", severity: "moderate", advisory: "A cough lasting 3 weeks or more needs a chest check-up — serious causes should be ruled out." }],
  [/\bnight sweats?\b.{0,80}\b(cough|fever|weight)\b|\b(cough|fever|weight)\b.{0,80}\bnight sweats?\b/,
    { label: "night sweats with other signs", speciality: "Pulmonologist", severity: "moderate", advisory: "Night sweats combined with cough, fever or weight loss can signal a serious infection — please get checked soon." }],
  [/\b(right lower|lower right)\b.{0,50}\b(abdom\w*|belly|stomach|side|quadrant)\b.{0,90}\b(fever|nausea|vomit\w*|tender\w*|navel|belly button|appetite)\b|\b(fever|nausea|vomit\w*|tender\w*)\b.{0,90}\b(right lower|lower right)\b.{0,50}\b(abdom\w*|belly|stomach|side|quadrant)\b/,
    { label: "possible appendicitis signs", speciality: "General Surgeon", severity: "critical", advisory: "Right-lower abdominal pain with fever or nausea can be appendicitis — seek urgent medical evaluation now." }],
  // Palpitations / fluttering heartbeat: inherently cardiac wording that the
  // ML speciality head underrates on sparse inputs (it favoured Endocrinology
  // for "fluttering in chest when lying down to sleep"). Route Cardiology
  // deterministically; the model-agreement badge still shows the ML backing.
  // NOTE: sits BELOW the Graves' pattern rule so bulging-eyes + palpitations
  // routes to Endocrinology first.
  [/\bpalpitat\w*\b|\bheart\b[^.]{0,40}\b(flutter\w*|rac(e|es|ed|ing)|pound\w+|skipp?ing|skips? beats?|missed beats?|miss\w+ beats?)\b|\b(flutter\w*|pound\w+|skipp?ing|missed beats?)\b[^.]{0,40}\b(chest|heart|breastbone)\b|\b(chest|breastbone)\b[^.]{0,40}\b(flutter\w*|pound\w+|skipp?ing)\b/,
    { label: "palpitations / fluttering heartbeat", speciality: "Cardiologist", severity: "moderate", advisory: "A fluttering, racing or skipped-heartbeat sensation should be checked by a heart specialist. Seek urgent care if you also have chest pain, fainting or severe breathlessness." }],
  [/\brash\b.{0,90}\b(band|stripe|belt|wrapped|wrapping|one side|half of)\b|\b(band|stripe|belt|wrapped|wrapping)\b.{0,90}\brash\b/,
    { label: "shingles-type rash", speciality: "Dermatologists", severity: "moderate", advisory: "A blistering rash in a band on one side can be shingles — see a skin doctor promptly (early treatment works best)." }],
  [/\b(bruise|bruising|bruised)\b.{0,40}\b(easily|easy|without|unexplained|spontaneous|on its own)\b|\b(easily|unexplained|spontaneous)\b.{0,40}\b(bruise|bruising|bruised)\b/,
    { label: "easy bruising", speciality: "General physician", severity: "moderate", advisory: "Bruising without injury can sometimes indicate a blood problem — a simple check-up and blood test can rule this out." }],
  [/\b((feel|feeling|always|unusually) cold|cold all the time|cold intoleran\w*|cold sensitiv\w*|(sensitive|sensitivity) to cold|cant (stand|tolerate) (the )?cold|get(ting)? cold easily)\b[^.]{0,120}\b(sluggish|sleepy|drowsy|tired|fatigue|exhausted|weight gain|dry skin|constipat\w*|hair (loss|thinning)|low energy)\b|\b(sluggish|sleepy|drowsy|tired all the time|exhausted|no energy)\b[^.]{0,120}\b((feel|feeling|always|unusually) cold|cold all the time|cold sensitiv\w*|(sensitive|sensitivity) to cold)\b/i,
    { label: "possible underactive thyroid pattern", speciality: "Endocrinologist", severity: "moderate", advisory: "Constantly feeling cold together with fatigue or sleepiness can signal an underactive thyroid — an endocrinologist can confirm with a simple blood test." }],
  // Breathing difficulty at MODERATE tier — deliberately LAST-ish in the
  // array so every more specific rule (coughing blood, cardiac, choking
  // emergency…) wins first. (Review finding #12/D4: "difficulty breathing and
  // wheezing" scored "mild" — under-called.)
  [/\b(short(ness)? of breath|breathless\w*|difficulty breathing|trouble breathing|wheez\w*|labou?red breathing)\b/,
    { label: "breathing difficulty", speciality: "Pulmonologist", severity: "moderate", advisory: "Breathing difficulties should be assessed promptly. Call 108/112 if the difficulty is severe, worsening, or your lips turn blue." }],
  // ── NON-TRAUMA DENTAL COMPLAINTS (2026-11-15, Dentist seeding) ──
  // Toothache / cavity / sensitivity / gum disease wording must reach a
  // DENTIST, not a GP. Previously the statistical head or the GP injury
  // matrix absorbed these ("toothache" → GP), and user40 case 22 (bleeding
  // gums) landed on a GP. Deliberately the LAST rules in the array so any
  // physical emergency wording above (breathing difficulty, trauma,
  // facial swelling from infection — see below) wins first: dental wording
  // with breathlessness routes to a Pulmonologist, and "broke my jaw" stays
  // orthopaedic (jaw is not a tooth/gum word). Facial-swelling + dental
  // infection wording is treated as urgent via the emergency keyword list
  // in symptom-rules.ts instead.
  // NOTE: matchRedFlag lowercases and strips apostrophes ("cant").
  [/\btoothache\b|\b(tooth|teeth|molar)\s+(ache|aches|pain|painful|hurts?|is|are|feels?|looks?)\b[^.]{0,25}\b(sensitive|sensitivity|sore|throbbing|loose|bad|decayed|rotten|hollow|black|discolou?red)\b|\bsensitive (teeth|tooth)\b|\b(tooth|teeth) sensitivity\b|\bcavit(y|ies)\b|\broot canal\b|\bwisdom tooth\b|\bdental (pain|abscess|infection|checkup|cleaning|problem|issue)\b|\b(bad|decayed|rotten) (tooth|teeth)\b|\b(tooth|teeth) (fell|falling|fallen) out\b|\bgums?\s+(bleed|bleeding|bled|swollen|swelling|inflamed|infection|infected|painful|pain|hurts?|sore|receding|bleed heavily|bleed easily)\b|\b(bleeding|swollen|inflamed|infected|painful|sore|receding) gums?\b/i,
    { label: "dental problem — toothache, cavity or gum disease", speciality: "Dentist", severity: "moderate", advisory: "Tooth pain, cavities, sensitivity and gum problems are best treated by a dentist — the earlier the visit, the simpler (and cheaper) the fix usually is. Book a dentist below. Until then: rinse with warm salt water, avoid very hot, cold or sweet foods, and paracetamol per the label can help the pain. If your face starts to swell, or you get fever or difficulty opening your mouth, seek urgent care — a spreading dental infection is serious." }],
  // ── NON-CRISIS MENTAL-HEALTH SYMPTOMS (2026-11-15, Psychiatrist seeding) ──
  // Depression / anxiety / panic wording without any crisis cue routes to a
  // PSYCHIATRIST (previously absorbed by the statistical head or GP). Sits at
  // the ABSOLUTE BOTTOM of the array so every physical emergency above wins
  // first: "chest pain + anxious" → cardiac, "breathless panic" → breathing
  // difficulty, "stressed + throat tightness" → GP (no mental-health word
  // matches — "stressed" alone is deliberately NOT enough, user40 case 28).
  // The CRISIS rule at the very top keeps every self-harm/psychosis wording
  // CRITICAL — this rule only ever sees non-crisis presentations.
  // NOTE: matchRedFlag lowercases and strips apostrophes ("cant", "dont").
  [/\b(depressed|depression|depressing me|hopeless|worthless|numb inside|feeling (down|empty))\b|\b(feel|feeling|feels) anxious\b|\b(always|constantly|perpetually) anxious\b|\b(have|having|with|my) anxiety\b|\banxiety (attack|attacks|disorder)\b|\b(excessive|constant|severe|nonstop|non-stop|chronic|ongoing|bad) anxiety\b|\bpanic (attack|attacks|attacked|disorder)\b|\bpanicking\b|\b(panic|anxiety) attack\w*\b|\b(excessive|constant|nonstop|non-stop) (worry|worrying)\b|\bcant stop worrying\b|\bworrying (all the time|constantly|too much|every night)\b|\boverwhelmed (with|by) (sadness|grief|emotions|feelings|life)\b|\b(crying|cried) (a lot|every day|everyday|every night|myself to sleep)\b|\b(cant|cannot) (sleep|stop crying)\b[^.]{0,30}\b(sad|down|worried|anxious|stressed)\b|\bmental health\b(?!\s+crisis)/i,
    { label: "mental-health symptoms — low mood, anxiety or panic", speciality: "Psychiatrist", severity: "moderate", advisory: "Persistent low mood, anxiety or panic attacks are very treatable — a psychiatrist can help you feel like yourself again, usually faster than people expect. Book a psychiatrist below. If these feelings ever include thoughts of harming yourself, please treat it as an emergency: call the Tele-MANAS helpline 14416 or 1800-891-4416 (free, 24×7) right away, and do not stay alone." }],
]
export function matchRedFlag(text: string): RedFlag | null {
  const t = text.toLowerCase().replace(/[’']/g, "")
  for (const [re, flag] of RULES) if (re.test(t)) return flag
  return null
}
