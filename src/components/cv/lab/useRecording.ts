import { useEffect, useState } from "react";
import type { Recording } from "../../../lab/recording";

export const RECORDING_URL = `${import.meta.env.BASE_URL}lab/results.json`;

export type RecordingState =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly recording: Recording }
  | { readonly status: "failed" };

let pending: Promise<Recording> | null = null;

function fetchRecording(): Promise<Recording> {
  pending ??= fetch(RECORDING_URL).then((response) => {
    if (!response.ok) throw new Error(`The recording could not be loaded (${response.status}).`);
    return response.json() as Promise<Recording>;
  });
  return pending;
}

export function useRecording(): RecordingState {
  const [state, setState] = useState<RecordingState>({ status: "loading" });
  useEffect(() => {
    let current = true;
    fetchRecording().then(
      (recording) => { if (current) setState({ status: "ready", recording }); },
      () => {
        pending = null;
        if (current) setState({ status: "failed" });
      },
    );
    return () => { current = false; };
  }, []);
  return state;
}
