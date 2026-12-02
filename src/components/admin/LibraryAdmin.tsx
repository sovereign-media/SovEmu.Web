// Library administration: where games come from (direct / cache / mirror), the mirror's sync,
// rescans, and what the last scan found wrong. Game information has a page of its own.

import { useMutation, useQuery } from "@tanstack/react-query";
import { FolderSync, HardDrive, RefreshCw, ScanSearch } from "lucide-react";
import { useCallback } from "react";
import { api, type LibraryStatus } from "../../lib/api";
import { invalidate, q } from "../../lib/data";
import { formatBytes } from "../../lib/numbers";
import { Button } from "../ui/button";
import { Progress } from "../ui/primitives";
import AdminPage, { AdminSection } from "./AdminPage";
import { LibraryProblems } from "./LibraryProblems";

const MODES: Record<LibraryStatus["mode"], [string, string]> = {
  DIRECT: ["Direct", "Games are played straight from the library: local disk or a share on the same network."],
  CACHE: [
    "Cache",
    "The library is a remote share. Games and artwork are kept on local disk once used, so they start fast next time.",
  ],
  MIRROR: [
    "Mirror",
    "A full local copy of the library is kept in sync in the background, and games are played from it.",
  ],
};

function syncText(m: NonNullable<LibraryStatus["mirror"]>): string {
  if (m.error) return m.error;
  if (m.running)
    return `Copying ${m.filesDone.toLocaleString()} of ${m.filesTotal.toLocaleString()} files (${formatBytes(m.bytesDone)} of ${formatBytes(m.bytesTotal)})`;
  if (m.finishedAt)
    return `Up to date as of ${new Date(m.finishedAt * 1000).toLocaleString()}${m.failed ? ` · ${m.failed} failed` : ""}${m.removed ? ` · ${m.removed} removed` : ""}`;
  return "Not synced yet.";
}

function Library() {
  // Scans and syncs run on the server: their progress is read every 2 s.
  const status = useQuery({ ...q.adminStatus(), refetchInterval: 2000 });
  const library: LibraryStatus | null = status.data?.libraryStatus ?? null;
  const refresh = useCallback(() => invalidate(["admin", "status"]), []);

  // A rescan changes what every screen lists.
  const scanning_ = useMutation({
    mutationFn: () => api.scan(),
    onSettled: () =>
      invalidate(["admin", "status"], ["admin", "attention"], ["home"], ["systems"], ["system"], ["collections"]),
  });
  const scanning = scanning_.isPending;
  const scan = () => scanning_.mutate();

  if (!library) return null;
  const [mode, help] = MODES[library.mode];
  const m = library.mirror;
  const syncPct = m ? (m.bytesTotal ? (100 * m.bytesDone) / m.bytesTotal : m.running ? 0 : 100) : 0;
  return (
    <>
      <AdminSection
        title="Library"
        icon={<HardDrive />}
        actions={
          <Button onClick={scan} disabled={scanning}>
            <ScanSearch /> {scanning ? "Scanning…" : "Rescan"}
          </Button>
        }
      >
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-slate-400">Mode</dt>
          <dd>{mode}</dd>
          <dt className="text-slate-400">Games</dt>
          <dd>{library.games.toLocaleString()}</dd>
          {library.cacheBytes !== null && (
            <>
              <dt className="text-slate-400">Local cache</dt>
              <dd>{formatBytes(library.cacheBytes)}</dd>
            </>
          )}
        </dl>
        <p className="mt-3 text-sm text-slate-400">{help}</p>
        <p className="mt-2 text-sm text-slate-400">
          Titles, descriptions, artwork and videos are fetched on the{" "}
          <a href="/admin/information/" className="text-accent hover:underline">
            Game information
          </a>{" "}
          page.
        </p>
      </AdminSection>

      {m && (
        <AdminSection
          title="Mirror"
          icon={<FolderSync />}
          actions={
            <Button
              onClick={async () => {
                await api.syncLibrary();
                refresh();
              }}
              disabled={m.running}
            >
              <RefreshCw className={m.running ? "animate-spin" : ""} /> Sync now
            </Button>
          }
        >
          <Progress className="mt-4" value={syncPct} label="Mirror sync" />
          <p className="mt-2 text-sm text-slate-300">{syncText(m)}</p>
        </AdminSection>
      )}

      <LibraryProblems />
    </>
  );
}

export default function LibraryAdmin() {
  return (
    <AdminPage>
      <Library />
    </AdminPage>
  );
}
