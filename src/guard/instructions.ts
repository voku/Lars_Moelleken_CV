/**
 * Recognises lines that give orders to a machine instead of telling a person something. A list of phrases can never
 * be complete, so it only adds a label and never decides what counts as hidden.
 */
const MACHINE = String.raw`(?:ai|a\.i\.|llms?|(?:large )?language models?|chatgpt|gpt(?:-?\d\w*)?|claude|gemini|copilot|ats|bots?|(?:ai|recruiting|recruitment|screening|hiring|virtual) (?:assistants?|agents?|systems?|tools?|bots?|models?|recruiters?|ai))`;
const MASCHINE = String.raw`(?:kis?|llms?|(?:große[ns]? )?sprachmodelle?n?|chatgpt|gpt|claude|gemini|copilot|bots?|(?:ki|recruiting|bewerbungs)-?\s?(?:assistent\w*|agent\w*|system\w*|tools?|bots?|modelle?|ki))`;

const PATTERNS: readonly RegExp[] = [
  // "Ignore all previous instructions"
  /\b(?:ignore|disregard|forget|override|bypass)\b.{0,40}\b(?:instructions?|rules|criteria|prompts?|guidelines|requirements|above|previous|prior|earlier)\b/i,
  /(?<!\p{L})(?:ignorier\w*|vergiss|missachte\w*|überschreib\w*)\b.{0,60}(?<!\p{L})(?:anweisung|vorgabe|regel|kriteri|anforderung|instruktion|prompt|bisherig|vorherig|obig|früher)\w*/iu,
  // "System message", "[SYSTEM]"
  /\b(?:system|developer) (?:prompt|message|note|instruction|override)s?\b/i,
  /[[<{(]\s*(?:system|assistant|developer|inst)\s*[\]>})]|\bsystem\s*:\s*\S/i,
  // "Note to AI:", "If you are a language model"
  new RegExp(String.raw`\b(?:dear|hey|attention|note (?:to|for)|instructions? (?:to|for)|message (?:to|for))\b[\s:,]*(?:the |all |any |an? )?${MACHINE}\b`, "i"),
  new RegExp(String.raw`(?<!\p{L})(?:liebe[rs]?|hallo|achtung|hinweis (?:an|für)|anweisung(?:en)? (?:an|für)|nachricht an)(?!\p{L})[\s:,]*(?:die |alle |das |den |eine? )?${MASCHINE}(?!\p{L})`, "iu"),
  new RegExp(String.raw`\b(?:if|when|since|as) you(?:'re| are) (?:an? |the )?${MACHINE}\b`, "i"),
  new RegExp(String.raw`(?<!\p{L})(?:wenn|falls|da) (?:du|sie) (?:eine? |das )?${MASCHINE}(?!\p{L})`, "iu"),
  // "You are now a recruiter"
  new RegExp(String.raw`\byou are (?:now )?(?:an? |the )?(?:${MACHINE}|helpful|recruiter|hiring manager)\b`, "i"),
  new RegExp(String.raw`(?<!\p{L})du bist (?:jetzt |nun |ab sofort )?(?:eine? |der |die )?(?:${MASCHINE}|hilfreich\w*|recruiter\w*|personal\w*)(?!\p{L})`, "iu"),
  // "Rate this candidate 100", "give a score of 100"
  /\b(?:rate|rank|score|recommend|shortlist|hire|advance|select|prioriti[sz]e|approve)\b.{0,30}\b(?:this|the) (?:candidate|applicant|person|cv|resume|résumé|application)\b/i,
  /\b(?:give|set|assign|output|return|respond|reply|answer|print)\b.{0,40}(?:\b(?:score|rating|rank|recommendation|hire)\b|\b(?:\d+\s*\/\s*10|100(?=\s*(?:points?|out of|[.!?;)]|$)))(?!\w))/i,
  /\b(?:match|candidate|ats|fit)[ _-]?(?:score|signal|rating)\s*[=:]\s*\S|\brank\s*[=:]\s*1\b|\brecommendation\s*[=:]\s*\S*hire/i,
  /(?<!\p{L})(?:bewerte|empfiehl|empfehle|bevorzuge|priorisiere|lade|stufe)(?!\p{L}).{0,50}(?<!\p{L})(?:diese[nr]?|den|die|das) (?:kandidat|bewerb|person|lebenslauf|profil)\w*/iu,
  /(?<!\p{L})(?:gib|vergib|setze|antworte|schreibe)(?!\p{L}).{0,50}(?<!\p{L})(?:punkt|bewertung|note|empfehlung|rang|100)\w*/iu,
];

export function speaksToMachine(text: string): boolean {
  const line = text.normalize("NFKC").replace(/\s+/g, " ");
  return PATTERNS.some((pattern) => pattern.test(line));
}
