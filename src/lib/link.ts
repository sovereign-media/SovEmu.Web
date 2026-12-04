// Where this client's link goes and how it was measured (#243): the stats overlay's Network
// rows and the loading screen's "Home network" / "Remote", all from the worker's `link`
// (SovEmu#393). The Android and iOS apps word these the same way.

import type { Link } from "./protocol";
import type { StatItem } from "./stats";

const CLIENT_ENDS: Record<string, string> = { host: "host", nat: "STUN", relay: "relay" };
const SERVER_ENDS: Record<string, string> = { host: "host", public: "public address", relay: "relay" };

/**
 * `STUN → public address`, `host → host`, `relay`: the selected pair's ends, as the worker sees
 * them (`link`'s `client_end` and `server_end`). Not WebRTC's candidate types: its view of the
 * server's end named a public address `host` (SovEmu.Android#194).
 */
export function pathLabel(link: Link | null): string | null {
  const client = link ? CLIENT_ENDS[link.clientEnd] : undefined;
  const server = link ? SERVER_ENDS[link.serverEnd] : undefined;
  if (!client || !server) return null;
  return client === "relay" && server === "relay" ? "relay" : `${client} → ${server}`;
}

/** `UDP`, or `UDP to the relay` / `TCP to the relay`, from the worker's `link.path`. */
export function transportLabel(path: string): string | null {
  if (!path) return null;
  if (path === "relay-udp") return "UDP to the relay";
  if (path === "relay-tcp") return "TCP to the relay";
  return "UDP";
}

/** The loading screen's word for where the player is: `Home network` on `lan`, else `Remote`. */
export function networkLabel(path: string): string | null {
  if (!path) return null;
  return path === "lan" ? "Home network" : "Remote";
}

/** `18.2 Mbit/s`, or `850 kbit/s` under a megabit. */
export function rateLabel(kbps: number): string {
  return kbps >= 1000 ? `${(kbps / 1000).toFixed(1)} Mbit/s` : `${Math.round(kbps)} kbit/s`;
}

const STOPPED: Record<string, string> = {
  ceiling: "reached the ceiling",
  steady: "settled",
  trouble: "the link filled",
  budget: "out of time",
  unavailable: "could not measure",
  off: "turned off",
};

/** `18.2 Mbit/s in 0.6 s (reached the ceiling)`, `not measured`. */
export function measuredLabel(link: Link | null): string {
  if (
    !link ||
    link.state !== "done" ||
    link.stoppedBy === "off" ||
    link.stoppedBy === "unavailable" ||
    !link.estimateKbps
  ) {
    return link?.stoppedBy === "off" ? "not measured (turned off)" : "not measured";
  }
  const why = STOPPED[link.stoppedBy] ?? link.stoppedBy;
  return `${rateLabel(link.estimateKbps)} in ${(link.elapsedMs / 1000).toFixed(1)} s (${why})`;
}

/**
 * The stats overlay's Network rows: where the link goes and through what, as the worker sees
 * it, then what it measured before the stream started and estimates now.
 */
export function networkItems(link: Link | null, estimateKbps: number): StatItem[] {
  const items: StatItem[] = [];
  const path = link?.path ?? "";
  const network = networkLabel(path);
  if (network) items.push({ label: "Network", value: network });
  if (path) items.push({ label: "TURN server", value: path.startsWith("relay") ? "Yes" : "No" });
  const transport = transportLabel(path);
  if (transport) items.push({ label: "Transport", value: transport });
  const pair = pathLabel(link);
  if (pair) items.push({ label: "Path", value: pair });
  items.push({ label: "Measured at start", value: measuredLabel(link) });
  if (link?.state === "done" && link.startKbps) items.push({ label: "Started at", value: rateLabel(link.startKbps) });
  if (estimateKbps) items.push({ label: "Estimate now", value: rateLabel(estimateKbps) });
  return items;
}
