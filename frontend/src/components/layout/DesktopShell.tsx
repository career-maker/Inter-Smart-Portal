"use client";

import * as React from "react";
import ReactDOM from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { useCustomization } from "@/context/CustomizationContext";
import { useAuthStore } from "@/store/auth";
import { resolveCustomizationAssetUrl } from "@/services/customization";

/* Desktop OS theme shell (21st.dev "desktop-os"): desktop icons, bottom taskbar with Start + pinned apps + clock,
 * Start menu with search, and the window title bar (minimize / maximize / close) for the page window.
 * Window state lives on <html data-dos-win="normal|max|min"> so the theme CSS can lay the page out as a window. */

export type DosItem = { href: string; label: string; icon: React.ElementType; pinned?: boolean; children?: { href: string; label: string }[] };

type Jump = { a: DosItem; x: number; y: number; above: boolean } | null;
const hasKids = (a: DosItem) => (a.children?.length || 0) > 1;

/* Sub-menu flyout for an app that has several pages (the old sidebar groups) */
function JumpMenu({ jump, onPick, onClose }: { jump: Jump; onPick: (href: string) => void; onClose: () => void }) {
  React.useEffect(() => {
    if (!jump) return;
    const down = (e: Event) => { if (!(e.target as HTMLElement).closest?.("[data-dos-jump]")) onClose(); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", down); document.removeEventListener("keydown", esc); };
  }, [jump, onClose]);
  if (!jump) return null;
  const left = Math.max(8, Math.min(jump.x, window.innerWidth - 248));
  const pos: React.CSSProperties = jump.above ? { left, bottom: window.innerHeight - jump.y + 8 } : { left, top: Math.max(8, Math.min(jump.y, window.innerHeight - 340)) };
  return (
    <div data-dos-jump className="dos-jump" style={pos} role="menu">
      <div className="dos-jump-h">{jump.a.label}</div>
      {jump.a.children!.map((c) => (
        <button key={c.href + c.label} type="button" role="menuitem" onClick={() => onPick(c.href)}>{c.label}</button>
      ))}
    </div>
  );
}

const HUES = [214, 268, 152, 24, 336, 220, 190, 40];
const hueOf = (i: number) => HUES[i % HUES.length];

function setWin(v: "normal" | "max" | "min") {
  document.documentElement.setAttribute("data-dos-win", v);
  window.dispatchEvent(new Event("dos-win"));
}
function useWin() {
  const [w, setW] = React.useState("normal");
  React.useEffect(() => {
    const f = () => setW(document.documentElement.getAttribute("data-dos-win") || "normal");
    f();
    window.addEventListener("dos-win", f);
    return () => window.removeEventListener("dos-win", f);
  }, []);
  return w;
}
function useActive() {
  const { settings } = useCustomization();
  return settings?.ui_theme === "desktop-os";
}

export function AppTile({ Icon, hue, size = 32 }: { Icon: React.ElementType; hue: number; size?: number }) {
  return (
    <span
      className="dos-tile"
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.26,
        background: `linear-gradient(150deg, hsl(${hue} 95% 66%) 0%, hsl(${hue + 14} 88% 52%) 55%, hsl(${hue + 28} 85% 40%) 100%)`,
        boxShadow: `inset 0 1px 0 rgba(255,255,255,.45), inset 0 -1px 2px rgba(0,0,0,.18), 0 ${size * 0.05}px ${size * 0.15}px hsl(${hue} 80% 30% / .35)`,
      }}
    >
      <span className="dos-tile-gloss" />
      <Icon style={{ width: size * 0.54, height: size * 0.54, position: "relative", color: "#fff", strokeWidth: 1.9 }} />
    </span>
  );
}

export function DesktopShell({ apps, all }: { apps: DosItem[]; all: DosItem[] }) {
  const active = useActive();
  const router = useRouter();
  const pathname = usePathname();
  const user = useAuthStore((s) => s.user) as any;
  const win = useWin();
  const [start, setStart] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [sel, setSel] = React.useState("");
  const [folder, setFolder] = React.useState(null as DosItem | null);
  const [jump, setJump] = React.useState(null as Jump);
  const { settings } = useCustomization();
  const [now, setNow] = React.useState(() => new Date());
  const [vw, setVw] = React.useState(1280);

  React.useEffect(() => {
    if (!active) return;
    if (!document.documentElement.getAttribute("data-dos-win")) setWin("normal");
    const t = setInterval(() => setNow(new Date()), 10000);
    const r = () => {
      setVw(window.innerWidth);
      // desktop icons fill columns down the left; windows and widgets start to the right of them
      const rows = Math.max(1, Math.floor((window.innerHeight - 64) / 98));
      const cols = Math.max(1, Math.ceil(apps.length / rows));
      document.documentElement.style.setProperty("--dos-icons-w", cols * 88 + 16 + "px");
    };
    r();
    window.addEventListener("resize", r);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setStart(false);
    window.addEventListener("keydown", esc);
    return () => {
      clearInterval(t);
      window.removeEventListener("resize", r);
      window.removeEventListener("keydown", esc);
    };
  }, [active, apps.length]);

  // the Dashboard is the desktop itself (widgets on the wallpaper); every other page is a window
  React.useEffect(() => {
    if (!active) return;
    document.documentElement.setAttribute("data-dos-desk", pathname === "/dashboard" ? "1" : "0");
    if (document.documentElement.getAttribute("data-dos-win") === "min" && pathname !== "/dashboard") setWin("normal");
  }, [active, pathname]);

  const isCurrent = (href: string) => pathname === href || (href !== "/dashboard" && pathname.startsWith(href + "/"));
  const open = (href: string) => {
    setStart(false);
    setSel("");
    setWin(document.documentElement.getAttribute("data-dos-win") === "max" ? "max" : "normal");
    if (!isCurrent(href)) router.push(href);
  };

  const clickApp = (a: DosItem, el: HTMLElement, above: boolean) => {
    if (!hasKids(a)) return open(a.href);
    const r = el.getBoundingClientRect();
    setSel("");
    setJump({ a, x: above ? r.left : r.right + 8, y: above ? r.top : r.top, above });
  };

  if (!active) return null;

  // hero banner video as the desktop wallpaper (same source rules as the dashboard hero)
  const xmas = settings?.season_celebration === "christmas";
  const bannerUrl = xmas ? "/videos/christmas-banner.mp4" : resolveCustomizationAssetUrl(settings?.welcome_banner_url || "/welcome-banner-bg.jpg");
  const bannerIsVideo = xmas || settings?.welcome_banner_media_type === "video" || /\.(mp4|webm|ogg|mov)($|\?)/i.test(bannerUrl);

  const cap = Math.max(1, vw < 768 ? Math.floor((vw - 56 - 190 - 64) / 43) : Math.floor((vw - 268 - 330) / 43));
  const q = query.trim().toLowerCase();
  const results = q ? all.filter((a) => a.label.toLowerCase().includes(q)) : [];
  const name = user ? [user.first_name, user.last_name].filter(Boolean).join(" ") || user.name || "User" : "User";
  const ini = name.split(/\s+/).map((p: string) => p[0]).join("").slice(0, 2).toUpperCase();

  return (
    <div className="dos-shell" onPointerDown={(e) => { const t = e.target as HTMLElement; if (start && !t.closest("[data-dos-fly]") && !t.closest("[data-dos-start]")) setStart(false); if (!t.closest("[data-dos-icon]")) setSel(""); }}>
      {bannerIsVideo && ReactDOM.createPortal(
        <div className="dos-wp" aria-hidden>
          <video key={bannerUrl} autoPlay muted loop playsInline preload="auto" onLoadedMetadata={(e) => { e.currentTarget.play().catch(() => {}); }}>
            <source src={bannerUrl} type={bannerUrl.endsWith(".webm") ? "video/webm" : "video/mp4"} />
          </video>
        </div>,
        document.body,
      )}
      <JumpMenu jump={jump} onClose={() => setJump(null)} onPick={(href) => { setJump(null); open(href); }} />

      {/* desktop icons */}
      <div className="dos-icons">
        {apps.map((a, i) => (
          <button
            key={a.href}
            type="button"
            data-dos-icon
            onPointerDown={() => setSel(a.href)}
            onClick={(e) => clickApp(a, e.currentTarget, false)}
            className="dos-icon"
            data-sel={sel === a.href ? "1" : "0"}
            style={{ animationDelay: `${i * 30}ms` }}
          >
            <AppTile Icon={a.icon} hue={hueOf(i)} size={42} />
            <span>{a.label}</span>
          </button>
        ))}
      </div>

      {/* taskbar: Start + pinned apps (search and tray come from the portal header) */}
      <div className="dos-tb">
        <button type="button" data-dos-start aria-label="Start" title="Start" className="dos-tbbtn" data-on={start ? "1" : "0"} onClick={() => { setQuery(""); setFolder(null); setStart((s) => !s); }}>
          <svg width="20" height="20" viewBox="0 0 24 24">
            <defs>
              <linearGradient id="dos-sg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="hsl(214 95% 66%)" />
                <stop offset="1" stopColor="hsl(214 90% 46%)" />
              </linearGradient>
            </defs>
            <rect x="2" y="2" width="13" height="13" rx="4" fill="url(#dos-sg)" opacity=".55" />
            <rect x="9" y="9" width="13" height="13" rx="4" fill="url(#dos-sg)" />
          </svg>
        </button>
        <div className="dos-apps">
          {apps.slice(0, cap).map((a, i) => {
            const cur = isCurrent(a.href);
            const focused = cur && win !== "min" && pathname !== "/dashboard";
            return (
              <button
                key={a.href}
                type="button"
                title={a.label}
                aria-label={a.label}
                className="dos-tbbtn"
                data-on={focused ? "1" : "0"}
                onClick={(e) => (focused ? setWin("min") : clickApp(a, e.currentTarget, true))}
              >
                <AppTile Icon={a.icon} hue={hueOf(i)} size={24} />
                {cur && <span className="dos-ind" data-focus={focused ? "1" : "0"} />}
              </button>
            );
          })}
        </div>
      </div>

      {/* clock (tray) */}
      <div className="dos-clock" aria-label="Clock">
        <span>{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
        <span>{now.toLocaleDateString([], { day: "2-digit", month: "2-digit", year: "numeric" })}</span>
      </div>

      {/* start menu */}
      {start && (
        <div data-dos-fly className="dos-start">
          <div className="dos-start-search">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M20 20l-4.8-4.8" /></svg>
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && results[0] && open(results[0].href)}
              placeholder="Search for apps, pages and settings"
            />
          </div>
          <div className="dos-start-body">
            {!q && folder ? (
              <>
                <button type="button" className="dos-back" onClick={() => setFolder(null)}>‹ All apps</button>
                <div className="dos-sec">{folder.label}</div>
                {folder.children!.map((c, i) => (
                  <button key={c.href + c.label} type="button" className="dos-row" onClick={() => open(c.href)}>
                    <AppTile Icon={folder.icon} hue={hueOf(i)} size={28} />
                    <span><b>{c.label}</b></span>
                  </button>
                ))}
              </>
            ) : q ? (
              <>
                <div className="dos-sec">{results.length ? "Best match" : "No results"}</div>
                {results.map((a, i) => (
                  <button key={a.href} type="button" className="dos-row" data-first={i === 0 ? "1" : "0"} onClick={() => open(a.href)}>
                    <AppTile Icon={a.icon} hue={hueOf(i)} size={32} />
                    <span><b>{a.label}</b><small>App</small></span>
                    {i === 0 && <em>Enter ↵</em>}
                  </button>
                ))}
              </>
            ) : (
              <>
                <div className="dos-sec">Pinned</div>
                <div className="dos-grid">
                  {apps.map((a, i) => (
                    <button key={a.href} type="button" className="dos-pin" onClick={() => (hasKids(a) ? setFolder(a) : open(a.href))}>
                      <AppTile Icon={a.icon} hue={hueOf(i)} size={32} />
                      <span>{a.label}</span>
                    </button>
                  ))}
                </div>
                <div className="dos-sec" style={{ marginTop: 20 }}>Recommended</div>
                <div className="dos-rec">
                  {all.slice(0, 6).map((a, i) => (
                    <button key={a.href} type="button" className="dos-row" onClick={() => open(a.href)}>
                      <AppTile Icon={a.icon} hue={hueOf(i + 2)} size={28} />
                      <span><b>{a.label}</b></span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          <div className="dos-start-foot">
            <span className="dos-av">{ini}</span>
            <span><b>{name}</b>{user?.email && <small>{user.email}</small>}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/* Window title bar: sits at the top of the page window (inside #dos-window) */
export function DesktopTitleBar({ items }: { items: DosItem[] }) {
  const active = useActive();
  const pathname = usePathname();
  const router = useRouter();
  const win = useWin();
  if (!active || pathname === "/dashboard") return null;
  const cur = [...items].sort((a, b) => b.href.length - a.href.length).find((a) => pathname === a.href || pathname.startsWith(a.href + "/"));
  const label = cur?.label || pathname.split("/").filter(Boolean).pop()?.replace(/[-_]/g, " ") || "Portal";
  const Icon = cur?.icon;
  return (
    <div className="dos-titlebar" onDoubleClick={() => setWin(win === "max" ? "normal" : "max")}>
      <div className="dos-title">
        {Icon && <AppTile Icon={Icon} hue={214} size={16} />}
        <span>{label}</span>
      </div>
      <div className="dos-caps" onDoubleClick={(e) => e.stopPropagation()}>
        <button type="button" aria-label="Minimize" title="Minimize" onClick={() => setWin("min")}>
          <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 5h10" stroke="currentColor" strokeWidth="1" /></svg>
        </button>
        <button type="button" aria-label={win === "max" ? "Restore" : "Maximize"} title={win === "max" ? "Restore" : "Maximize"} onClick={() => setWin(win === "max" ? "normal" : "max")}>
          {win === "max" ? (
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1"><rect x=".5" y="2.5" width="7" height="7" rx="1" /><path d="M2.5 2.5V1.5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1" /></svg>
          ) : (
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1"><rect x=".5" y=".5" width="9" height="9" rx="1.2" /></svg>
          )}
        </button>
        <button type="button" aria-label="Close" title="Close" data-danger onClick={() => { setWin("min"); if (pathname !== "/dashboard") router.push("/dashboard"); }}>
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"><path d="M1 1l8 8M9 1L1 9" /></svg>
        </button>
      </div>
    </div>
  );
}

/* Phones and tablets: the desktop home screen is an icon grid inside the page flow (shown on the Dashboard and when minimized) */
export function DesktopHomeGrid({ apps }: { apps: DosItem[] }) {
  const active = useActive();
  const router = useRouter();
  const [jump, setJump] = React.useState(null as Jump);
  if (!active) return null;
  const go = (href: string) => { setWin("normal"); setJump(null); router.push(href); };
  return (
    <div className="dos-homegrid">
      <JumpMenu jump={jump} onClose={() => setJump(null)} onPick={go} />
      {apps.map((a, i) => (
        <button
          key={a.href}
          type="button"
          className="dos-icon"
          onClick={(e) => {
            if (hasKids(a)) { const r = e.currentTarget.getBoundingClientRect(); setJump({ a, x: r.left, y: r.bottom + 4, above: false }); }
            else go(a.href);
          }}
        >
          <AppTile Icon={a.icon} hue={hueOf(i)} size={46} />
          <span>{a.label}</span>
        </button>
      ))}
    </div>
  );
}
