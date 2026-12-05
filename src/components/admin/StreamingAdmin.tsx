// Streaming: the connection test from this browser (the one every player has on their Account
// page), what the startup encoder test found on this host, then the settings that shape every
// game's stream, as the Configuration page shows them. Read-only: the settings are the environment's.

import { useQuery } from "@tanstack/react-query";
import type { ResultOf } from "gql.tada";
import { CircleCheck, CircleX, Film, Gauge } from "lucide-react";
import { q } from "../../lib/data";
import type { StreamingQuery } from "../../lib/queries";
import { ConnectionTest } from "../ConnectionTest";
import AdminPage, { AdminSection, ErrorNote } from "./AdminPage";
import SettingRow from "./SettingRow";

type ConnectionTestProps = { seconds: number };

/** The players' connection test, run from this browser. */
function ConnectionTestSection({ seconds }: ConnectionTestProps) {
  return (
    <AdminSection
      icon={<Gauge />}
      title="Connection test"
      description={`Connects this browser to a free game port the way a game does, measures the connection, and times a few round trips. The port is held for up to ${seconds} s. Every player can run it from their Account page.`}
    >
      <div className="mt-3">
        <ConnectionTest />
      </div>
    </AdminSection>
  );
}

type EncoderTest = ResultOf<typeof StreamingQuery>["streaming"]["encoderTest"];

const CODEC_NAMES: Record<string, string> = { vp8: "VP8", h264: "H.264", vp9: "VP9", av1: "AV1", h265: "H.265" };

type EncodersProps = { test: EncoderTest };

/** What the startup encoder test found: each encoder as a session runs it, and a frame's cost. */
function Encoders({ test }: EncodersProps) {
  // The sizes come from the encoders that finished; one that failed has no timings of its own.
  const sizes = [...new Set(test.encoders.flatMap((e) => e.timings.map((t) => `${t.width}×${t.height}`)))];
  const seconds = (test.tookMs / 1000).toFixed(1);
  return (
    <AdminSection
      icon={<Film />}
      title="Encoders"
      description={`Every video encoder, run on a moving picture as a game would run it and timed, once, before the server takes a request. This start's test took ${seconds} s of the ${test.budgetMs / 1000} s it may.`}
    >
      {test.note && (
        <p role="alert" className="mt-3 flex items-start gap-2 text-sm text-amber-200">
          <CircleX aria-hidden className="mt-0.5 size-4 shrink-0 text-amber-400" /> The test gave no answer: {test.note}
        </p>
      )}
      {test.encoders.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-slate-400">
              <tr>
                <th className="py-2 pr-4 font-semibold">Encoder</th>
                <th className="py-2 pr-4 font-semibold">Runs on</th>
                {sizes.map((size) => (
                  <th key={size} className="py-2 pr-4 text-right font-semibold">
                    {size}
                  </th>
                ))}
                <th className="py-2 font-semibold">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {test.encoders.map((e) => (
                <tr key={`${e.codec}-${e.encoder}`}>
                  <td className="py-2 pr-4 text-slate-200">
                    {CODEC_NAMES[e.codec] ?? e.codec} <span className="text-slate-400">({e.encoder})</span>
                  </td>
                  <td className="py-2 pr-4 text-slate-300">
                    {e.threads == null ? "The GPU" : `${e.threads} CPU thread${e.threads === 1 ? "" : "s"}`}
                  </td>
                  {sizes.map((size) => {
                    const t = e.timings.find((t) => `${t.width}×${t.height}` === size);
                    return (
                      <td
                        key={size}
                        className="py-2 pr-4 text-right tabular-nums text-slate-200"
                        title={t ? `${t.p95Ms.toFixed(2)} ms at the 95th percentile` : undefined}
                      >
                        {t ? `${t.meanMs.toFixed(2)} ms` : "–"}
                      </td>
                    );
                  })}
                  <td className="py-2">
                    {e.works ? (
                      <span className="flex flex-col gap-0.5">
                        <span className="flex items-center gap-1.5 text-emerald-300">
                          <CircleCheck aria-hidden className="size-4" /> Works
                        </span>
                        {/* Works, but ran out of time at its largest size: not sent at that size. */}
                        {e.error && <span className="text-xs text-amber-200">{e.error}</span>}
                      </span>
                    ) : (
                      <span className="flex items-start gap-1.5 text-amber-200">
                        <CircleX aria-hidden className="mt-0.5 size-4 shrink-0 text-amber-400" />{" "}
                        {e.error ?? "Does not work"}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-slate-400">
            Milliseconds a frame, on average: colour conversion, any upload to the GPU, and the encode.
          </p>
        </div>
      )}
    </AdminSection>
  );
}

function Streaming() {
  const streaming = useQuery(q.streaming());
  const s = streaming.data;
  return (
    <>
      <ErrorNote error={streaming.error} />
      {s && (
        <>
          <ConnectionTestSection seconds={s.testSeconds} />
          <Encoders test={s.encoderTest} />
          <AdminSection title="Settings">
            <ul className="mt-1 divide-y divide-white/5">
              {s.settings.map((setting) => (
                <SettingRow key={setting.name} setting={setting} />
              ))}
            </ul>
          </AdminSection>
        </>
      )}
    </>
  );
}

export default function StreamingAdmin() {
  return (
    <AdminPage>
      <Streaming />
    </AdminPage>
  );
}
