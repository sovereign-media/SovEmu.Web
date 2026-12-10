// The controller settings, as the Android app's (Controllers.kt), one component for both ways in:
// the in-game menu's Controllers, opened on the game's system, and the account menu's, opened on
// the system last chosen there. Every connected device with its player, Identify and Check
// latency; per device its bindings for a chosen system (or all systems), rebound by pressing an
// input on it. Mappings save to the server per controller model (docs/CONTROLLERS.md); players
// are for this session only. Driven by the pad too: D-pad to move, A to pick, B to go back.

import { useQuery } from "@tanstack/react-query";
import { Check, ChevronLeft, CircleAlert, Gamepad2, Gauge, RotateCcw, SlidersHorizontal, Vibrate } from "lucide-react";
import { type ReactNode, useEffect, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, type PadLayout } from "../../lib/api";
import {
  CAPTURE_TIMEOUT_MS,
  canReset,
  defaultMapping,
  diagramKey,
  type Family,
  inputLabel,
  KEYBOARD,
  type Mapping,
  type MappingScope,
  PAD_BUTTONS,
  rebind,
  stickRow,
  toBindings,
  toMapping,
} from "../../lib/controllers";
import { invalidate, q, queryClient } from "../../lib/data";
import { captureInput, type Device, InputState } from "../../lib/input";
import {
  CHECK_HELP,
  CHECK_INSTRUCTION,
  CHECK_NO_ANALOG,
  CHECK_START_TIMEOUT_MS,
  CHECK_TOO_FEW,
  hasAnalog,
  identifyPulses,
  identifyUnsupported,
  LatencyCheck,
  type LatencyResult,
  POLL_MS,
  RUMBLE_GAP_MS,
  RUMBLE_MS,
} from "../../lib/latencyCheck";
import { holdNav } from "../../lib/nav";
import { type ButtonName, MAX_PORTS } from "../../lib/protocol";
import { PadDiagram } from "../PadDiagram";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { Select } from "../ui/primitives";
import { usePadFocus } from "./usePadFocus";

/** Where the account menu's Controllers opens: the system last chosen there. */
const LAST_SYSTEM_KEY = "sovemu.controllers.system";

/** A family as the Android app names it under a controller. */
const FAMILY_TITLES: Record<Family, string> = {
  xbox: "Xbox",
  playstation: "PlayStation",
  nintendo: "Nintendo",
  generic: "Controller",
};

/** The four players, for the Player pills. */
const PORTS = Array.from({ length: MAX_PORTS }, (_, i) => i);

const EYEBROW = "text-xs font-semibold tracking-[0.1em] text-slate-500 uppercase";

type ControllersPageProps = {
  /** The game's input, whose players and mappings change as the page does; none makes its own. */
  input?: InputState | null;
  /** The system to open on (the game's); none opens on the one last chosen. */
  system?: string | null;
  onClose: () => void;
  /** Off while something over the page takes the pad. */
  navEnabled?: boolean;
};

/** One controller's Check latency, while it runs and once it has said. */
type LatencyUi = { state: "measuring" } | { state: "noAnalog" } | { state: "done"; result: LatencyResult | null };

export function ControllersPage({ input: given, system: opened, onClose, navEnabled = true }: ControllersPageProps) {
  // Outside a game the page reads the devices itself.
  const [own] = useState(() => (given ? null : new InputState()));
  const input = given ?? own!;
  useEffect(() => () => own?.dispose(), [own]);

  const systems = useQuery(q.systems()).data ?? [];
  const gameSystem = given ? (opened ?? null) : null;
  const [system, setSystem] = useState<string | null>(
    () => opened ?? (typeof localStorage === "undefined" ? null : localStorage.getItem(LAST_SYSTEM_KEY)),
  );
  // Nothing chosen yet: the first system with games.
  const shown = system ?? systems.find((s) => s.gameCount > 0)?.id ?? null;
  const chooseSystem = (id: string) => {
    setSystem(id);
    if (!given) localStorage.setItem(LAST_SYSTEM_KEY, id);
  };

  // The devices, again whenever one comes or goes.
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const watching = new AbortController();
    for (const event of ["gamepadconnected", "gamepaddisconnected"]) {
      addEventListener(event, rerender, { signal: watching.signal });
    }
    return () => watching.abort();
  }, []);
  const devices = input.devices();
  const [selected, setSelected] = useState<string | null>(null);
  const device = devices.find((d) => d.key === selected) ?? null;

  const panel = useRef<HTMLDivElement>(null);
  const capturing = useRef(false);
  const [checking, setChecking] = useState<string | null>(null);
  const cancelCheck = useRef<() => void>(() => {});
  usePadFocus(panel, {
    enabled: navEnabled,
    paused: capturing,
    onBack: () => {
      if (checking) cancelCheck.current();
      else if (device) setSelected(null);
      else onClose();
    },
  });

  // Each page starts on its first control, as the Android app's focus does.
  // biome-ignore lint/correctness/useExhaustiveDependencies: refocus when the page changes, not on every render.
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>("[data-first]")?.focus();
  }, [device?.key]);

  /** After a save or reset: the game's own mappings follow (on its system, or every system). */
  const saved = async () => {
    await invalidate(["controllerMappings"]);
    if (given && gameSystem) given.setMappings(await queryClient.fetchQuery(q.controllerMappings(gameSystem)));
  };

  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label="Controllers"
      className={cn(
        "flex max-h-[96dvh] flex-col rounded-2xl border border-edge bg-panel p-5",
        device ? "h-[96dvh] w-[97vw]" : "w-[35rem] max-w-[97vw]",
      )}
    >
      {device && shown ? (
        <Bindings
          key={`${device.key}:${shown}`}
          device={device}
          system={shown}
          systems={systems.filter((s) => s.gameCount > 0 || s.id === shown)}
          onSystem={chooseSystem}
          capturing={capturing}
          onSaved={saved}
          onBack={() => setSelected(null)}
        />
      ) : (
        <DeviceList
          devices={devices}
          input={input}
          onPlayer={rerender}
          checking={checking}
          setChecking={setChecking}
          cancelCheck={cancelCheck}
          onOpen={setSelected}
          onClose={onClose}
        />
      )}
    </div>
  );
}

/** The account menu's way in: the page over a scrim, centred, outside a game. */
type ControllersOverlayProps = { onClose: () => void };

export function ControllersOverlay({ onClose }: ControllersOverlayProps) {
  // The pages behind keep their pad navigation off while it is open.
  useEffect(() => holdNav(), []);
  // On the page itself: opened from the dock, whose blur would otherwise hold it in.
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 backdrop-blur-sm">
      <ControllersPage onClose={onClose} />
    </div>,
    document.body,
  );
}

const gamepad = (key: string): Gamepad | null =>
  key.startsWith("pad:") ? (navigator.getGamepads?.()[Number(key.slice(4))] ?? null) : null;

/** Rumbles a pad its player's number of times; false where this browser cannot. */
function identify(key: string, port: number): boolean {
  const actuator = gamepad(key)?.vibrationActuator;
  if (!actuator?.playEffect) return false;
  for (let i = 0; i < identifyPulses(port); i++) {
    setTimeout(
      () =>
        void actuator
          .playEffect("dual-rumble", { duration: RUMBLE_MS, strongMagnitude: 1, weakMagnitude: 1 })
          .catch(() => {}),
      i * (RUMBLE_MS + RUMBLE_GAP_MS),
    );
  }
  return true;
}

/** Times a pad's reports for the check's duration from the first; calls back with the result. */
function startCheck(key: string, done: (result: LatencyResult | null) => void): () => void {
  const check = new LatencyCheck();
  const first = gamepad(key)?.timestamp;
  const began = performance.now();
  const timer = window.setInterval(() => {
    const pad = gamepad(key);
    const now = performance.now();
    // Only reports after the check began: the one already there is the pad at rest.
    if (pad && (check.startedAt !== null || pad.timestamp !== first)) check.add(pad.timestamp);
    if (check.done(now) || (check.startedAt === null && now - began >= CHECK_START_TIMEOUT_MS)) {
      window.clearInterval(timer);
      done(check.result());
    }
  }, POLL_MS);
  return () => window.clearInterval(timer);
}

type DeviceListProps = {
  devices: Device[];
  input: InputState;
  onPlayer: () => void;
  checking: string | null;
  setChecking: (key: string | null) => void;
  cancelCheck: { current: () => void };
  onOpen: (key: string) => void;
  onClose: () => void;
};

function DeviceList({
  devices,
  input,
  onPlayer,
  checking,
  setChecking,
  cancelCheck,
  onOpen,
  onClose,
}: DeviceListProps) {
  /** Controllers Identify could not rumble: each says why. */
  const [cannot, setCannot] = useState<Set<string>>(new Set());
  const [checks, setChecks] = useState<Record<string, LatencyUi>>({});
  useEffect(() => () => cancelCheck.current(), [cancelCheck]);

  const check = (d: Device) => {
    const pad = gamepad(d.key);
    if (!pad || !hasAnalog(pad)) return setChecks((c) => ({ ...c, [d.key]: { state: "noAnalog" } }));
    if (checking) return;
    setChecks((c) => ({ ...c, [d.key]: { state: "measuring" } }));
    setChecking(d.key);
    const stop = startCheck(d.key, (result) => {
      setChecking(null);
      setChecks((c) => ({ ...c, [d.key]: { state: "done", result } }));
    });
    cancelCheck.current = () => {
      stop();
      setChecking(null);
      setChecks(({ [d.key]: _, ...rest }) => rest);
      cancelCheck.current = () => {};
    };
  };

  return (
    <>
      <div className="flex items-center gap-2.5">
        <Gamepad2 className="size-6 text-accent" aria-hidden />
        <h2 className="text-[22px] font-bold">Controllers</h2>
      </div>
      <p className="mt-1.5 mb-3 text-[13px] leading-[19px] text-muted">Any paired controller appears here.</p>
      <div className="grid min-h-0 gap-2.5 overflow-y-auto">
        {devices.length === 0 && <p className="py-2 text-slate-300">No controller or keyboard connected.</p>}
        {devices.map((d, i) => {
          const keyboard = d.info.id === KEYBOARD;
          return (
            <section
              key={d.key}
              aria-label={d.info.name}
              className="grid gap-2.5 rounded-xl border border-white/[0.08] bg-surface/60 p-3.5"
            >
              <div className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent/20">
                  <Gamepad2 className="size-5 text-accent" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{d.info.name}</div>
                  <div className="text-xs text-slate-400">{keyboard ? "Keyboard" : FAMILY_TITLES[d.info.family]}</div>
                </div>
                {!keyboard && (
                  <Button
                    variant="glass"
                    size="sm"
                    onClick={() =>
                      setCannot((c) => {
                        const next = new Set(c);
                        if (identify(d.key, d.port)) next.delete(d.key);
                        else next.add(d.key);
                        return next;
                      })
                    }
                  >
                    <Vibrate /> Identify
                  </Button>
                )}
                <Button variant="glass" size="sm" onClick={() => onOpen(d.key)}>
                  <SlidersHorizontal /> Buttons
                </Button>
              </div>
              {cannot.has(d.key) && (
                <p className="text-[13px] leading-[18px] text-amber-200">{identifyUnsupported(d.info.name)}</p>
              )}
              <div className="flex items-center gap-1.5">
                <span className={cn(EYEBROW, "mr-1.5")}>Player</span>
                {PORTS.map((port) => (
                  <button
                    key={port}
                    type="button"
                    data-first={i === 0 && port === d.port ? true : undefined}
                    aria-pressed={d.port === port}
                    aria-label={`${d.info.name} as player ${port + 1}`}
                    onClick={() => {
                      input.setPort(d.key, port);
                      onPlayer();
                    }}
                    className={cn(
                      "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-white/60",
                      d.port === port ? "bg-accent" : "ring-1 ring-white/15 hover:bg-white/10",
                    )}
                  >
                    {d.port === port && <Check className="size-3.5" aria-hidden />}
                    {port + 1}
                  </button>
                ))}
                {!keyboard && (
                  <Button variant="glass" size="sm" className="ml-auto" onClick={() => check(d)}>
                    <Gauge /> Check latency
                  </Button>
                )}
              </div>
              {checks[d.key] && <LatencyPanel ui={checks[d.key]} />}
            </section>
          );
        })}
      </div>
      <Button className="mt-3.5 w-full" size="lg" onClick={onClose} data-first={devices.length === 0 || undefined}>
        <Check /> Done
      </Button>
    </>
  );
}

/** Check latency's instruction or result, always with what the numbers can and can't say. */
function LatencyPanel({ ui }: { ui: LatencyUi }) {
  return (
    <div className="grid gap-1.5" role="status">
      {ui.state === "measuring" && <p className="text-sm">{CHECK_INSTRUCTION}</p>}
      {ui.state === "noAnalog" && <p className="text-[13px] leading-[18px] text-amber-200">{CHECK_NO_ANALOG}</p>}
      {ui.state === "done" &&
        (ui.result ? (
          <>
            <p
              className={cn(
                "text-sm leading-[19px] font-semibold",
                ui.result.verdict === "good"
                  ? "text-white"
                  : ui.result.verdict === "ok"
                    ? "text-slate-300"
                    : "text-amber-200",
              )}
            >
              {ui.result.summary}
            </p>
            <p className="text-xs text-slate-400">{ui.result.detail}</p>
          </>
        ) : (
          <p className="text-[13px] leading-[18px] text-amber-200">{CHECK_TOO_FEW}</p>
        ))}
      {ui.state !== "noAnalog" && <p className="text-xs leading-[17px] text-muted">{CHECK_HELP}</p>}
    </div>
  );
}

/** A key cap: how an input or a console button is shown (the accent while it is being bound). */
function KeyCap({ children, accent = false }: { children: ReactNode; accent?: boolean }) {
  return (
    <span
      className={cn(
        "rounded-md border px-2 py-0.5 text-[13px] font-bold whitespace-nowrap",
        accent ? "border-white/40 bg-accent" : "border-white/15 bg-white/12",
      )}
    >
      {children}
    </span>
  );
}

type BindingsProps = {
  device: Device;
  system: string;
  systems: { id: string; name: string }[];
  onSystem: (id: string) => void;
  capturing: { current: boolean };
  onSaved: () => Promise<void>;
  onBack: () => void;
};

/**
 * One device's bindings, for a system or for every system: the system's buttons with its own
 * labels (every RetroPad button for all systems), and the console's pad next to the player's
 * controller, lighting the focused button on both.
 */
function Bindings({ device, system, systems, onSystem, capturing, onSaved, onBack }: BindingsProps) {
  const { id, name, family } = device.info;
  const keyboard = id === KEYBOARD;
  const labels = keyboard ? null : family;
  const [scope, setScope] = useState<MappingScope>("system");
  const here = useQuery(q.controllerMappings(system));
  const all = useQuery(q.controllerMappings(null));
  const controls = useQuery(q.systemControls(system)).data;
  const [waiting, setWaiting] = useState<ButtonName | null>(null);
  const [focused, setFocused] = useState<{ system: string[]; controller: string[] } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // The mapping as just saved, until the server's list catches up.
  const [local, setLocal] = useState<Mapping | null>(null);

  const entry = (scope === "system" ? here.data : all.data)?.find((m) => m.controller === id) ?? null;
  const mapping: Mapping = local ?? (entry ? toMapping(entry.bindings) : defaultMapping(id));
  const resettable = canReset(entry, scope);
  const forSystem = scope === "system";
  const rows: [ButtonName, string][] =
    forSystem && controls?.controls ? controls.controls.buttons.map((b) => [b.button, b.label]) : PAD_BUTTONS;
  const sticks = forSystem && !keyboard ? (controls?.controls?.sticks ?? []) : [];
  const layouts: PadLayout[] = controls?.layouts ?? [];
  const pad = keyboard
    ? null
    : (layouts.find((l) => l.id === family) ?? layouts.find((l) => l.id === "generic") ?? null);
  const systemPad = forSystem ? (controls?.controls?.layout ?? null) : null;
  const back = keyboard ? "Escape" : inputLabel("south", family);
  const inputsOf = (button: ButtonName) =>
    Object.entries(mapping)
      .filter(([, b]) => b === button)
      .map(([i]) => i);
  const lit = waiting ? { system: [waiting], controller: inputsOf(waiting).map(diagramKey) } : focused;

  const save = async (next: Mapping | null) => {
    try {
      const where = forSystem ? system : null;
      if (next) await api.saveControllerMapping(id, where, name, toBindings(next));
      else await api.resetControllerMapping(id, where);
      await onSaved();
      setLocal(null);
      setMessage(next ? "Saved" : "Back to the defaults");
    } catch (e) {
      setLocal(null);
      setMessage(`${next ? "Not saved" : "Not reset"}: ${(e as Error).message}`);
    }
  };

  const bind = async (button: ButtonName) => {
    setMessage(null);
    setWaiting(button);
    capturing.current = true;
    const began = performance.now();
    const pressed = await captureInput(device.key);
    setWaiting(null);
    // Let the press that bound the button finish before the page reacts to the pad again.
    setTimeout(() => (capturing.current = false), 250);
    if (!pressed) {
      if (performance.now() - began >= CAPTURE_TIMEOUT_MS) setMessage("No input: nothing changed");
      return;
    }
    const next = rebind(mapping, pressed, button);
    setLocal(next);
    await save(next);
  };

  const systemOptions = [{ value: "", label: "All systems" }, ...systems.map((s) => ({ value: s.id, label: s.name }))];

  return (
    <>
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent/20">
          <Gamepad2 className="size-5 text-accent" aria-hidden />
        </span>
        <h2 className="min-w-0 flex-1 truncate text-xl font-bold">{name}</h2>
        <Select
          label="System"
          className="h-10 w-[17.5rem] max-w-none"
          value={forSystem ? system : ""}
          options={systemOptions}
          onChange={(v) => {
            setMessage(null);
            setLocal(null);
            if (v === "") setScope("all");
            else if (v === system) setScope("system");
            else onSystem(v);
          }}
        />
      </div>

      {/* What to do now: a bright banner while waiting for an input, else a quiet hint or the result. */}
      <div
        role="status"
        className={cn(
          "my-3 flex flex-wrap items-center gap-2.5 rounded-[10px] px-3.5 py-2.5",
          waiting ? "border border-accent bg-accent/25" : "bg-white/[0.04]",
        )}
      >
        {waiting ? (
          <>
            <Gamepad2 className="size-[18px] text-white" aria-hidden />
            <span className="text-[15px]">Press a button for</span>
            <KeyCap accent>{rows.find(([b]) => b === waiting)?.[1] ?? waiting}</KeyCap>
            <span className="text-[13px] text-slate-300">
              · tap {back} to cancel, hold it to bind {back}
            </span>
          </>
        ) : (
          <>
            <CircleAlert className="size-[18px] text-slate-400" aria-hidden />
            <span className="text-sm text-slate-300">
              {message ?? "Pick a button, then press what should drive it."}
            </span>
          </>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 landscape:flex-row">
        {(systemPad || pad) && (
          <div
            className="grid min-h-0 gap-2 portrait:max-h-[45%] landscape:flex-[1.5] landscape:grid-cols-[repeat(auto-fit,minmax(14rem,1fr))] landscape:content-center"
            aria-hidden
          >
            {systemPad && (
              <div className="grid min-h-0 place-items-center rounded-xl bg-surface/60 p-3">
                <PadDiagram layout={systemPad} highlight={lit?.system} className="w-full" />
              </div>
            )}
            {pad && (
              <div className="grid min-h-0 place-items-center rounded-xl bg-surface/60 p-3">
                <PadDiagram layout={pad} highlight={lit?.controller} className="w-full" />
              </div>
            )}
          </div>
        )}
        <div className="grid min-h-0 flex-1 content-start gap-1 overflow-y-auto">
          {rows.map(([button, label], i) => {
            const inputs = inputsOf(button);
            const now = waiting === button;
            return (
              <button
                key={button}
                type="button"
                data-first={i === 0 || undefined}
                onFocus={() => setFocused({ system: [button], controller: inputs.map(diagramKey) })}
                onBlur={() => setFocused(null)}
                onClick={() => void bind(button)}
                className={cn(
                  "flex h-12 shrink-0 cursor-pointer items-center gap-2 rounded-[10px] px-3 text-left outline-none",
                  now
                    ? "bg-accent/35 ring-2 ring-accent ring-inset"
                    : "hover:bg-accent/15 focus:bg-accent/22 focus:ring-2 focus:ring-white/60 focus:ring-inset",
                )}
              >
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{label}</span>
                {now ? (
                  <span className="text-[13px]">Press an input…</span>
                ) : inputs.length === 0 ? (
                  <span className="text-[13px] text-slate-500">Not bound</span>
                ) : (
                  inputs.slice(0, 3).map((input) => <KeyCap key={input}>{inputLabel(input, labels)}</KeyCap>)
                )}
              </button>
            );
          })}
          {/* The system's analog controls: always their own stick, so shown but never rebound. */}
          {sticks.map((s) => {
            const stick = stickRow(s.stick);
            return (
              <button
                key={s.key}
                type="button"
                onFocus={() => setFocused({ system: [s.key], controller: [stick.diagramKey] })}
                onBlur={() => setFocused(null)}
                onClick={() =>
                  setMessage(`${s.label} is always the ${stick.name.toLowerCase()}: sticks are not remapped`)
                }
                className="flex h-12 shrink-0 cursor-pointer items-center gap-2 rounded-[10px] px-3 text-left outline-none hover:bg-accent/15 focus:bg-accent/22 focus:ring-2 focus:ring-white/60 focus:ring-inset"
              >
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{s.label}</span>
                <KeyCap>{stick.name}</KeyCap>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-3 flex justify-end gap-2">
        {/* Only the user's own mapping in this scope can be reset; what applies next is the server's. */}
        {resettable && (
          <Button variant="outline" size="lg" onClick={() => void save(null)}>
            <RotateCcw /> Reset to defaults
          </Button>
        )}
        <Button size="lg" onClick={onBack}>
          <ChevronLeft /> Back
        </Button>
      </div>
    </>
  );
}
