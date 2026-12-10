// What every page's island sits in: the background, and Radix's tooltip and toast providers.
import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { Smartphone, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { appLink, onAndroid } from "../lib/appLink";
import { reportUncaughtErrors } from "../lib/clientEvents";
import { q } from "../lib/data";
import { Button } from "./ui/button";
import { TooltipProvider } from "./ui/primitives";
import { Toasts } from "./ui/toast";

// Every page has a shell, so every page reports its uncaught errors.
reportUncaughtErrors();

type ShellProps = { children: ReactNode };

export default function Shell({ children }: ShellProps) {
  // The server's background (the admin's choice), once signed in: the sign-in screen has the
  // surface colour alone, as asking signed out would send it to sign in.
  const signedIn = !!useQuery(q.viewer()).data?.user;
  const background = useQuery({ ...q.background(), enabled: signedIn }).data ?? null;
  return (
    <TooltipProvider>
      <SkipToContent />
      {/* Behind every screen; a screen that fills itself (the player) covers it. */}
      {background && (
        <div
          aria-hidden="true"
          data-background={background.id}
          className="pointer-events-none fixed inset-0 -z-10 bg-cover bg-center"
          style={{ backgroundImage: `url("${background.url}")` }}
        />
      )}
      <Toasts>{children}</Toasts>
      {signedIn && <OpenInApp />}
    </TooltipProvider>
  );
}

/**
 * The first stop for the Tab key: past the navigation to the screen itself (its `<main>`), shown
 * only while it has the focus.
 */
function SkipToContent() {
  const skip = () => {
    const main = document.querySelector<HTMLElement>("main");
    if (!main) return;
    if (!main.hasAttribute("tabindex")) main.tabIndex = -1;
    main.focus();
  };
  return (
    <button
      type="button"
      onClick={skip}
      className="sr-only cursor-pointer focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[200] focus:rounded-lg focus:bg-accent focus:px-4 focus:py-2 focus:font-semibold focus:text-white"
    >
      Skip to content
    </button>
  );
}

/** Where the pill's "no thanks" is kept: for the rest of this visit, not for good. */
const DISMISSED = "sovemu.openInApp.dismissed";

/**
 * On an Android browser, a pill that opens this screen in the app (`sovemu://`, `lib/appLink.ts`):
 * on Home, a system, Search, or a game's panel on one of them. Dismissed, it stays away for the
 * visit.
 */
function OpenInApp() {
  const href = useRouterState({ select: (s) => s.location.href });
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem(DISMISSED) === "1");
  const link = onAndroid() ? appLink(new URL(href, location.origin).href) : null;
  if (!link || dismissed) return null;
  const dismiss = () => {
    sessionStorage.setItem(DISMISSED, "1");
    setDismissed(true);
  };
  return (
    <div className="fixed inset-x-0 bottom-20 z-40 flex justify-center px-4">
      <div className="flex items-center gap-1 rounded-full border border-edge bg-slate-950/90 p-1 shadow-lg backdrop-blur">
        <Button asChild size="sm" className="rounded-full">
          <a href={link}>
            <Smartphone />
            Open in the app
          </a>
        </Button>
        <Button variant="ghost" size="sm" className="rounded-full" aria-label="Stay in the browser" onClick={dismiss}>
          <X />
        </Button>
      </div>
    </div>
  );
}
