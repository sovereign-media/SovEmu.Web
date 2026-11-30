// A screen's side panel, open on a game named in its URL (`?game=`): opening it pushes a history
// entry, so the browser's Back closes it, and coming back to the screen (Back from a game) finds
// it open again. A screen with more than one kind of panel (Home: Continue's `?game=` and the
// details' `?details=`) names them all, and the URL holds one at a time: going from one to
// another replaces the entry, so Back closes the second rather than reopening the first.
//
// The URL changes through the router with `resetScroll: false`: the router sees every history
// change, and would otherwise take this one for a new page and scroll the grid back to the top.

import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { type PanelInUrl, panelFromUrl, urlWithPanel } from "../lib/games";

export function usePanelInUrl<K extends string>(
  keys: readonly K[],
): [panel: PanelInUrl<K> | null, open: (key: K, id: number) => void, close: () => void] {
  const router = useRouter();
  const [panel, setPanel] = useState<PanelInUrl<K> | null>(() => panelFromUrl(location.search, keys));
  /** Changes the URL where the screen stays as it is, scrolled where it was. */
  const go = (href: string, replace: boolean) => router.navigate({ href, replace, resetScroll: false });
  /** Whether this screen pushed the panel's history entry (so closing it goes Back). */
  const pushed = useRef(false);
  // The keys are a constant per screen; the listener reads them without re-subscribing.
  const keysRef = useRef(keys);
  keysRef.current = keys;

  useEffect(() => {
    const onPop = () => {
      pushed.current = false;
      setPanel(panelFromUrl(location.search, keysRef.current));
    };
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);

  /** Opens a panel on a game: a new history entry, or the same one when a panel is already open. */
  const open = (key: K, id: number) => {
    const url = urlWithPanel(location.href, keys, { key, id });
    if (panelFromUrl(location.search, keys) === null) {
      go(url, false);
      pushed.current = true;
    } else {
      go(url, true);
    }
    setPanel({ key, id });
  };
  const close = () => {
    if (panelFromUrl(location.search, keys) === null) return setPanel(null);
    if (pushed.current) {
      history.back(); // popstate closes it
    } else {
      go(urlWithPanel(location.href, keys, null), true);
      setPanel(null);
    }
  };
  return [panel, open, close];
}

const GAME = ["game"] as const;

/** A screen's one panel, on `?game=`. */
export function useGameInUrl(): [openId: number | null, open: (id: number) => void, close: () => void] {
  const [panel, open, close] = usePanelInUrl(GAME);
  return [panel?.id ?? null, (id) => open("game", id), close];
}
