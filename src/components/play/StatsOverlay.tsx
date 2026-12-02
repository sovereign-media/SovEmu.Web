// The stats overlay over the game. It keeps what it shows itself, the rows and the latency
// graph's last minute, fed by the play page's once-a-second sample (`StatsFeed`), so a refresh
// re-renders the overlay alone, not the play page. Its minute starts afresh each time it opens.
import { useEffect, useRef, useState } from "react";
import { LatencyHistory, type LatencyPoint, twoColumns } from "../../lib/latency";
import type { StatItem, StatsFeed } from "../../lib/stats";
import { GRAPH_KEY, LatencyGraph } from "./LatencyGraph";

/** Shown where stats are turned on and on the overlay: they cost a little every second. */
export const STATS_WARNING = "Showing stats can affect game performance.";

type Graph = { points: LatencyPoint[]; max: number; audioMax: number | null };

type StatsOverlayProps = {
  /** The samples, once a second. */
  feed: StatsFeed;
};

/**
 * Latency and stream health over the game, as the Android app's: a panel top left, its rows in
 * two columns (the first filled top to bottom, then the second), a jewel in each graphed line's
 * colour beside its value, above the last minute's graph and the warning.
 */
export function StatsOverlay({ feed }: StatsOverlayProps) {
  const [stats, setStats] = useState<StatItem[]>([]);
  // The graph's last minute, a copy of `history`'s points per sample so React redraws it.
  const [graph, setGraph] = useState<Graph>({ points: [], max: 50, audioMax: null });
  const history = useRef<LatencyHistory | null>(null);
  history.current ??= new LatencyHistory();

  useEffect(() => {
    const h = history.current!;
    return feed.subscribe(({ items, numbers, audioMs }) => {
      setStats(items);
      h.push({
        measured: numbers.input_to_frame_ms ?? NaN,
        estimate: numbers.estimate_ms ?? NaN,
        audio: audioMs ?? NaN,
      });
      setGraph({ points: [...h.points], max: h.scaleMax, audioMax: h.audioScaleMax });
    });
  }, [feed]);

  const value = (item: StatItem) => (
    <dd className="flex items-center justify-end gap-1 text-right whitespace-nowrap tabular-nums">
      {GRAPH_KEY[item.label] && (
        <span aria-hidden className="size-1.5 rounded-full" style={{ background: GRAPH_KEY[item.label] }} />
      )}
      {item.value}
    </dd>
  );
  return (
    <div className="pointer-events-none absolute top-4 left-4 w-max max-w-[calc(100%-2rem)] rounded-lg bg-black/70 px-2 py-1.5 font-mono text-[10px] leading-3">
      <dl className="grid grid-cols-[auto_auto_auto_auto] gap-x-2">
        {twoColumns(stats).map(([left, right]) => (
          <div key={left.label} className="contents">
            <dt className="text-slate-400">{left.label}</dt>
            <div className="contents [&>dd]:pr-3.5">{value(left)}</div>
            {right ? (
              <>
                <dt className="text-slate-400">{right.label}</dt>
                {value(right)}
              </>
            ) : (
              <div className="col-span-2" />
            )}
          </div>
        ))}
      </dl>
      <LatencyGraph points={graph.points} capacity={60} max={graph.max} audioMax={graph.audioMax} />
      <p className="mt-[3px] font-sans text-[9px] leading-[11px] text-slate-400">{STATS_WARNING}</p>
    </div>
  );
}
