// Runs the connection test (`lib/connectionTest.ts`) for a screen: one run at a time, its progress
// as it comes, and the run stopped when the screen goes (a partial result is never shown).

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { type ConnectionResult, runConnectionTest, type TestProgress } from "../lib/connectionTest";
import { q, queryClient } from "../lib/data";

export type ConnectionTestState = {
  running: boolean;
  progress: TestProgress | null;
  result: ConnectionResult | null;
  run: () => void;
};

export function useConnectionTest(): ConnectionTestState {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<TestProgress | null>(null);
  const [result, setResult] = useState<ConnectionResult | null>(null);
  const abort = useRef<AbortController | null>(null);

  // Leaving the screen stops a run, and closes its connection.
  useEffect(() => () => abort.current?.abort(), []);

  const run = useCallback(() => {
    if (abort.current) return;
    const controller = new AbortController();
    abort.current = controller;
    setRunning(true);
    setProgress({ phase: "connecting", link: null });
    void (async () => {
      try {
        const iceServers = await queryClient.fetchQuery(q.iceServers());
        const outcome = await runConnectionTest({
          iceServers,
          answer: api.testConnection,
          onProgress: setProgress,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) setResult(outcome);
      } catch (e) {
        if (!controller.signal.aborted) setResult({ ok: false, stage: "answer", reason: (e as Error).message });
      } finally {
        abort.current = null;
        if (!controller.signal.aborted) {
          setRunning(false);
          setProgress(null);
        }
      }
    })();
  }, []);

  return { running, progress, result, run };
}
