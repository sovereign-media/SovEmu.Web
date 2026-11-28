// Starts a real sovemu-server for the end-to-end tests (Playwright's `webServer`): the web client
// built into dist/, the API on SOVEMU_E2E_PORT (18080), a fresh data folder each run
// (test-results/e2e-data, wiped as a run starts and left for a look afterwards), a small
// library of stand-in games, and an admin from the environment.
//
// The server comes from one of two places:
//
//   a SovEmu checkout   SOVEMU_DIR, or the folder above this one when the web client is checked
//                       out inside SovEmu: its SovEmu.Backend is built (cargo debug build of the
//                       server and worker) and run here
//   a SovEmu image      SOVEMU_E2E_IMAGE (e.g. ghcr.io/sovereign-media/sovemu:bleeding), run with
//                       Docker, dist/ mounted over the web client it ships: no Rust toolchain
//
// Each builds what it runs first (the server, then `npm run build`), unless SOVEMU_E2E_SKIP_BUILD=1.
//
// The stand-in games are a few bytes named like ROMs: the scanner places files by folder and
// extension, so they list like games but are not ones (never commit a real ROM).

import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const image = process.env.SOVEMU_E2E_IMAGE;
const backend = join(process.env.SOVEMU_DIR ? resolve(process.env.SOVEMU_DIR) : resolve(web, ".."), "SovEmu.Backend");
const port = process.env.SOVEMU_E2E_PORT ?? "18080";
const udp = process.env.SOVEMU_E2E_UDP_PORTS ?? "50100-50109";
const build = process.env.SOVEMU_E2E_SKIP_BUILD !== "1";

if (!image && !existsSync(backend))
  throw new Error(
    `${backend} is missing: set SOVEMU_DIR to a SovEmu checkout, or SOVEMU_E2E_IMAGE to an image (ghcr.io/sovereign-media/sovemu:bleeding)`,
  );
if (build) {
  if (image) execFileSync("docker", ["pull", "--platform", "linux/amd64", image], { stdio: "inherit" });
  else
    execFileSync("cargo", ["build", "-p", "sovemu-server", "-p", "sovemu-worker"], { cwd: backend, stdio: "inherit" });
  execFileSync("npm", ["run", "build"], { cwd: web, stdio: "inherit" });
}
const server = join(backend, "target/debug/sovemu-server");
if (!image && !existsSync(server)) throw new Error(`${server} is missing: build it, or unset SOVEMU_E2E_SKIP_BUILD`);

const data = join(web, "test-results/e2e-data");
rmSync(data, { recursive: true, force: true });
const games = {
  // A file no system plays: "Needs attention" lists it under Not games.
  nes: ["Stand-in Quest (USA).nes", "Another Stand-in (Europe).nes", "stand-in notes.abc"],
  // A soft patch named like its game: its default (the Patches page lists it).
  snes: ["Super Stand-in (USA).sfc", "Super Stand-in (USA).ips"],
  gb: ["Pocket Stand-in (Japan).gb"],
  // Systems that read a BIOS, for the BIOS table.
  psx: ["Disc Stand-in (USA).chd"],
  lynx: ["Handheld Stand-in (USA).lnx"],
};
mkdirSync(join(data, "no-cores"), { recursive: true });
for (const [system, files] of Object.entries(games)) {
  mkdirSync(join(data, "roms", system), { recursive: true });
  for (const file of files) writeFileSync(join(data, "roms", system, file), "stand-in");
}

const settings = {
  SovEmu__Authentication__AdminUsername: process.env.SOVEMU_E2E_USERNAME ?? "admin",
  SovEmu__Authentication__AdminPassword: process.env.SOVEMU_E2E_PASSWORD ?? "e2e-password",
  // No lookups against outside services from a test run, and none ever on ScreenScraper: a
  // released image has credentials for it built in. FinalBurn Neo alone.
  SovEmu__Metadata__AutoLookup: "false",
  SovEmu__Metadata__Sources: "fbneo",
  // Game ports of their own (SOVEMU_E2E_UDP_PORTS): a SovEmu already running here on
  // 50000-50009 holds its sessions' ports, which this server cannot see, and is left alone.
  SovEmu__Streaming__Udp__Ports: udp,
  RUST_LOG: process.env.RUST_LOG ?? "warn",
};
// The container is named for its port, and one left from an earlier run (Playwright can end this
// process before Docker stops it) is removed first.
const container = `sovemu-e2e-${port}`;
if (image) spawnSync("docker", ["rm", "--force", container], { stdio: "ignore" });
const child = image
  ? // The image's own paths (/sov-data, the read-only /sov-library, /opt/sovemu/web), and this
    // user, so the data folder stays the runner's to wipe. It listens on the same port inside as
    // out, since the sign-in's URLs name the server's own address.
    spawn(
      "docker",
      [
        "run",
        "--rm",
        "--name",
        container,
        // The image is built for x86_64 only; elsewhere (an Apple Silicon Mac) Docker emulates it.
        "--platform",
        "linux/amd64",
        "--user",
        `${process.getuid()}:${process.getgid()}`,
        "-p",
        `127.0.0.1:${port}:${port}`,
        "-v",
        `${data}:/sov-data`,
        "-v",
        `${join(data, "roms")}:/sov-library:ro`,
        "-v",
        `${join(web, "dist")}:/opt/sovemu/web:ro`,
        "-e",
        `SovEmu__Http__Listen=0.0.0.0:${port}`,
        // No cores, as a checkout's debug build has none: the tests expect a start to be refused.
        "-e",
        "SovEmu__Paths__Cores=/sov-data/no-cores",
        // The game ports, for the Streaming page's connection test, on the address the browser
        // reaches them at (a container cannot see the host's own).
        "-p",
        `127.0.0.1:${udp}:${udp}/udp`,
        "-e",
        "SovEmu__Streaming__AdvertiseAddress=127.0.0.1",
        // NAME=value: `-e NAME` alone drops a setting whose value is empty.
        ...Object.entries(settings).flatMap(([name, value]) => ["-e", `${name}=${value}`]),
        image,
      ],
      { stdio: "inherit", env: { ...process.env, ...settings } },
    )
  : spawn(
      server,
      [
        "--data-dir",
        data,
        "--roms-dir",
        join(data, "roms"),
        "--web-dir",
        join(web, "dist"),
        "--http",
        `127.0.0.1:${port}`,
      ],
      { stdio: "inherit", env: { ...process.env, ...settings } },
    );

// Playwright stops the run by ending this process and the server with it; pass on a signal sent
// to this process alone, so the server still shuts down properly.
const stop = () => {
  child.kill("SIGTERM");
  if (image) spawnSync("docker", ["stop", container], { stdio: "ignore" });
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
child.on("exit", (code) => process.exit(code ?? 0));
