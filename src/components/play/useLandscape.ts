// The player's side of a phone played on its side (lib/landscape.ts): it lets go of the lock and
// full screen as it closes, and says whether the phone is held upright, for the prompt to turn it.

import { useEffect, useState } from "react";
import { isPhone, pageLandscape, releaseLandscape } from "../../lib/landscape";

const PORTRAIT = "(orientation: portrait)";

/** Whether this is a phone held upright, kept up to date as it turns. */
export function useUprightPhone(): boolean {
  const [upright, setUpright] = useState(() => isPhone(pageLandscape()) && matchMedia(PORTRAIT).matches);
  useEffect(() => {
    const query = matchMedia(PORTRAIT);
    const turned = () => setUpright(isPhone(pageLandscape()) && query.matches);
    query.addEventListener("change", turned);
    return () => {
      query.removeEventListener("change", turned);
      releaseLandscape(pageLandscape());
    };
  }, []);
  return upright;
}
