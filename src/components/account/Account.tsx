// The Account screen, the avatar's in the dock and the tab bar, laid out as the apps' Account is:
// the heading, then two tabs. Profile is who is signed in (the initials, the name and role,
// Sign in a TV and Sign out) beside the facts about the account and this browser, and the
// connection test; Settings is this browser's own choice of music (off until turned on) and its
// volume, and the ways into controllers and display filters. The tab is kept in the URL
// (`?tab=settings`), so a reload or a link opens it. B goes home.
//
// From md up the identity is a column beside one facts panel; on a phone the identity is a card
// on top and each section of facts a card of its own.

import { type UseQueryResult, useQuery } from "@tanstack/react-query";
import {
  Calendar,
  ChevronRight,
  Clock,
  Gamepad2,
  Globe,
  HardDrive,
  Info,
  LogOut,
  type LucideIcon,
  Monitor,
  Music,
  Server,
  Settings,
  Timer,
  Trophy,
  Tv,
  UserRound,
  Volume2,
} from "lucide-react";
import { Tabs } from "radix-ui";
import { type ReactNode, useEffect, useId, useState } from "react";
import {
  deviceName,
  factText,
  LOADING,
  localDate,
  roleLabel,
  savesText,
  UNAVAILABLE,
  uptimeSince,
  withCommit,
} from "../../lib/account";
import type { AccountInfo } from "../../lib/api";
import { signOut } from "../../lib/auth";
import { q } from "../../lib/data";
import { go } from "../../lib/go";
import { listenNav } from "../../lib/nav";
import { setPref, usePref } from "../../lib/prefs";
import { initials } from "../../lib/systems";
import { ConnectionTest } from "../ConnectionTest";
import { DisplayFiltersDialog } from "../DisplayFiltersDialog";
import { ControllersOverlay } from "../play/ControllersPage";
import Shell from "../Shell";
import SideNav, { BRAND_LINE, NAV_SPACE } from "../SideNav";
import { SignInTvDialog } from "../SignInTvDialog";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { Pill, Slider } from "../ui/primitives";

type Tab = "profile" | "settings";

const tabFromUrl = (): Tab => (new URLSearchParams(location.search).get("tab") === "settings" ? "settings" : "profile");

/** A card on a phone that is part of one panel from md up. */
const CARD = "rounded-2xl border border-white/10 bg-panel/80 p-4 md:rounded-none md:border-0 md:bg-transparent md:p-0";
/** The panel from md up; on a phone its sections are cards of their own. */
const PANEL_MD = "md:rounded-2xl md:border md:border-white/10 md:bg-panel/80 md:p-6";

const TAB =
  "cursor-pointer rounded-md px-4 py-1.5 text-sm font-medium text-slate-400 outline-none hover:text-white focus-visible:ring-2 focus-visible:ring-accent data-[state=active]:bg-accent data-[state=active]:text-white";

function AccountScreen() {
  const [tab, setTab] = useState<Tab>(tabFromUrl);

  useEffect(() => {
    const nav = listenNav((action) => {
      if (action === "back") go("/");
    });
    return () => nav.stop();
  }, []);

  const choose = (value: string) => {
    const next: Tab = value === "settings" ? "settings" : "profile";
    setTab(next);
    go(next === "settings" ? "/account/?tab=settings" : "/account/", { replace: true });
  };

  return (
    <main className="px-4 pt-10 pb-24 sm:px-8 md:pt-0">
      <Tabs.Root value={tab} onValueChange={choose}>
        <header className={cn("mb-6 flex flex-col gap-4 md:flex-row md:items-center", BRAND_LINE)}>
          <h1 className="text-3xl font-bold tracking-tight text-white">Account</h1>
          <Tabs.List aria-label="Account" className="inline-flex w-max rounded-lg border border-edge bg-surface p-0.5">
            <Tabs.Trigger value="profile" className={TAB}>
              Profile
            </Tabs.Trigger>
            <Tabs.Trigger value="settings" className={TAB}>
              Settings
            </Tabs.Trigger>
          </Tabs.List>
        </header>
        <div className="mx-auto max-w-5xl">
          <Tabs.Content value="profile" className="outline-none">
            <Profile />
          </Tabs.Content>
          <Tabs.Content value="settings" className="outline-none">
            <SettingsPanel />
          </Tabs.Content>
        </div>
      </Tabs.Root>
    </main>
  );
}

/** The Profile tab: the identity, then the facts. */
function Profile() {
  const account = useQuery(q.account());
  // The name is the viewer's, which the dock has read already: the identity draws at once, and
  // signing out never waits for the account's facts.
  const user = useQuery(q.viewer()).data?.user ?? null;
  return (
    <div className="grid gap-4 md:grid-cols-[16rem_1fr] md:gap-8">
      <Identity name={user?.username ?? null} role={user?.role ?? null} />
      <Facts account={account} />
    </div>
  );
}

type IdentityProps = { name: string | null; role: string | null };

/** The initials, the name and role, and the account's buttons. */
function Identity({ name, role }: IdentityProps) {
  const [tvOpen, setTvOpen] = useState(false);
  return (
    <section
      aria-label="Signed in as"
      className={cn("flex flex-col items-center gap-2 text-center md:pt-2", CARD, "md:items-center")}
    >
      <span
        aria-hidden
        className="grid size-24 place-items-center rounded-full bg-accent text-4xl font-bold text-white shadow-lg"
      >
        {name ? initials(name) : <UserRound className="size-10" />}
      </span>
      <p className="mt-2 w-full truncate text-2xl font-bold text-white">{name ?? LOADING}</p>
      {role && <Pill tone={role === "ADMIN" ? "accent" : "neutral"}>{roleLabel(role)}</Pill>}
      <div className="mt-4 flex w-full flex-col gap-2">
        <Button variant="outline" size="lg" disabled={!name} onClick={() => setTvOpen(true)}>
          <Tv /> Sign in a TV
        </Button>
        <Button
          size="lg"
          className="border border-red-500/60 bg-transparent text-red-300 hover:bg-red-500/10 hover:brightness-100"
          onClick={() => void signOut()}
        >
          <LogOut className="text-red-400" /> Sign out
        </Button>
      </div>
      {name && <SignInTvDialog open={tvOpen} onOpenChange={setTvOpen} name={name} />}
    </section>
  );
}

type FactsProps = { account: UseQueryResult<AccountInfo> };

/** The facts: the account's, then this browser's and its server's; then the connection test. */
function Facts({ account }: FactsProps) {
  const me = account.data?.me;
  const build = account.data?.buildInfo;
  const fact = (value: string | null | undefined) => factText(account.status, value);
  return (
    <section aria-label="Account and this device" className={cn("flex flex-col gap-4", PANEL_MD)}>
      <div className={CARD}>
        <SectionHeading>Account</SectionHeading>
        <FactRow icon={Calendar} label="Member since" value={fact(me && localDate(me.joinedAt))} />
        <FactRow icon={Trophy} label="Games played" value={fact(me && String(me.gamesPlayed))} />
        <FactRow icon={Clock} label="Last played" value={fact(me && (localDate(me.lastPlayedAt) ?? "Never"))} />
        <FactRow icon={HardDrive} label="Saves" value={fact(me && savesText(me.saveFiles, me.saveBytes))} />
      </div>
      <div aria-hidden className="hidden h-px bg-white/10 md:block" />
      <div className={CARD}>
        <SectionHeading>This device</SectionHeading>
        <FactRow icon={Monitor} label="Device" value={deviceName(navigator.userAgent, navigator.maxTouchPoints)} />
        <FactRow icon={Info} label="App version" value={__WEB_VERSION__ || "local build"} />
        <FactRow icon={Globe} label="Server" value={location.origin} />
        <FactRow
          icon={Server}
          label="Server version"
          value={fact(build && withCommit(build.version, build.revision))}
        />
        <FactRow icon={Timer} label="Server uptime" value={fact(build && uptimeSince(build.startedAt))} />
      </div>
      <div aria-hidden className="hidden h-px bg-white/10 md:block" />
      <div className={CARD}>
        <SectionHeading>Connection test</SectionHeading>
        <ConnectionTest />
      </div>
    </section>
  );
}

function SectionHeading({ children }: { children: ReactNode }) {
  return <h2 className="mb-2 text-lg font-semibold text-white">{children}</h2>;
}

type FactRowProps = { icon: LucideIcon; label: string; value: string };

/** A label, muted, and its value at the right; the glyph from md up. */
function FactRow({ icon: Icon, label, value }: FactRowProps) {
  return (
    <div className="flex items-center gap-3 py-1.5 text-sm">
      <Icon aria-hidden className="hidden size-4 shrink-0 text-slate-500 md:block" />
      <span className="shrink-0 text-slate-400">{label}</span>
      <span
        className={cn("min-w-0 flex-1 text-right break-words text-white", value === UNAVAILABLE && "text-slate-500")}
      >
        {value}
      </span>
    </div>
  );
}

/** The Settings tab: one panel, a row per setting, each the control it names. */
function SettingsPanel() {
  const music = usePref("music");
  const [controllersOpen, setControllersOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const systems = useQuery(q.systems()).data ?? [];
  return (
    <section
      aria-labelledby="account-settings"
      className="mx-auto max-w-3xl rounded-2xl border border-white/10 bg-panel/80 p-4 md:p-6"
    >
      <h2
        id="account-settings"
        className="mb-2 flex items-center gap-2 border-b border-white/10 pb-3 text-lg font-semibold text-white"
      >
        <Settings className="size-5 text-slate-400" /> Settings
      </h2>
      <div className="flex flex-col gap-1">
        <SettingRow
          icon={Music}
          label="Music"
          hint="Plays menu music while you browse."
          role="switch"
          aria-checked={music}
          onClick={() => setPref("music", !music)}
        >
          <Switch on={music} />
        </SettingRow>
        {music && <VolumeRow />}
        <SettingRow
          icon={Gamepad2}
          label="Controllers"
          hint="Map buttons for each system."
          onClick={() => setControllersOpen(true)}
        >
          <ChevronRight className="size-5 text-slate-500" />
        </SettingRow>
        <SettingRow
          icon={Monitor}
          label="Display filters"
          hint="Scanlines and screen shaders for each system."
          onClick={() => setFiltersOpen(true)}
        >
          <ChevronRight className="size-5 text-slate-500" />
        </SettingRow>
      </div>
      <DisplayFiltersDialog open={filtersOpen} onOpenChange={setFiltersOpen} systems={systems} />
      {controllersOpen && <ControllersOverlay onClose={() => setControllersOpen(false)} />}
    </section>
  );
}

type SettingRowProps = {
  icon: LucideIcon;
  label: string;
  hint: string;
  onClick: () => void;
  children: ReactNode;
  role?: "switch";
  "aria-checked"?: boolean;
};

/** A setting: its glyph, the label over a one-line hint, and the control's face at the right. */
function SettingRow({ icon: Icon, label, hint, children, ...button }: SettingRowProps) {
  const hintId = useId();
  return (
    <button
      type="button"
      aria-label={label}
      aria-describedby={hintId}
      className="flex w-full cursor-pointer items-center gap-4 rounded-xl px-3 py-3 text-left outline-none hover:bg-white/5 focus-visible:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/60"
      {...button}
    >
      <Icon aria-hidden className="size-5 shrink-0 text-slate-400" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-white">{label}</span>
        <span id={hintId} className="block truncate text-xs text-slate-400">
          {hint}
        </span>
      </span>
      {children}
    </button>
  );
}

/** The music's volume, under its switch while music is on: a slider, and the percentage. */
function VolumeRow() {
  const volume = Math.round(usePref("musicVolume") * 100);
  const hintId = useId();
  return (
    <div className="flex items-center gap-4 rounded-xl px-3 py-3">
      <Volume2 aria-hidden className="size-5 shrink-0 text-slate-400" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-white">Music volume</span>
        <span id={hintId} className="block truncate text-xs text-slate-400">
          How loud the menu music plays.
        </span>
      </span>
      <Slider
        label="Music volume"
        value={volume}
        valueText={`${volume}%`}
        onChange={(v) => setPref("musicVolume", v / 100)}
        className="w-32 sm:w-48"
      />
      <span className="w-10 shrink-0 text-right text-sm text-slate-300 tabular-nums">{volume}%</span>
    </div>
  );
}

/** A switch's face; the row it sits in is the control. */
function Switch({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", on ? "bg-accent" : "bg-white/15")}
    >
      <span className={cn("absolute top-1 size-4 rounded-full bg-white transition-[left]", on ? "left-6" : "left-1")} />
    </span>
  );
}

export default function AccountPage() {
  return (
    <Shell>
      <SideNav section="account" />
      <div className={NAV_SPACE}>
        <AccountScreen />
      </div>
    </Shell>
  );
}
