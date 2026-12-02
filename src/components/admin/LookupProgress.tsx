// What the server is fetching now: the running (or last) lookup, each system's share of it, what
// each source answered and its quota, the downloads that follow, and the games just looked up.

import { CircleCheck, CircleDashed, CircleX, TriangleAlert } from "lucide-react";
import type { MetadataStatus } from "../../lib/api";
import {
  accountText,
  artworkText,
  failureText,
  progressText,
  quotaPercent,
  quotaText,
  recentText,
  workingText,
} from "../../lib/lookup";
import { Progress } from "../ui/primitives";

type Props = { metadata: MetadataStatus };

export function LookupProgress({ metadata }: Props) {
  const metaPct = metadata.total ? (100 * metadata.done) / metadata.total : 0;
  const art = metadata.artwork;
  const artPct = art.total ? (100 * art.done) / art.total : 0;
  const artText = artworkText(art);
  const working = workingText(metadata);
  const progress = progressText(metadata);
  return (
    <>
      {(metadata.running || progress) && (
        <>
          <Progress className="mt-4" value={metaPct} color="#10b981" label="Lookup" />
          <p className="mt-2 text-sm text-slate-300">{progress}</p>
        </>
      )}
      {working.length > 0 && (
        <ul className="mt-1 grid gap-0.5 text-sm text-slate-400" aria-label="Looking up now">
          {working.map((w) => (
            <li key={w}>Now: {w}</li>
          ))}
        </ul>
      )}

      {metadata.running && metadata.systems.length > 1 && (
        <div className="mt-4 grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {metadata.systems.map((sys) => (
            <div key={sys.system} className="text-sm">
              <div className="flex justify-between text-slate-400">
                <span>{sys.system}</span>
                <span>
                  {sys.done.toLocaleString()} / {sys.total.toLocaleString()}
                </span>
              </div>
              <Progress
                className="mt-1"
                value={sys.total ? (100 * sys.done) / sys.total : 0}
                color="#10b981"
                label={`${sys.system} lookup`}
              />
            </div>
          ))}
        </div>
      )}

      {metadata.done > 0 && metadata.providers.length > 0 && (
        <table className="mt-4 w-full text-left text-sm">
          <thead className="text-slate-400">
            <tr>
              <th className="py-1 font-normal">Source</th>
              <th className="py-1 font-normal">Asked</th>
              <th className="py-1 font-normal">Found</th>
              <th className="py-1 font-normal">Not found</th>
              <th className="py-1 font-normal">Errors</th>
              <th className="py-1 font-normal">Quota</th>
            </tr>
          </thead>
          <tbody>
            {metadata.providers.map((p) => {
              const pct = quotaPercent(p);
              return (
                <tr key={p.id} className="border-t border-white/5">
                  <td className="py-1">
                    {p.name}
                    {p.account && <div className="text-xs text-slate-400">{accountText(p)}</div>}
                  </td>
                  <td className="py-1">{p.asked.toLocaleString()}</td>
                  <td className="py-1">{p.found.toLocaleString()}</td>
                  <td className="py-1">{p.notFound.toLocaleString()}</td>
                  <td className="py-1">{p.errors.toLocaleString()}</td>
                  <td className="py-1">
                    {quotaText(p)}
                    {pct !== null && (
                      <Progress
                        className="mt-1 max-w-48"
                        value={pct}
                        color={pct > 90 ? "#f59e0b" : "#0ea5e9"}
                        label={`${p.name} quota`}
                      />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {art.total > 0 && (
        <>
          <Progress className="mt-4" value={artPct} color="#0ea5e9" label="Artwork and videos" />
          <p className="mt-2 text-sm text-slate-300">{artText.summary}</p>
          {artText.kinds.length > 0 && (
            <ul aria-label="Each kind" className="mt-1 grid gap-0.5 text-sm text-slate-400">
              {artText.kinds.map((k) => (
                <li key={k}>{k}</li>
              ))}
            </ul>
          )}
          {art.failures.length > 0 && (
            <ul aria-label="Why downloads failed" className="mt-2 grid gap-1 text-sm text-amber-300">
              {art.failures.map((f) => (
                <li key={`${f.kind}${f.reason}`} className="flex items-start gap-2">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {failureText(f)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {metadata.recent.length > 0 && (
        <>
          <h3 className="mt-4 text-sm font-semibold">Just looked up</h3>
          <ul className="mt-1 grid gap-1 text-sm" aria-label="Games just looked up">
            {metadata.recent.map((r) => (
              <li key={`${r.gameId}-${r.outcome}`} className="flex items-start gap-2">
                {r.outcome === "FOUND" ? (
                  <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-400" />
                ) : r.outcome === "NOT_FOUND" ? (
                  <CircleDashed className="mt-0.5 size-4 shrink-0 text-slate-400" />
                ) : (
                  <CircleX className="mt-0.5 size-4 shrink-0 text-amber-300" />
                )}
                <span>
                  {r.title} <span className="text-slate-400">({r.system})</span>{" "}
                  <span className="text-slate-400">· {recentText(metadata, r)}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {!metadata.running && !metadata.done && art.total === 0 && (
        <p className="mt-3 text-sm text-slate-400">Nothing has been fetched since the server started.</p>
      )}
    </>
  );
}
