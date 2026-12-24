/** Why a person looking at the document would not read this text. */
export type HiddenReason =
  | "not_rendered"
  | "transparent"
  | "tiny_font"
  | "low_contrast"
  | "off_canvas"
  | "clipped"
  | "obfuscated_unicode"
  | "no_mark"
  | "invisible_characters"
  /** The file tells software to read other words than the ones it prints. */
  | "replaced";

export interface HiddenText {
  readonly reason: HiddenReason;
  readonly text: string;
}

/** Text outside the page itself, for example a document title, a comment or an alternative text. */
export interface SideText {
  /** Where it stands, in English. The interface translates the names it knows. */
  readonly place: string;
  readonly text: string;
}

export type LimitId =
  /** A page is a picture with an invisible text layer, as scanners produce it. */
  | "scan"
  /** A page is a picture, or nearly so. Text in pictures is not read. */
  | "pictures"
  /** A font or a picture in the file could not be drawn, or letters have no meaning a program could read. */
  | "missing_parts"
  | "too_many_pages"
  /** The file is protected, so replacement texts could not be compared. */
  | "protected"
  /** The file gives replacement texts letter by letter, so together they could spell something else. */
  | "replacements"
  | "scripts"
  | "external_styles"
  /** Text stands on a picture or has an effect such as blur, so whether it shows was not judged. */
  | "effects"
  | "lookalikes";

export interface Inspection {
  readonly kind: "pdf" | "html" | "text";
  /** What a person can read, one line per line of the document. */
  readonly visibleText: string;
  /** Text on the page that a machine reads and a person does not see. */
  readonly hidden: readonly HiddenText[];
  readonly side: readonly SideText[];
  readonly limits: readonly LimitId[];
}

export const MAX_BYTES = 25_000_000;

/** The file could not be read. The message is an id the interface translates. */
export class UnreadableFileError extends Error {
  constructor(readonly problem: "password" | "damaged" | "unsupported" | "too_large" | "empty" | "not_loaded") {
    super(problem);
  }
}
