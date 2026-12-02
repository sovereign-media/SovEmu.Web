// The Library page's problems in words: duplicates, games missing a disc, and files no system
// plays, and their counts summed. (What games lack in information, artwork and videos is the Game
// information page's.) No React, so Vitest can check them.

import type { AttentionCount, AttentionItem, AttentionKind } from "./api";

/** The library's problems: the kinds the Library page lists. */
export type ProblemKind = Extract<AttentionKind, "DUPLICATE" | "MISSING_PARTS" | "UNRECOGNISED">;

/** Each kind's tab label and what it means, in the order the tabs show. */
export const KINDS: { value: ProblemKind; label: string; help: string }[] = [
  {
    value: "DUPLICATE",
    label: "Duplicates",
    help: "The same title with the same tags in two or more files of a system.",
  },
  { value: "MISSING_PARTS", label: "Missing discs", help: "Games of several discs or sides with one missing." },
  {
    value: "UNRECOGNISED",
    label: "Not games",
    help: "Files in the library the last scan could not place: no system plays them where they are.",
  },
];

const isProblem = (kind: AttentionKind): kind is ProblemKind => KINDS.some((k) => k.value === kind);

/** The kinds' totals, and one kind's count per system (empty: a folder no system uses). */
export function tally(counts: AttentionCount[], kind: ProblemKind) {
  const totals = Object.fromEntries(KINDS.map((k) => [k.value, 0])) as Record<ProblemKind, number>;
  for (const c of counts) if (isProblem(c.kind)) totals[c.kind] += c.count;
  const systems = counts.filter((c) => c.kind === kind).map((c) => ({ system: c.system, count: c.count }));
  return { totals, systems };
}

/** An item's name: the game's title, else (a file) its name. */
export function itemName(item: AttentionItem): string {
  return item.title || item.path.slice(item.path.lastIndexOf("/") + 1);
}

/** An item's detail, in words. */
export function detailText(kind: ProblemKind, item: AttentionItem): string {
  switch (kind) {
    case "DUPLICATE":
      return item.detail ? `Tags: ${item.detail}` : "No tags";
    case "MISSING_PARTS":
      return `Missing ${item.detail}`;
    default:
      return item.detail;
  }
}

/** The kind a URL's `kind` names, else the first. */
export function kindFrom(value: string | null): ProblemKind {
  return KINDS.find((k) => k.value === value)?.value ?? KINDS[0].value;
}
