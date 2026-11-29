// The stats panel's live latency graph, as the Android app's (Player.kt's LatencyGraph): the last
// minute of measured button→frame (solid, the accent), the estimate (thin, slate) on one scale,
// and sound's delay (thin, amber) on a scale of its own, its marks beside the first's on the same
// two gridlines. Each line's colour is the jewel beside its value in the rows above, so there is
// no legend. The lines stretch to the panel's width (a 100×100 box, non-scaling strokes); the
// labels are text at its real size.

import type { LatencyPoint } from "../../lib/latency";

/** The share of the width left for the latest value on the right. */
const PLOT = 86;

/** The lines' colours, by the stats row each draws: the panel's jewels use the same. */
export const GRAPH_KEY: Record<string, string> = {
  "Measured button→frame": "#4169e1",
  "Estimated button→pixel": "#94a3b8",
  "Audio delay": "#fde68a",
};

function path(points: LatencyPoint[], value: (p: LatencyPoint) => number, capacity: number, max: number): string {
  const step = PLOT / Math.max(1, capacity - 1);
  const start = capacity - points.length;
  let d = "";
  let pen = false;
  points.forEach((p, i) => {
    const v = value(p);
    if (!Number.isFinite(v)) {
      pen = false;
      return;
    }
    const x = (start + i) * step;
    const y = 100 - (Math.min(v, max) / max) * 100;
    d += `${pen ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`;
    pen = true;
  });
  return d;
}

type LatencyGraphProps = { points: LatencyPoint[]; capacity: number; max: number; audioMax: number | null };

export function LatencyGraph({ points, capacity, max, audioMax }: LatencyGraphProps) {
  const last = points[points.length - 1]?.measured;
  const latest = last !== undefined && Number.isFinite(last) ? last : undefined;
  const top = (v: number) => `${100 - (Math.min(v, max) / max) * 100}%`;
  return (
    <div
      className="relative mt-1.5 h-12"
      role="img"
      aria-label={`Latency over the last minute${latest !== undefined ? `, now ${Math.round(latest)} ms measured` : ""}`}
    >
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 size-full overflow-visible"
        aria-hidden="true"
      >
        {[max / 2, max].map((g) => (
          <line
            key={g}
            x1={0}
            x2={PLOT}
            y1={100 - (g / max) * 100}
            y2={100 - (g / max) * 100}
            className="stroke-edge"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {audioMax !== null && (
          <path
            d={path(points, (p) => p.audio ?? NaN, capacity, audioMax)}
            fill="none"
            stroke={GRAPH_KEY["Audio delay"]}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        )}
        <path
          d={path(points, (p) => p.estimate, capacity, max)}
          fill="none"
          stroke={GRAPH_KEY["Estimated button→pixel"]}
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={path(points, (p) => p.measured, capacity, max)}
          fill="none"
          stroke={GRAPH_KEY["Measured button→frame"]}
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {[1, 0.5].map((share) => (
        <span
          key={share}
          className="absolute left-0 flex gap-1 font-mono text-[9px] leading-none"
          style={{ top: top(max * share) }}
        >
          <span className="text-slate-500">{Math.round(max * share)}</span>
          {audioMax !== null && <span className="text-amber-200">{Math.round(audioMax * share)}</span>}
        </span>
      ))}
      {latest !== undefined && (
        <span
          className="absolute right-0 -translate-y-1/2 font-mono text-[10px] leading-none font-semibold text-accent tabular-nums"
          style={{ top: top(latest) }}
        >
          {Math.round(latest)} ms
        </span>
      )}
    </div>
  );
}
