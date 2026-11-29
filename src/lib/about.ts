// The admin About page's words. No React, so Vitest can check them.

import type { About } from "./api";

/** "0.1.0 · a1b2c3d · built 22 Nov 2026", or "0.1.0 · local build". */
export function buildText(b: Pick<About["buildInfo"], "version" | "revision" | "built">): string {
  if (!b.revision) return `${b.version} · local build`;
  const parts = [b.version, b.revision.slice(0, 7)];
  if (b.built) {
    const date = new Date(b.built);
    if (!Number.isNaN(date.getTime()))
      parts.push(`built ${date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`);
  }
  return parts.join(" · ");
}

/**
 * The web client's own build, which is released apart from the server: "v0.1.0", "bleeding ·
 * a1b2c3d" (the rolling build of main), or "local build" for one built by hand.
 */
export function webBuildText(version: string): string {
  if (!version) return "local build";
  const bleeding = /^bleeding@([0-9a-f]+)$/.exec(version);
  return bleeding ? `bleeding · ${bleeding[1].slice(0, 7)}` : version;
}

/**
 * Whether this page is a different build of the web client from the one the server serves now: a
 * page left open across an upgrade, which reloading brings up to date. Both sides name a build the
 * same way (`v0.1.0`, `bleeding@<commit>`). Unknown on either side (a page built by hand, a server
 * run from a checkout) is never stale.
 */
export function pageIsStale(page: string, served: string | null | undefined): boolean {
  return Boolean(page && served && page !== served);
}

/** A commit, shortened to its first 12 characters. */
export function shortCommit(commit: string): string {
  return commit.slice(0, 12);
}
