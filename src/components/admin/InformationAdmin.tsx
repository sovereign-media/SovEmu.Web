// Game information: where each game's information, box art, screenshot, logo and video stand,
// and the two ways they are fetched, each for one system or all: lookups (asking the sources about
// games) and downloads (fetching the media lookups found, which spends no lookup). The sources say
// who they sign in as and whether they are asked now; each system's row has its counts and its
// actions; what is being fetched shows live; and every failed lookup or download is listed, to
// be tried again. The problems' filters are kept in the URL.

import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Activity,
  CircleAlert,
  CloudDownload,
  Database,
  ImageDown,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  Search,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import {
  api,
  type FailureStep,
  type GameInformation,
  type InformationSource,
  type MediaKind,
  type SystemInformation,
} from "../../lib/api";
import { invalidate, q } from "../../lib/data";
import {
  failureTries,
  failureWhat,
  informationCell,
  MEDIA_KINDS,
  mediaCell,
  mediaHeading,
  sourceAccountText,
  sourceLimitsText,
  sourceQuotaPercent,
  sourceStateText,
} from "../../lib/information";
import { artworkName } from "../../lib/lookup";
import { scrollMotion } from "../../lib/motion";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import {
  Confirm,
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
  Pill,
  Progress,
  Segmented,
  Select,
} from "../ui/primitives";
import { useToast } from "../ui/toast";
import AdminPage, { AdminSection, ErrorNote } from "./AdminPage";
import { LookupProgress } from "./LookupProgress";

/** An action that uses the daily quota or fetches everything again: asked about first. */
type Pending = { title: string; description: string; action: string; run: () => void };

/** The page's actions, each for one system (`system`) or all (null), with a notice and a refresh. */
function useActions() {
  const toast = useToast();
  const act = useMutation({
    mutationFn: ({ run }: { run: () => Promise<unknown>; done: (result: unknown) => string }) => run(),
    onSuccess: (result, { done }) => toast(done(result)),
    onSettled: () => setTimeout(() => invalidate(["admin", "status"], ["admin", "information"]), 300),
  });
  const run = (op: () => Promise<unknown>, done: (result: unknown) => string) => act.mutate({ run: op, done });
  const count = (r: unknown) => (typeof r === "number" ? r.toLocaleString("en-US") : "0");
  return {
    error: act.error,
    lookUpInformation: (system: string | null, all: boolean) =>
      run(
        () => api.lookUpInformation(system, all ? "ALL" : "MISSING"),
        () => "Looking up game information",
      ),
    lookUpMedia: (system: string | null, kinds: MediaKind[]) =>
      run(
        () => api.lookUpMedia(system, kinds, "MISSING"),
        () => `Looking up ${kinds.length === 1 ? artworkName(kinds[0]) : "artwork and videos"}`,
      ),
    download: (system: string | null, scope: "MISSING" | "FAILED" | "ALL") =>
      run(
        () => api.downloadMedia(system, [], scope),
        (r) => `${count(r)} queued to download`,
      ),
    retry: (system: string | null, step: FailureStep | null, kind: MediaKind | null, gameIds: number[] = []) =>
      run(
        () => api.retryFailures(system, step, kind, gameIds),
        (r) => `${count(r)} tried again`,
      ),
  };
}

type Actions = ReturnType<typeof useActions>;

function stateTone(s: InformationSource) {
  return s.state === "READY" ? "good" : s.state === "PAUSED" ? "warn" : "bad";
}

function Sources({ info }: { info: GameInformation }) {
  return (
    <AdminSection
      title="Sources"
      icon={<Database />}
      description="Asked in this order (SovEmu__Metadata__Sources). A source keeps to its account's limits, tries again what fails for a moment, and pauses when it keeps failing."
    >
      <ul className="mt-4 grid gap-4 sm:grid-cols-2">
        {info.sources.map((s) => {
          const pct = sourceQuotaPercent(s);
          return (
            <li key={s.id} className="rounded-lg border border-white/10 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">{s.name}</p>
                <Pill tone={stateTone(s)}>
                  {s.state === "READY" ? "Ready" : s.state === "PAUSED" ? "Paused" : "Stopped"}
                </Pill>
              </div>
              <p className={cn("mt-1 text-sm", s.hasAccounts && !s.user ? "text-amber-300" : "text-slate-300")}>
                {sourceAccountText(s)}
              </p>
              {s.state !== "READY" && <p className="mt-1 text-sm text-amber-300">{sourceStateText(s)}</p>}
              <p className="mt-1 text-xs text-slate-400">{sourceLimitsText(s)}</p>
              {pct !== null && (
                <Progress
                  className="mt-2"
                  value={pct}
                  color={pct > 90 ? "#f59e0b" : "#0ea5e9"}
                  label={`${s.name} requests today`}
                />
              )}
            </li>
          );
        })}
      </ul>
      {info.notes.length > 0 && (
        <ul className="mt-3 grid gap-1 text-sm text-amber-300">
          {info.notes.map((n) => (
            <li key={n} className="flex items-start gap-2">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {n}
            </li>
          ))}
        </ul>
      )}
    </AdminSection>
  );
}

type RowActionsProps = {
  row: SystemInformation;
  actions: Actions;
  lookingUp: boolean;
  confirm: (p: Pending) => void;
};

/** One system's (or every system's) actions. */
function RowActions({ row, actions, lookingUp, confirm }: RowActionsProps) {
  const system = row.system;
  const where = system === null ? "every system" : row.name;
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Actions for ${row.name}`}>
          <MoreHorizontal />
        </Button>
      </MenuTrigger>
      <MenuContent>
        <MenuLabel>Look up (uses ScreenScraper's quota)</MenuLabel>
        <MenuItem disabled={lookingUp} onSelect={() => actions.lookUpInformation(system, false)}>
          <Search /> Missing information
        </MenuItem>
        <MenuItem disabled={lookingUp} onSelect={() => actions.lookUpMedia(system, [])}>
          <ImageDown /> Missing artwork and videos
        </MenuItem>
        {MEDIA_KINDS.map((kind) => (
          <MenuItem key={kind} disabled={lookingUp} onSelect={() => actions.lookUpMedia(system, [kind])}>
            <ImageDown /> Missing {artworkName(kind)} only
          </MenuItem>
        ))}
        <MenuItem
          disabled={lookingUp}
          onSelect={() =>
            confirm({
              title: `Look up every game of ${where} again?`,
              description:
                "Every game is asked about again, its information and where its media are, which uses ScreenScraper's daily quota. Nothing a game has is cleared when a source no longer knows it.",
              action: "Look them all up",
              run: () => actions.lookUpInformation(system, true),
            })
          }
        >
          <RefreshCw /> Every game again…
        </MenuItem>
        <MenuSeparator />
        <MenuLabel>Download (no lookup)</MenuLabel>
        <MenuItem onSelect={() => actions.download(system, "MISSING")}>
          <CloudDownload /> What is waiting
        </MenuItem>
        <MenuItem onSelect={() => actions.download(system, "FAILED")}>
          <RotateCcw /> What failed or gave up
        </MenuItem>
        <MenuItem
          onSelect={() =>
            confirm({
              title: `Download every file of ${where} again?`,
              description:
                "Every box art, screenshot, logo and video found is fetched again from its source, replacing what was downloaded.",
              action: "Download them all",
              run: () => actions.download(system, "ALL"),
            })
          }
        >
          <RefreshCw /> Everything again…
        </MenuItem>
        <MenuSeparator />
        <MenuItem disabled={row.lookupsFailed === 0} onSelect={() => actions.retry(system, "LOOKUP", null)}>
          <RotateCcw /> Retry failed lookups
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

type SystemsProps = {
  info: GameInformation;
  actions: Actions;
  lookingUp: boolean;
  confirm: (p: Pending) => void;
  showProblems: (system: string | null) => void;
};

function Systems({ info, actions, lookingUp, confirm, showProblems }: SystemsProps) {
  const kinds = MEDIA_KINDS.filter((k) => k !== "VIDEO" || info.videos);
  const rows = [info.all, ...info.systems];
  return (
    <AdminSection
      title="Systems"
      icon={<Activity />}
      description="What each system's games have. Hover a number for the rest; a row's menu looks up or downloads for that system alone."
    >
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-slate-400">
            <tr>
              <th className="py-1 pr-3 font-normal">System</th>
              <th className="py-1 pr-3 font-normal">Information</th>
              {kinds.map((k) => (
                <th key={k} className="py-1 pr-3 font-normal">
                  {mediaHeading(k)}
                </th>
              ))}
              <th className="py-1 pr-3 font-normal">Errors</th>
              <th className="py-1 font-normal">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const information = informationCell(row);
              return (
                <tr
                  key={row.system ?? "all"}
                  className={cn("border-t border-white/5", row.system === null && "font-semibold")}
                >
                  <td className="py-1.5 pr-3">{row.name}</td>
                  <td className="py-1.5 pr-3" title={information.detail}>
                    {information.text}
                  </td>
                  {kinds.map((k) => {
                    const counts = row.media.find((m) => m.kind === k);
                    if (!counts) return <td key={k} />;
                    const cell = mediaCell(row.games, counts);
                    return (
                      <td key={k} className="py-1.5 pr-3" title={cell.detail}>
                        {cell.text}
                        {cell.failed > 0 && <span className="ml-1 text-amber-300">({cell.failed} failed)</span>}
                      </td>
                    );
                  })}
                  <td className="py-1.5 pr-3">
                    {row.errors > 0 ? (
                      <button
                        type="button"
                        className="text-amber-300 underline-offset-2 hover:underline"
                        onClick={() => showProblems(row.system)}
                      >
                        {row.errors.toLocaleString("en-US")}
                      </button>
                    ) : (
                      <span className="text-slate-500">0</span>
                    )}
                  </td>
                  <td className="py-1 text-right">
                    <RowActions row={row} actions={actions} lookingUp={lookingUp} confirm={confirm} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ErrorNote error={actions.error} />
    </AdminSection>
  );
}

const STEPS: { value: FailureStep | "ANY"; label: string }[] = [
  { value: "ANY", label: "All" },
  { value: "LOOKUP", label: "Lookups" },
  { value: "DOWNLOAD", label: "Downloads" },
];

type ProblemsProps = {
  info: GameInformation;
  actions: Actions;
  system: string | null;
  step: FailureStep | null;
  kind: MediaKind | null;
  choose: (system: string | null, step: FailureStep | null, kind: MediaKind | null) => void;
};

function Problems({ info, actions, system, step, kind, choose }: ProblemsProps) {
  const failures = useQuery({ ...q.informationFailures(system, step, kind), refetchInterval: 10_000 });
  const sourceName = (id: string) => info.sources.find((s) => s.id === id)?.name ?? id;
  const systemName = (id: string) => info.systems.find((s) => s.system === id)?.name ?? id;
  const list = failures.data ?? [];
  return (
    <AdminSection
      title="Failed fetches"
      icon={<CircleAlert />}
      description="Lookups and downloads that failed, newest first. A failed download is tried again by the next downloads; after 3 tries it gives up, and is tried once a day after that, so a small daily quota fills the collection in over time. Retry tries it now."
      actions={
        <Button variant="outline" disabled={list.length === 0} onClick={() => actions.retry(system, step, kind)}>
          <RotateCcw /> Retry {list.length === 1 ? "it" : "these"}
        </Button>
      }
    >
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Select
          label="System"
          value={system ?? ""}
          options={[
            { value: "", label: "All systems" },
            ...info.systems.flatMap((s) => (s.system ? [{ value: String(s.system), label: s.name }] : [])),
          ]}
          onChange={(v) => choose(v || null, step, kind)}
        />
        <Segmented
          label="Step"
          value={step ?? "ANY"}
          options={STEPS}
          onChange={(v) => choose(system, v === "ANY" ? null : v, v === "LOOKUP" ? null : kind)}
        />
        {step !== "LOOKUP" && (
          <Select
            label="Kind"
            value={kind ?? ""}
            options={[
              { value: "", label: "Every kind" },
              ...MEDIA_KINDS.map((k) => ({ value: k, label: mediaHeading(k) })),
            ]}
            onChange={(v) => choose(system, step, (v || null) as MediaKind | null)}
          />
        )}
      </div>
      <div className="mt-3">
        <ErrorNote error={failures.error} />
      </div>
      {failures.data &&
        (list.length === 0 ? (
          <p className="mt-4 text-sm text-slate-400">Nothing failed.</p>
        ) : (
          <ul aria-label="Failures" className="mt-4 divide-y divide-white/5">
            {list.map((f) => (
              <li
                key={`${f.gameId}-${f.step}-${f.kind ?? ""}-${f.source ?? ""}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">
                    {f.title} <span className="font-normal text-slate-400">· {systemName(String(f.system))}</span>
                  </p>
                  <p className="text-sm text-amber-300">
                    {failureWhat(f, sourceName)}: {f.reason}
                  </p>
                  <p className="text-xs text-slate-500">
                    {failureTries(f)} · {new Date(f.at * 1000).toLocaleString()}
                  </p>
                </div>
                <Button variant="outline" onClick={() => actions.retry(String(f.system), f.step, f.kind, [f.gameId])}>
                  <RotateCcw /> Retry
                </Button>
              </li>
            ))}
          </ul>
        ))}
      {list.length >= 200 && (
        <p className="mt-2 text-sm text-slate-400">The newest 200 are shown: narrow to a system to see others.</p>
      )}
    </AdminSection>
  );
}

function keepInUrl(system: string | null, step: FailureStep | null, kind: MediaKind | null) {
  const params = new URLSearchParams();
  if (system !== null) params.set("system", system);
  if (step !== null) params.set("step", step);
  if (kind !== null) params.set("kind", kind);
  history.replaceState(null, "", params.size ? `?${params}` : location.pathname);
}

const stepFrom = (v: string | null): FailureStep | null => (v === "LOOKUP" || v === "DOWNLOAD" ? v : null);
const kindFrom = (v: string | null): MediaKind | null => MEDIA_KINDS.find((k) => k === v) ?? null;

function Information() {
  const url = new URLSearchParams(location.search);
  const [filters, setFilters] = useState(() => ({
    system: url.get("system"),
    step: stepFrom(url.get("step")),
    kind: kindFrom(url.get("kind")),
  }));
  const [pending, setPending] = useState<Pending | null>(null);
  // Lookups and downloads run on the server: their progress is read every 2 s, the counts every 5.
  const status = useQuery({ ...q.adminStatus(), refetchInterval: 2000 });
  const info = useQuery({ ...q.gameInformation(), refetchInterval: 5000 });
  const actions = useActions();
  const metadata = status.data?.metadataStatus ?? null;

  const choose = (system: string | null, step: FailureStep | null, kind: MediaKind | null) => {
    setFilters({ system, step, kind });
    keepInUrl(system, step, kind);
  };
  if (!info.data || !metadata) return <ErrorNote error={info.error ?? status.error} />;
  return (
    <>
      <Sources info={info.data} />
      <Systems
        info={info.data}
        actions={actions}
        lookingUp={metadata.running}
        confirm={setPending}
        showProblems={(system) => {
          choose(system, null, null);
          document.getElementById("failed-fetches")?.scrollIntoView({ behavior: scrollMotion() });
        }}
      />
      <AdminSection
        title="Now"
        icon={<RefreshCw className={metadata.running || metadata.artwork.running ? "animate-spin" : ""} />}
        description="The running (or last) lookup and downloads since the server started."
      >
        <LookupProgress metadata={metadata} />
      </AdminSection>
      <div id="failed-fetches">
        <Problems info={info.data} actions={actions} {...filters} choose={choose} />
      </div>
      <Confirm
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={pending?.title ?? ""}
        description={pending?.description ?? ""}
        action={pending?.action ?? ""}
        onAction={() => pending?.run()}
      />
    </>
  );
}

export default function InformationAdmin() {
  return (
    <AdminPage width="max-w-6xl">
      <Information />
    </AdminPage>
  );
}
