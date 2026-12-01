// A save's screenshot. The server keeps the core's frame as it drew it (256×224 for a SNES,
// 512×240 for some PlayStation screens), so it is stretched here to the shape the player shows
// the game at (`SaveSlot.screenshotAspect`), unsmoothed, and sits whole on black in a box of
// another shape.
import { fitWithin } from "../../lib/home";
import { cn } from "./cn";

type SaveShotProps = {
  url: string;
  /** The shape the player shows it at, width over height; 4:3 when not known. */
  aspect: number | null | undefined;
  /** The shape of the box it fills (`aspect` when the box takes the shot's shape). */
  box?: number;
  className?: string;
};

export function SaveShot({ url, aspect, box, className }: SaveShotProps) {
  const shape = aspect && aspect > 0 ? aspect : 4 / 3;
  const fit = fitWithin(shape, box ?? shape);
  return (
    <span className={cn("absolute inset-0 grid place-items-center bg-black", className)}>
      <img
        src={url}
        alt=""
        loading="lazy"
        className="pixelated block"
        style={{ width: `${fit.width * 100}%`, height: `${fit.height * 100}%` }}
      />
    </span>
  );
}
