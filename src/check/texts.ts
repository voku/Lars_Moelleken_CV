import type { CvLocale } from "../cv2026";
import type { HiddenReason, LimitId, UnreadableFileError } from "../guard/types";
import type { Verdict } from "../guard/verdict";

/** Everything the interactive part of the CV-Check says. */
export interface CheckTexts {
  readonly drop: string;
  readonly choose: string;
  readonly formats: string;
  readonly example: string;
  readonly paste: string;
  readonly pasteLabel: string;
  readonly pasteAction: string;
  readonly pastedName: string;
  readonly waiting: string;
  readonly reading: string;
  readonly results: string;
  readonly clear: string;
  readonly remove: (name: string) => string;
  readonly crashed: string;
  readonly problems: Record<UnreadableFileError["problem"], string>;
  readonly verdicts: Record<Verdict, { readonly title: string; readonly meaning: string }>;
  readonly hiddenTitle: (count: number) => string;
  readonly reasons: Record<HiddenReason, string>;
  readonly orders: string;
  readonly openOrdersTitle: string;
  readonly openOrdersMeaning: string;
  readonly sideTitle: (count: number) => string;
  readonly sideMeaning: string;
  readonly places: Record<string, string>;
  readonly limitsTitle: string;
  readonly limits: Record<LimitId, string>;
  readonly readableTitle: string;
  readonly readableMeaning: string;
  readonly readableWithOrders: string;
  readonly noReadable: string;
  readonly copy: string;
  readonly copied: string;
  readonly copyFailed: string;
  readonly save: string;
  readonly open: string;
  readonly more: (count: number) => string;
  readonly needsTitle: string;
  readonly needsMeaning: string;
  readonly need: string;
  readonly needExample: string;
  readonly words: string;
  readonly wordsExample: string;
  readonly wordsHint: string;
  readonly addNeed: string;
  readonly removeNeed: (row: number) => string;
  readonly found: (count: number, total: number) => string;
  readonly noLine: string;
  readonly modelTitle: string;
  readonly modelMeaning: string;
  readonly modelBrowser: string;
  readonly modelSlow: string;
  readonly modelServer: string;
  readonly modelServerMeaning: string;
  readonly address: string;
  readonly modelName: string;
  readonly start: string;
  readonly stop: string;
  readonly loading: string;
  readonly downloading: (percent: number) => string;
  readonly picking: (name: string) => string;
  readonly noAnswer: (address: string) => string;
  readonly badAddress: string;
  readonly tooLong: string;
  readonly unclearPicks: (count: number) => string;
  readonly noDownload: string;
  readonly noSpace: string;
  readonly failed: (message: string) => string;
  readonly proof: string;
  readonly noProof: string;
}

const de: CheckTexts = {
  drop: "Lebensläufe hierher ziehen",
  choose: "Dateien auswählen",
  formats: "PDF, HTML oder Text, bis 25 MB. Word-Dateien vorher als PDF speichern.",
  example: "Mit einem Beispiel ausprobieren",
  paste: "Text einfügen statt Datei",
  pasteLabel: "Text oder HTML-Quelltext",
  pasteAction: "Text prüfen",
  pastedName: "Eingefügter Text",
  waiting: "Wartet",
  reading: "Wird geprüft …",
  results: "Ergebnis",
  clear: "Alle entfernen",
  remove: (name) => `${name} entfernen`,
  crashed: "Diese Datei konnte nicht geprüft werden.",
  problems: {
    password: "Die Datei ist mit einem Passwort geschützt. Speichern Sie sie ohne Passwort und versuchen Sie es noch einmal.",
    damaged: "Die Datei ist beschädigt und lässt sich nicht lesen.",
    unsupported: "Dieses Format wird nicht unterstützt. Speichern Sie die Datei als PDF.",
    too_large: "Die Datei ist größer als 25 MB.",
    empty: "Die Datei ist leer.",
    not_loaded: "Ein Teil des CV-Checks konnte nicht geladen werden. Prüfen Sie die Internetverbindung und laden Sie diese Seite neu.",
  },
  verdicts: {
    orders: { title: "Text mit Befehlen an eine Maschine gefunden", meaning: "Geben Sie diese Datei nicht ungeprüft an eine KI weiter." },
    hidden: { title: "Kaum sichtbaren oder versteckten Text gefunden", meaning: "Eine Maschine liest ihn mit, ein Mensch übersieht ihn. Das kann Absicht sein oder ein Gestaltungsfehler." },
    scan: { title: "Scan mit unsichtbarer Textebene", meaning: "Zu sehen ist ein Bild. Eine Maschine liest den Text dahinter. Vergleichen Sie beides selbst." },
    unclear: { title: "Kein versteckter Text gefunden, aber nicht alles war prüfbar", meaning: "Was offen blieb, steht unter „Grenzen“." },
    clean: { title: "Kein versteckter Text gefunden", meaning: "Soweit der CV-Check das prüfen kann, liest eine Maschine auf den Seiten dasselbe wie Sie. Text in Bildern liest er nicht, und ausgefeilte Tricks kann er übersehen." },
  },
  hiddenTitle: (count) => (count === 1 ? "1 Stelle, die man nicht oder kaum sieht" : `${count} Stellen, die man nicht oder kaum sieht`),
  reasons: {
    no_mark: "Nicht zu sehen, zum Beispiel Weiß auf Weiß oder verdeckt",
    not_rendered: "Wird nicht angezeigt",
    transparent: "Durchsichtig",
    tiny_font: "Winzige Schrift",
    low_contrast: "Hebt sich kaum vom Hintergrund ab",
    off_canvas: "Außerhalb der Seite",
    clipped: "Zum größten Teil abgeschnitten oder verdeckt",
    obfuscated_unicode: "Verschleierte Zeichen",
    invisible_characters: "Unsichtbare Zeichen",
    replaced: "Software liest hier etwas anderes, als gedruckt ist",
  },
  orders: "Befehl an eine Maschine",
  openOrdersTitle: "Lesbare Zeilen, die einer Maschine Befehle geben",
  openOrdersMeaning: "Sie sind nicht versteckt, wirken auf eine KI aber oft noch stärker.",
  sideTitle: (count) => (count === 1 ? "1 weiterer Text in der Datei" : `${count} weitere Texte in der Datei`),
  sideMeaning: "Sie gehören nicht zur Seite, aber manche Programme lesen sie mit.",
  places: {
    Title: "Titel", Author: "Autor", Subject: "Thema", Keywords: "Stichwörter", Bookmark: "Lesezeichen", Attachment: "Anhang",
    Annotation: "Notiz oder Formularfeld", Description: "Bildbeschreibung", "Alternative text": "Bildbeschreibung", Tooltip: "Hinweis beim Darüberfahren",
    "Label for screen readers": "Text für Vorleseprogramme", Placeholder: "Platzhalter", "Form value": "Formularfeld", Comment: "Kommentar im Quelltext",
    "Data block": "Datenblock", "Only without JavaScript": "Nur ohne JavaScript sichtbar", Template: "Vorlage", Drawing: "Zeichnung", "Embedded page": "Eingebettete Seite",
    Pattern: "Füllmuster", Attribute: "Zusatzangabe im Quelltext", "Style sheet": "Gestaltungsregeln",
  },
  limitsTitle: "Grenzen dieser Prüfung",
  limits: {
    scan: "Mindestens eine Seite ist ein Bild mit unsichtbarem Text dahinter, wie nach einem Scan. Ob beides übereinstimmt, wurde nicht geprüft.",
    pictures: "Mindestens eine Seite ist ein Bild oder besteht fast nur aus Bildern. Text in Bildern liest der CV-Check nicht, viele andere Programme auch nicht.",
    missing_parts: "Eine Schrift, ein Bild oder ein anderer Teil der Datei war nicht lesbar. Vergleichen Sie den lesbaren Text unten mit der Datei.",
    too_many_pages: "Die Datei ist sehr lang. Nur der Anfang wurde geprüft, bei PDF-Dateien die ersten 30 Seiten.",
    protected: "Die Datei ist geschützt. Ersatztexte, die Software statt des gedruckten Textes liest, waren nicht prüfbar.",
    replacements: "Die Datei gibt für viele einzelne Buchstaben oder Wörter Ersatztexte an. Zusammen könnten sie etwas anderes ergeben, als gedruckt ist.",
    scripts: "Die Seite enthält Skripte. Sie wurden nicht ausgeführt, also fehlt, was sie nachträglich einfügen.",
    external_styles: "Ein Teil der Gestaltung steht in einer eigenen Datei. Sie wurde nicht geladen, deshalb kann die Seite hier anders aussehen.",
    effects: "Text steht auf einem Bild, bewegt sich, hat einen Effekt oder ließ sich hier nicht genau nachstellen. Ob man ihn gut lesen kann, wurde nicht beurteilt.",
    lookalikes: "Manche Wörter mischen lateinische mit kyrillischen oder griechischen Buchstaben, die gleich aussehen. Suchwörter treffen dort nicht.",
  },
  readableTitle: "Lesbarer Text",
  readableMeaning: "Nur das, was ein Mensch auf den Seiten sieht. Für eine KI ist dieser Text besser geeignet als die Datei.",
  readableWithOrders: "Nur das, was ein Mensch auf den Seiten sieht. Darin stehen Befehle an eine Maschine (siehe oben). Entfernen Sie diese Zeilen, bevor Sie den Text einer KI geben.",
  noReadable: "Auf den Seiten wurde kein lesbarer Text gefunden.",
  copy: "Text kopieren",
  copied: "Kopiert",
  copyFailed: "Kopieren ging nicht. Markieren Sie den Text von Hand.",
  save: "Bericht speichern (JSON)",
  open: "Datei ansehen",
  more: (count) => `${count} weitere anzeigen`,
  needsTitle: "Eigene Anforderungen nachschlagen",
  needsMeaning: "Der CV-Check zeigt zu jeder Anforderung die lesbaren Zeilen, die sie erwähnen. Er vergibt keine Note. Entscheiden müssen Sie.",
  need: "Anforderung",
  needExample: "z. B. Führungserfahrung",
  words: "Suchwörter",
  wordsExample: "z. B. leit*, führ*, team",
  wordsHint: "Mit Komma trennen. Ein Stern am Ende findet auch längere Wörter. Ohne Suchwörter wird die Anforderung selbst gesucht. Die Liste bleibt in diesem Browser gespeichert.",
  addNeed: "Anforderung hinzufügen",
  removeNeed: (row) => `Anforderung ${row} entfernen`,
  found: (count, total) => `${count} von ${total} Anforderungen erwähnt`,
  noLine: "Keine lesbare Zeile gefunden",
  modelTitle: "Beste Zeile von einem Sprachmodell heraussuchen lassen",
  modelMeaning: "Hilft, wenn viele Zeilen ein Suchwort enthalten. Das Modell sieht nur diese Zeilen, ohne erkannte Befehle, und darf nur auf eine davon zeigen. Eine Note kann es nicht vergeben, auch nicht, wenn der Lebenslauf das verlangt. Es irrt sich manchmal, deshalb bleiben alle Zeilen stehen.",
  modelBrowser: "Qwen3 1.7B in diesem Browser. Lädt einmalig 1,1 GB von Hugging Face und läuft dann auf Ihrem Gerät.",
  modelSlow: "Dieser Browser kann Ihre Grafikkarte nicht nutzen, deshalb kann eine Datei einige Minuten dauern.",
  modelServer: "Eigener Server mit OpenAI-kompatibler Schnittstelle, zum Beispiel llama-server, Ollama oder LM Studio.",
  modelServerMeaning: "Die gefundenen Zeilen werden an diese Adresse geschickt.",
  address: "Adresse",
  modelName: "Modellname",
  start: "Zeilen heraussuchen",
  stop: "Abbrechen",
  loading: "Modell wird geladen …",
  downloading: (percent) => `Modell wird heruntergeladen: ${percent} %`,
  picking: (name) => `Modell liest ${name} …`,
  noAnswer: (address) => `Keine Antwort von ${address}. Läuft der Server, und erlaubt er Anfragen von ${typeof window === "undefined" ? "" : window.location.origin}?`,
  badAddress: "Das ist keine Adresse eines Servers. Ein Beispiel: http://127.0.0.1:8080/v1",
  tooLong: "Das Modell hat zu lange nachgedacht und keine Antwort gegeben. Nehmen Sie ein Modell, das direkt antwortet, oder schalten Sie das Nachdenken am Server aus.",
  unclearPicks: (count) => `${count === 1 ? "Eine Antwort" : `${count} Antworten`} des Modells ${count === 1 ? "war" : "waren"} nicht verwertbar. Dort ist keine Zeile markiert.`,
  noDownload: "Das Modell konnte nicht von huggingface.co geladen werden. Prüfen Sie die Internetverbindung und ob Ihr Netzwerk diese Adresse sperrt.",
  noSpace: "Dieser Browser hat nicht genug Speicherplatz für das Modell frei (1,1 GB). In privaten Fenstern ist oft weniger erlaubt.",
  failed: (message) => `Abgebrochen: ${message}`,
  proof: "Beste Zeile laut Modell",
  noProof: "Keine dieser Zeilen hat das Modell überzeugt.",
};

const en: CheckTexts = {
  drop: "Drop CVs here",
  choose: "Choose files",
  formats: "PDF, HTML or text, up to 25 MB. Save Word files as PDF first.",
  example: "Try it with an example",
  paste: "Paste text instead of a file",
  pasteLabel: "Text or HTML source",
  pasteAction: "Check text",
  pastedName: "Pasted text",
  waiting: "Waiting",
  reading: "Checking …",
  results: "Result",
  clear: "Remove all",
  remove: (name) => `Remove ${name}`,
  crashed: "This file could not be checked.",
  problems: {
    password: "The file is protected with a password. Save it without one and try again.",
    damaged: "The file is damaged and cannot be read.",
    unsupported: "This format is not supported. Save the file as PDF.",
    too_large: "The file is larger than 25 MB.",
    empty: "The file is empty.",
    not_loaded: "A part of the CV Check could not be loaded. Check your internet connection and reload this page.",
  },
  verdicts: {
    orders: { title: "Found text that gives orders to a machine", meaning: "Do not pass this file on to an AI without a look at it." },
    hidden: { title: "Found hidden or barely visible text", meaning: "A machine reads it, a person misses it. This can be on purpose or a design mistake." },
    scan: { title: "Scan with an invisible text layer", meaning: "You see a picture. A machine reads the text behind it. Compare the two yourself." },
    unclear: { title: "No hidden text found, but not everything could be checked", meaning: "What stayed open is listed under “Limits”." },
    clean: { title: "No hidden text found", meaning: "As far as the CV Check can tell, a machine reads the same on the pages as you do. It does not read text in pictures and can miss elaborate tricks." },
  },
  hiddenTitle: (count) => (count === 1 ? "1 passage nobody or hardly anybody sees" : `${count} passages nobody or hardly anybody sees`),
  reasons: {
    no_mark: "Cannot be seen, for example white on white or covered",
    not_rendered: "Is not displayed",
    transparent: "Transparent",
    tiny_font: "Tiny letters",
    low_contrast: "Hardly stands out from the background",
    off_canvas: "Outside the page",
    clipped: "Mostly cut off or covered",
    obfuscated_unicode: "Disguised characters",
    invisible_characters: "Invisible characters",
    replaced: "Software reads something other than what is printed here",
  },
  orders: "Order to a machine",
  openOrdersTitle: "Readable lines that give orders to a machine",
  openOrdersMeaning: "They are not hidden, but often work even better on an AI.",
  sideTitle: (count) => (count === 1 ? "1 more text in the file" : `${count} more texts in the file`),
  sideMeaning: "They are not part of the page, but some programs read them too.",
  places: { Annotation: "Note or form field", Description: "Picture description", "Alternative text": "Picture description", Comment: "Comment in the source" },
  limitsTitle: "Limits of this check",
  limits: {
    scan: "At least one page is a picture with invisible text behind it, as after scanning. Whether the two agree was not checked.",
    pictures: "At least one page is a picture or consists almost only of pictures. The CV Check does not read text in pictures, and neither do many other programs.",
    missing_parts: "A font, a picture or another part of the file could not be read. Compare the readable text below with the file.",
    too_many_pages: "The file is very long. Only the beginning was checked, for PDF files the first 30 pages.",
    protected: "The file is protected. Replacement texts, which software reads instead of the printed text, could not be checked.",
    replacements: "The file gives replacement texts for many single letters or words. Together they could say something other than what is printed.",
    scripts: "The page contains scripts. They were not run, so anything they add later is missing.",
    external_styles: "Part of the design is in a separate file. That was not loaded, so the page can look different here.",
    effects: "Some text stands on a picture, moves, has an effect or could not be drawn here exactly. Whether it is easy to read was not judged.",
    lookalikes: "Some words mix Latin with Cyrillic or Greek letters that look the same. Search words do not match there.",
  },
  readableTitle: "Readable text",
  readableMeaning: "Only what a person sees on the pages. For an AI, this text is a better choice than the file.",
  readableWithOrders: "Only what a person sees on the pages. It contains orders to a machine (see above). Remove those lines before you give the text to an AI.",
  noReadable: "No readable text was found on the pages.",
  copy: "Copy text",
  copied: "Copied",
  copyFailed: "Copying did not work. Select the text by hand.",
  save: "Save report (JSON)",
  open: "View file",
  more: (count) => `Show ${count} more`,
  needsTitle: "Look up your own requirements",
  needsMeaning: "For each requirement, the CV Check shows the readable lines that mention it. It gives no grade. The decision is yours.",
  need: "Requirement",
  needExample: "e.g. leadership",
  words: "Search words",
  wordsExample: "e.g. lead*, manag*, team",
  wordsHint: "Separate them with commas. A star at the end also finds longer words. Without search words, the requirement itself is searched for. The list stays in this browser.",
  addNeed: "Add requirement",
  removeNeed: (row) => `Remove requirement ${row}`,
  found: (count, total) => `${count} of ${total} requirements mentioned`,
  noLine: "No readable line found",
  modelTitle: "Let a language model pick the best line",
  modelMeaning: "Helps when many lines contain a search word. The model sees only these lines, without recognised orders, and may only point at one of them. It cannot give a grade, not even if the CV demands one. It is wrong at times, so all lines stay in the list.",
  modelBrowser: "Qwen3 1.7B in this browser. Downloads 1.1 GB once from Hugging Face, then runs on your device.",
  modelSlow: "This browser cannot use your graphics card, so a file can take a few minutes.",
  modelServer: "Your own server with an OpenAI-compatible interface, for example llama-server, Ollama or LM Studio.",
  modelServerMeaning: "The lines found are sent to this address.",
  address: "Address",
  modelName: "Model name",
  start: "Pick lines",
  stop: "Stop",
  loading: "Loading the model …",
  downloading: (percent) => `Downloading the model: ${percent}%`,
  picking: (name) => `The model is reading ${name} …`,
  noAnswer: (address) => `No answer from ${address}. Is the server running, and does it allow requests from ${typeof window === "undefined" ? "" : window.location.origin}?`,
  badAddress: "This is not the address of a server. An example: http://127.0.0.1:8080/v1",
  tooLong: "The model thought for too long and gave no answer. Use a model that answers directly, or turn off thinking on the server.",
  unclearPicks: (count) => `${count === 1 ? "One answer" : `${count} answers`} of the model could not be used. No line is marked there.`,
  noDownload: "The model could not be downloaded from huggingface.co. Check your internet connection and whether your network blocks this address.",
  noSpace: "This browser does not have enough storage free for the model (1.1 GB). Private windows often allow less.",
  failed: (message) => `Stopped: ${message}`,
  proof: "Best line according to the model",
  noProof: "None of these lines convinced the model.",
};

export const CHECK_TEXTS: Record<CvLocale, CheckTexts> = { de, en };
