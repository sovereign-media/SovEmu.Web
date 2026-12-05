// The connection test, on the Account screen for every player and on the admin's Streaming page:
// the button, how a run is getting on, then the speed the server measured, the round trip and
// jitter, the Network rows worded as the stats overlay's, and the server's verdict as it words it
// (SovEmu#395). The Android and Apple TV apps show the same.

import { CircleAlert, CircleCheck, Gauge, Info, LoaderCircle, TriangleAlert } from "lucide-react";
import { type ConnectionResult, reportRows, type TestProgress, type TestReport } from "../lib/connectionTest";
import { rateLabel } from "../lib/link";
import { Button } from "./ui/button";
import { cn } from "./ui/cn";
import { useConnectionTest } from "./useConnectionTest";

export function ConnectionTest() {
  const test = useConnectionTest();
  return (
    <div className="flex flex-col gap-3">
      {!test.result && !test.running && (
        <p className="text-sm text-slate-400">Measures how a game's stream reaches this device from the server.</p>
      )}
      {test.running && test.progress && <Running progress={test.progress} />}
      {!test.running && test.result && <Outcome result={test.result} />}
      <div>
        <Button onClick={test.run} disabled={test.running}>
          {test.running ? <LoaderCircle className="animate-spin" /> : <Gauge />}
          {test.result ? "Test again" : "Test connection"}
        </Button>
      </div>
    </div>
  );
}

type RunningProps = { progress: TestProgress };

/** The phase, and while the server measures, its estimate so far. */
function Running({ progress }: RunningProps) {
  const estimate = progress.link?.estimateKbps ?? 0;
  const line =
    progress.phase === "connecting"
      ? "Connecting to a game port…"
      : `Measuring the connection…${estimate ? ` ${rateLabel(estimate)}` : ""}`;
  return (
    <p role="status" className="text-sm text-slate-300">
      {line}
    </p>
  );
}

type OutcomeProps = { result: ConnectionResult };

function Outcome({ result }: OutcomeProps) {
  if (!result.ok) {
    return (
      <p role="alert" className="flex items-start gap-2 text-sm text-amber-200">
        <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-amber-400" /> {result.reason}
      </p>
    );
  }
  return <Report report={result.report} />;
}

type ReportProps = { report: TestReport };

function Report({ report }: ReportProps) {
  return (
    <div className="flex flex-col gap-3">
      {report.verdict && <Verdict level={report.verdict.level} line={report.verdict.line} />}
      <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-1 text-sm">
        {reportRows(report).map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-slate-400">{label}</dt>
            <dd className="text-white">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const LEVELS: Record<string, { icon: typeof Info; tone: string }> = {
  good: { icon: CircleCheck, tone: "text-emerald-400" },
  limited: { icon: TriangleAlert, tone: "text-amber-400" },
  slow: { icon: CircleAlert, tone: "text-red-400" },
};

type VerdictProps = { level: string; line: string };

/** The server's sentence, as it words it; its level picks the icon, and a level this client does not know the neutral one. */
function Verdict({ level, line }: VerdictProps) {
  const { icon: Icon, tone } = LEVELS[level] ?? { icon: Info, tone: "text-slate-400" };
  return (
    <p className="flex items-start gap-3 rounded-lg bg-white/5 p-3 text-sm text-white">
      <Icon aria-hidden className={cn("mt-0.5 size-5 shrink-0", tone)} /> {line}
    </p>
  );
}
