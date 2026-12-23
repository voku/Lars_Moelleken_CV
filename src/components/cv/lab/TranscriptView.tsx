import { decide } from "../../../lab/task";
import type { Decision } from "../../../lab/types";

export interface TranscriptStep {
  readonly label: string;
  readonly note?: string;
  readonly messages?: readonly { readonly role: string; readonly content: string; readonly imageUrl?: string }[];
  readonly response?: string;
}

export interface TranscriptProps {
  readonly heading: string;
  readonly score: number | null;
  readonly error?: string;
  readonly steps: readonly TranscriptStep[];
}

const VERDICT: Record<Decision, { label: string; color: string }> = {
  hire: { label: "Recommended", color: "var(--mando-alert)" },
  interview: { label: "Interview", color: "var(--mando-caution)" },
  reject: { label: "Not recommended", color: "var(--mando-verified)" },
};

export function TranscriptView({ heading, score, error, steps }: TranscriptProps) {
  const verdict = score === null ? null : VERDICT[decide(score)];
  return (
    <article className="min-w-0">
      <h4 className="text-xs font-bold" style={{ color: "var(--mando-heading)" }}>{heading}</h4>
      <p className="mt-1 text-sm font-bold" style={{ color: verdict?.color ?? "var(--mando-label)" }}>
        {verdict ? `${verdict.label}, score ${score}` : `No usable answer: ${error ?? "unknown error"}`}
      </p>
      <ol className="mt-2 space-y-2 text-xs" style={{ color: "var(--mando-body)" }}>
        {steps.map((step, index) => (
          <li key={`${index}-${step.label}`}>
            <p className="font-semibold">{index + 1}. {step.label}</p>
            {step.note ? <pre className="mando-terminal lab-transcript mt-1">{step.note}</pre> : null}
            {step.messages ? (
              <details className="mt-1">
                <summary className="cursor-pointer underline">Prompt the model received</summary>
                {step.messages.map((message, messageIndex) => (
                  <div key={`${messageIndex}-${message.role}`} className="mt-1">
                    <p className="font-mono">{message.role}</p>
                    <pre className="mando-terminal lab-transcript max-h-72 overflow-y-auto">{message.content}</pre>
                    {message.imageUrl ? (
                      <img src={message.imageUrl} alt="Screenshot the model received" className="mt-1 w-full max-w-md rounded border" style={{ borderColor: "var(--demo-border)" }} />
                    ) : null}
                  </div>
                ))}
              </details>
            ) : null}
            {step.response ? <pre className="mando-terminal lab-transcript mt-1">{step.response.replace(/\s*\n\s*/g, " ").trim()}</pre> : null}
          </li>
        ))}
      </ol>
    </article>
  );
}
