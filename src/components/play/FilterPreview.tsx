// The display filter page's preview: the paused game, drawn with the filter under the selection
// before it is chosen, as the Android app's. It shows the middle of the picture at the size the
// game is drawn on screen, so scanlines, a CRT's mask and an LCD's grid look as they will; a
// picture shrunk to fit would hide them.
import { useEffect, useRef } from "react";
import { type FilterMode, VideoFilter } from "../../lib/filter";

type Props = {
  /** The game's video element, paused: its frame is what is drawn. */
  video: HTMLVideoElement;
  mode: FilterMode;
  /** The size, in CSS pixels, the game's picture is drawn at on screen. */
  drawn: { width: number; height: number };
};

export function FilterPreview({ video, mode, drawn }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const filter = useRef<VideoFilter | null>(null);
  useEffect(() => {
    if (!canvas.current) return;
    filter.current = new VideoFilter(video, canvas.current, true);
    return () => {
      filter.current = null;
    };
  }, [video]);
  const { width, height } = drawn;
  useEffect(() => {
    const f = filter.current;
    if (!f) return;
    f.setDrawnSize({ width, height });
    f.setMode(mode);
    f.drawNow();
  }, [mode, width, height]);
  return (
    <div className="aspect-[4/3] w-full overflow-hidden rounded-[10px] border border-edge bg-black">
      <canvas ref={canvas} aria-hidden className="size-full" />
    </div>
  );
}

/**
 * The size, in CSS pixels, of the picture in a video element: the element's box, or the part of
 * it the picture fills when it keeps its own shape (`contain`).
 */
export function pictureSize(video: HTMLVideoElement, contain: boolean): { width: number; height: number } {
  const { clientWidth: w, clientHeight: h, videoWidth: vw, videoHeight: vh } = video;
  if (!contain || !vw || !vh || !w || !h) return { width: w, height: h };
  const scale = Math.min(w / vw, h / vh);
  return { width: vw * scale, height: vh * scale };
}
