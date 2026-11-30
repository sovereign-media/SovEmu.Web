// The navigation, after Sovereign's: on a monitor a floating dock on the left edge (icons at
// rest, labelled pills on hover or keyboard focus), on a phone a tab bar along the bottom. The
// SovEmu wordmark sits in the corner above the dock. Entries: Home; Systems, a menu nested by
// maker, as the Android app lists them, then the BIOS check; the account menu (music, the
// screensaver, controllers, display filters, signing in a TV, sign out); and for admins
// the gear, the admin menu: a submenu per section (Library ▸ Library, Patches …;
// `lib/adminNav.ts`).
// Menus are Radix DropdownMenus.

import { useQuery } from "@tanstack/react-query";
import {
  ChevronRight,
  Gamepad2,
  House,
  LogOut,
  Microchip,
  Monitor,
  Music,
  Play,
  Search,
  Settings,
  Tv,
} from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { ADMIN_NAV_GROUPS, type AdminNavItem, findAdminNavGroup, findAdminNavItem } from "../lib/adminNav";
import type { SystemSummary, User } from "../lib/api";
import { signOut as endSignIn } from "../lib/auth";
import { biosHref } from "../lib/bios";
import { q } from "../lib/data";
import { nextScreensaver, screensaverLabel, setPref, usePref } from "../lib/prefs";
import { groupByMaker, initials, systemBadge } from "../lib/systems";
import { DisplayFiltersDialog } from "./DisplayFiltersDialog";
import { ControllersOverlay } from "./play/ControllersPage";
import { SignInTvDialog } from "./SignInTvDialog";
import { cn } from "./ui/cn";

/** Which section the page belongs to, lit in the dock. */
export type Section = "home" | "search" | "systems" | "admin" | "none";

const PANE = "z-50 min-w-52 overflow-hidden rounded-xl border border-edge bg-panel py-1 shadow-2xl outline-none";
const ROW =
  "flex w-full cursor-pointer items-center gap-3 px-4 py-2 text-left text-sm text-slate-300 outline-none select-none data-[highlighted]:bg-white/10 data-[highlighted]:text-white data-[state=open]:bg-white/10 data-[state=open]:text-white [&_svg]:size-4 [&_svg]:shrink-0";
const HEADING = "border-b border-edge px-4 pt-1.5 pb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase";

// One dock entry: a 44px disc at rest, widening to a labelled pill when the dock opens.
const ENTRY =
  "flex h-11 w-11 cursor-pointer items-center overflow-hidden rounded-full outline-none transition-[width,background-color] duration-200 group-data-[open=true]/dock:w-48 focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:ring-inset";
const IDLE =
  "text-slate-400 hover:bg-white/10 hover:text-white data-[state=open]:bg-white/10 data-[state=open]:text-white";
const CURRENT = "bg-accent text-white";
const GLYPH = "grid h-11 w-11 shrink-0 place-items-center [&_svg]:size-5";
const LABEL =
  "min-w-0 truncate pr-4 text-sm font-medium opacity-0 transition-opacity duration-200 group-data-[open=true]/dock:opacity-100";

type SystemRowProps = { s: SystemSummary; href: string };

/** A system's row: its colour, name and a status if it cannot play (or plays slowly). */
function SystemRow({ s, href }: SystemRowProps) {
  const badge = systemBadge(s);
  return (
    <DropdownMenu.Item asChild className={ROW}>
      <a href={href}>
        <span className="size-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
        <span className="min-w-0 flex-1 truncate">{s.name}</span>
        <span className="text-xs text-slate-500 tabular-nums">{badge ?? s.gameCount}</span>
      </a>
    </DropdownMenu.Item>
  );
}

type SystemsByMakerProps = {
  systems: SystemSummary[];
  href: (s: SystemSummary) => string;
};

/** Systems under their makers' headings, as the Android app lists them. */
function SystemsByMaker({ systems, href }: SystemsByMakerProps) {
  return groupByMaker(systems).map(({ maker, systems }) => (
    <DropdownMenu.Group key={maker}>
      <DropdownMenu.Label className="px-4 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
        {maker}
      </DropdownMenu.Label>
      {systems.map((s) => (
        <SystemRow key={s.id} s={s} href={href(s)} />
      ))}
    </DropdownMenu.Group>
  ));
}

type MenuEntryProps = {
  icon: ReactNode;
  label: string;
  current: boolean;
  shape: "dock" | "bar";
  heading: string;
  children: ReactNode;
  onOpenChange: (open: boolean) => void;
};

/** A dock entry that opens a menu beside the dock (on a phone, above the tab bar). */
function MenuEntry({ icon, label, current, shape, heading, children, onOpenChange }: MenuEntryProps) {
  return (
    <DropdownMenu.Root modal={false} onOpenChange={onOpenChange}>
      <DropdownMenu.Trigger asChild>
        {shape === "dock" ? (
          <button type="button" aria-label={label} title={label} className={cn(ENTRY, current ? CURRENT : IDLE)}>
            <span className={GLYPH}>{icon}</span>
            <span aria-hidden className={LABEL}>
              {label}
            </span>
          </button>
        ) : (
          <button type="button" className={cn(BAR_ITEM, current && "text-white")}>
            {icon}
            <span className="text-[10px] font-medium">{label}</span>
          </button>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side={shape === "dock" ? "right" : "top"}
          align={shape === "dock" ? "center" : "end"}
          sideOffset={12}
          collisionPadding={8}
          // Never taller than the room the screen has (the admin menu's many pages): it scrolls.
          className={cn(
            PANE,
            "max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto",
            shape === "bar" && "max-h-[70dvh]",
          )}
        >
          <DropdownMenu.Label className={HEADING}>{heading}</DropdownMenu.Label>
          <div className="pt-1">{children}</div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

const BAR_ITEM =
  "flex min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-slate-400 outline-none [&_svg]:size-5";

type EntriesProps = {
  shape: "dock" | "bar";
  section: Section;
  user: User | null;
  systems: SystemSummary[];
  onMenu: (open: boolean) => void;
};

/** The entries, shared by the dock and the tab bar so the two cannot drift apart. */
function Entries({ shape, section, user, systems, onMenu }: EntriesProps) {
  const withGames = systems.filter((s) => s.gameCount > 0);
  const biosMissing = systems.filter((s) => s.biosMissing).length;
  const link = (href: string, label: string, icon: ReactNode, current: boolean) =>
    shape === "dock" ? (
      <a href={href} aria-label={label} title={label} className={cn(ENTRY, current ? CURRENT : IDLE)}>
        <span className={GLYPH}>{icon}</span>
        <span aria-hidden className={LABEL}>
          {label}
        </span>
      </a>
    ) : (
      <a href={href} className={cn(BAR_ITEM, current && "text-white")}>
        {icon}
        <span className="text-[10px] font-medium">{label}</span>
      </a>
    );
  return (
    <>
      {link("/", "Home", <House />, section === "home")}
      {link("/search/", "Search", <Search />, section === "search")}
      <MenuEntry
        icon={<Gamepad2 />}
        label="Systems"
        heading="Systems"
        current={section === "systems"}
        shape={shape}
        onOpenChange={onMenu}
      >
        {withGames.length ? (
          <SystemsByMaker systems={withGames} href={(s) => `/system/?id=${encodeURIComponent(s.id)}`} />
        ) : (
          <p className="px-4 py-2 text-sm text-slate-500">No games yet.</p>
        )}
        <DropdownMenu.Separator className="my-1 h-px bg-edge" />
        <DropdownMenu.Item asChild className={ROW}>
          <a href={biosHref(!!user?.isAdmin)}>
            <Microchip />
            <span className="flex-1">BIOS files</span>
            {biosMissing > 0 && <span className="text-xs text-amber-300 tabular-nums">{biosMissing} missing</span>}
          </a>
        </DropdownMenu.Item>
      </MenuEntry>
      {shape === "dock" && <div className="mx-2 my-1 h-px bg-white/10" />}
      <AccountMenu shape={shape} user={user} systems={systems} onMenu={onMenu} />
      {user?.isAdmin && (
        <MenuEntry
          icon={<Settings />}
          label="Admin"
          heading="Admin"
          current={section === "admin"}
          shape={shape}
          onOpenChange={onMenu}
        >
          <AdminMenu flat={shape === "bar"} />
        </MenuEntry>
      )}
    </>
  );
}

type AccountMenuProps = Omit<EntriesProps, "section">;

/** The account menu, as the Android app's: always there, user loaded or not (signing out must not
 *  wait for the server to answer). Music and the screensaver change in place, the menu open. */
function AccountMenu({ shape, user, systems, onMenu }: AccountMenuProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [tvOpen, setTvOpen] = useState(false);
  const [controllersOpen, setControllersOpen] = useState(false);
  const music = usePref("music");
  const screensaver = usePref("screensaverMinutes");
  const name = user?.username;
  return (
    <>
      <MenuEntry
        icon={
          shape === "dock" && name ? (
            <span className="grid size-7 place-items-center rounded-full bg-accent text-[10px] font-bold text-white">
              {initials(name)}
            </span>
          ) : (
            <LogOut />
          )
        }
        label={name ?? "Account"}
        heading={name ? `Signed in as ${name}` : "Signed in"}
        current={false}
        shape={shape}
        onOpenChange={onMenu}
      >
        <DropdownMenu.Item
          className={ROW}
          onSelect={(e) => {
            e.preventDefault();
            setPref("music", !music);
          }}
        >
          <Music /> {music ? "Music: on" : "Music: off"}
        </DropdownMenu.Item>
        <DropdownMenu.Item
          className={ROW}
          onSelect={(e) => {
            e.preventDefault();
            setPref("screensaverMinutes", nextScreensaver(screensaver));
          }}
        >
          <Play /> {screensaverLabel(screensaver)}
        </DropdownMenu.Item>
        <DropdownMenu.Item className={ROW} onSelect={() => setControllersOpen(true)}>
          <Gamepad2 /> Controllers
        </DropdownMenu.Item>
        <DropdownMenu.Item className={ROW} onSelect={() => setFiltersOpen(true)}>
          <Monitor /> Display filters
        </DropdownMenu.Item>
        <DropdownMenu.Item className={ROW} disabled={!name} onSelect={() => setTvOpen(true)}>
          <Tv /> Sign in a TV
        </DropdownMenu.Item>
        <DropdownMenu.Item className={ROW} onSelect={() => void endSignIn()}>
          <LogOut /> Sign out
        </DropdownMenu.Item>
      </MenuEntry>
      <DisplayFiltersDialog open={filtersOpen} onOpenChange={setFiltersOpen} systems={systems} />
      {controllersOpen && <ControllersOverlay onClose={() => setControllersOpen(false)} />}
      {name && <SignInTvDialog open={tvOpen} onOpenChange={setTvOpen} name={name} />}
    </>
  );
}

type AdminRowProps = { item: AdminNavItem; active: boolean };

/** One admin page in the menu, lit when it is the page shown. */
function AdminRow({ item, active }: AdminRowProps) {
  const Icon = item.icon;
  return (
    <DropdownMenu.Item asChild className={cn(ROW, active && "text-white")}>
      <a href={item.href} title={item.title} aria-current={active ? "page" : undefined}>
        <Icon /> {item.label}
      </a>
    </DropdownMenu.Item>
  );
}

type AdminMenuProps = { flat?: boolean };

/** The admin menu (`ADMIN_NAV_GROUPS`, the one list): a submenu per section, or the page itself
 *  where a section has one; the section of the page shown is lit. On a phone (`flat`), where a
 *  submenu would open off the screen, sections are headings instead, as the systems' makers. */
function AdminMenu({ flat = false }: AdminMenuProps) {
  const here = typeof location === "undefined" ? "" : location.pathname;
  const current = findAdminNavItem(here)?.href;
  const currentGroup = findAdminNavGroup(here)?.id;
  if (flat) {
    return ADMIN_NAV_GROUPS.map((group) => (
      <DropdownMenu.Group key={group.id}>
        <DropdownMenu.Label className="px-4 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
          {group.label}
        </DropdownMenu.Label>
        {group.items.map((item) => (
          <AdminRow key={item.href} item={item} active={item.href === current} />
        ))}
      </DropdownMenu.Group>
    ));
  }
  return ADMIN_NAV_GROUPS.map((group) => {
    if (group.items.length === 1) {
      const [item] = group.items;
      return <AdminRow key={group.id} item={item} active={item.href === current} />;
    }
    const Icon = group.icon;
    return (
      <DropdownMenu.Sub key={group.id}>
        <DropdownMenu.SubTrigger className={cn(ROW, group.id === currentGroup && "text-white")}>
          <Icon />
          <span className="flex-1">{group.label}</span>
          <ChevronRight className="text-slate-500" />
        </DropdownMenu.SubTrigger>
        <DropdownMenu.Portal>
          <DropdownMenu.SubContent sideOffset={4} collisionPadding={8} className={PANE}>
            {group.items.map((item) => (
              <AdminRow key={item.href} item={item} active={item.href === current} />
            ))}
          </DropdownMenu.SubContent>
        </DropdownMenu.Portal>
      </DropdownMenu.Sub>
    );
  });
}

/** How long the pointer rests on the dock before it opens, so crossing it does not flash it. */
const HOVER_INTENT_MS = 120;

type SideNavProps = { section: Section };

export default function SideNav({ section }: SideNavProps) {
  const user = useQuery(q.viewer()).data?.user ?? null;
  const systems = useQuery(q.systems()).data ?? [];
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [menus, setMenus] = useState(0);
  const intent = useRef(0);
  const brand = useRef<HTMLAnchorElement>(null);

  // Where the brand ends, for a header on its line (`BRAND_LINE`): measured, as its width is the
  // font's. Before paint, so a header never draws under the brand first.
  useLayoutEffect(() => {
    const el = brand.current;
    if (!el) return;
    const root = document.documentElement;
    const measure = () => {
      const { right, width } = el.getBoundingClientRect();
      // Hidden on a phone (no width): the header there has a line of its own.
      if (width) root.style.setProperty(BRAND_END, `${right}px`);
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(el);
    return () => {
      resize.disconnect();
      root.style.removeProperty(BRAND_END);
    };
  }, []);

  // Stays open while one of its menus is.
  const onMenu = (open: boolean) => setMenus((n) => Math.max(0, n + (open ? 1 : -1)));
  const open = hovered || focused || menus > 0;

  return (
    <>
      {/* The brand, in the corner above the dock. */}
      <a
        ref={brand}
        href="/"
        aria-label="SovEmu home"
        className="fixed top-4 left-4 z-40 hidden items-center gap-2 text-lg font-black tracking-tight text-white drop-shadow md:flex"
      >
        <img src="/sovemu-mark.svg" alt="" className="h-7 w-auto" />
        <span>
          Sov<span className="text-accent">Emu</span>
        </span>
      </a>

      {/* The dock: centred on the viewport's height, clear of the brand. */}
      <div className="pointer-events-none fixed inset-y-0 left-0 z-40 hidden grid-rows-[minmax(4.5rem,1fr)_auto_1fr] md:grid">
        <nav
          aria-label="Main navigation"
          data-open={open}
          onMouseEnter={() => {
            clearTimeout(intent.current);
            intent.current = window.setTimeout(() => setHovered(true), HOVER_INTENT_MS);
          }}
          onMouseLeave={() => {
            clearTimeout(intent.current);
            setHovered(false);
          }}
          onFocus={(e) => setFocused(e.target.matches(":focus-visible"))}
          onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocused(false)}
          className="group/dock pointer-events-auto row-start-2 ml-2.5 flex w-max flex-col gap-1 rounded-3xl border border-white/10 bg-surface/90 p-0.5 shadow-xl backdrop-blur-md"
        >
          <Entries shape="dock" section={section} user={user} systems={systems} onMenu={onMenu} />
        </nav>
      </div>

      {/* A phone: the same entries along the bottom. */}
      <nav
        aria-label="Main navigation"
        className="fixed inset-x-0 bottom-0 z-40 flex h-14 items-stretch gap-1 border-t border-white/10 bg-surface/95 px-1 py-1 backdrop-blur-md md:hidden"
      >
        <Entries shape="bar" section={section} user={user} systems={systems} onMenu={onMenu} />
      </nav>
    </>
  );
}

/** Space for the navigation: the dock's column on a monitor, the tab bar on a phone. */
export const NAV_SPACE = "md:pl-16 pb-14 md:pb-0";

/** The CSS variable holding where the brand ends, from the window's left edge. */
const BRAND_END = "--brand-end";

/**
 * A screen's header on the brand's line, after it and centred on it, as the Android app's
 * headers are (beside the dock, md and up; a phone has no brand, and the header keeps its own
 * line). For a header at the very top of its page (the page has no top padding from md up) that
 * starts 6rem from the window's left edge: the dock's column and a 2rem gutter. The line is
 * 3.75rem tall, its middle the brand's (1rem down, 1.75rem tall).
 */
export const BRAND_LINE = "md:h-15 md:pl-[max(0px,calc(var(--brand-end,7.5rem)_+_1.5rem_-_6rem))]";
