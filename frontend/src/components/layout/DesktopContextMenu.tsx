"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useCustomization } from "@/context/CustomizationContext";

/* Desktop OS theme: the desktop right-click menu (Refresh, Next wallpaper, Open search, Personalize).
 * Items, order, size and look match the 21st.dev "desktop-os" component. Only active on that theme. */

export const DOS_WALLPAPERS = ["Banner", "Bloom", "Aurora", "Dune", "Graphite"];
const KEY = "desktop_os_wallpaper";

export function applyDosWallpaper(i: number) {
  document.documentElement.setAttribute("data-dos-wp", String(((i % 5) + 5) % 5));
}

export function DesktopContextMenu({ onOpenSearch }: { onOpenSearch: () => void }) {
  const { settings } = useCustomization();
  const router = useRouter();
  const active = settings?.ui_theme === "desktop-os";
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  // restore saved wallpaper while the theme is on
  useEffect(() => {
    if (!active) return;
    applyDosWallpaper(parseInt(localStorage.getItem(KEY) || "0", 10) || 0);
  }, [active]);

  const nextWallpaper = useCallback(() => {
    const cur = parseInt(document.documentElement.getAttribute("data-dos-wp") || "0", 10) || 0;
    const n = (cur + 1) % DOS_WALLPAPERS.length;
    localStorage.setItem(KEY, String(n));
    applyDosWallpaper(n);
  }, []);

  useEffect(() => {
    if (!active) return;
    const onMenu = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      // keep the browser menu on text fields, links, selected text and images
      if (t.closest("input, textarea, select, a, button, img, video, [contenteditable='true'], [role='dialog'], [role='menu'], table")) return;
      if (window.getSelection()?.toString()) return;
      e.preventDefault();
      setMenu({ x: Math.min(e.clientX, window.innerWidth - 220), y: Math.min(e.clientY, window.innerHeight - 230) });
    };
    const close = (e: Event) => {
      if (!(e.target as HTMLElement).closest?.("[data-dos-menu]")) setMenu(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    document.addEventListener("contextmenu", onMenu);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", () => setMenu(null), true);
    return () => {
      document.removeEventListener("contextmenu", onMenu);
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [active]);

  if (!active || !menu) return null;

  const items = [
    { l: "Refresh", k: "F5", f: () => window.location.reload() },
    { l: "Next wallpaper", k: "", f: nextWallpaper },
    { l: "", k: "", f: () => {} },
    { l: "Open Search", k: "Alt K", f: onOpenSearch },
    { l: "Personalize", k: "", f: () => router.push("/addons/customization") },
  ];

  return (
    <div
      data-dos-menu
      role="menu"
      className="dos-menu"
      style={{ left: menu.x, top: menu.y }}
    >
      {items.map((it, i) =>
        it.l ? (
          <button
            key={i}
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              it.f();
            }}
          >
            {it.l}
            <span>{it.k}</span>
          </button>
        ) : (
          <div key={i} className="dos-menu-sep" />
        ),
      )}
    </div>
  );
}
