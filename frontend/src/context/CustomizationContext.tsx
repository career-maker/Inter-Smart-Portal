"use client";

import React, { createContext, useContext, useEffect, useMemo, useState, useCallback } from "react";
import {
  CustomizationSettings,
  DEFAULT_CUSTOMIZATION_SETTINGS,
  customizationApi,
  resolveCustomizationAssetUrl,
  normalizeCustomizationSettings,
  withPersonalTheme,
  RECENT_LAYOUT,
} from "@/services/customization";
import { readableOn } from "@/lib/utils";
import { useAuthStore } from "@/store/auth";

interface CustomizationContextValue {
  settings: CustomizationSettings;
  loading: boolean;
  updateSettings: (newSettings: Partial<CustomizationSettings>) => Promise<void>;
  resetSettings: () => Promise<void>;
  setPreviewSettings: (preview: Partial<CustomizationSettings>) => void;
  resetPreview: () => void;
}

const CustomizationContext = createContext<CustomizationContextValue | undefined>(undefined);

const GOOGLE_FONTS_MAP: Record<string, string> = {
  Inter: "https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap",
  Roboto: "https://fonts.googleapis.com/css2?family=Roboto:wght@300;400;500;700&display=swap",
  Outfit: "https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800&display=swap",
  Poppins: "https://fonts.googleapis.com/css2?family=Poppins:wght@300;400;500;600;700&display=swap",
  "Plus Jakarta Sans": "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@300;400;500;600;700;800&display=swap",
  Montserrat: "https://fonts.googleapis.com/css2?family=Montserrat:wght@300;400;500;600;700&display=swap",
  "Open Sans": "https://fonts.googleapis.com/css2?family=Open+Sans:wght@300;400;600;700&display=swap",
  Lato: "https://fonts.googleapis.com/css2?family=Lato:wght@300;400;700&display=swap",
  Nunito: "https://fonts.googleapis.com/css2?family=Nunito:wght@300;400;600;700&display=swap",
  "DM Sans": "https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&display=swap",
};

// Season Celebration: Christmas red and white palette, overrides the saved colours while active
const CHRISTMAS_PALETTE: Partial<CustomizationSettings> = {
  header_bg_color: "#C8102E",
  header_text_color: "#FFFFFF",
  sidebar_bg_color: "#B3122A",
  sidebar_hover_color: "#D42A41",
  sidebar_active_color: "#8F0A1E",
  primary_color: "#C8102E",
  hover_color: "#A50E27",
  active_color: "#D91E3A",
  dark_text_color: "#3B0A10",
  light_bg_color: "#FFF7F7",
  card_bg_color: "#FFFFFF",
  border_color: "#F5C6CC",
  sub_header_bg: "#FFFFFF",
  sub_header_active_color: "#C8102E",
};

const LOCAL_STORAGE_KEY = "intersmart_portal_customization";

export function CustomizationProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<CustomizationSettings>(() => {
    if (typeof window !== "undefined") {
      try {
        const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (cached) {
          return normalizeCustomizationSettings(JSON.parse(cached));
        }
      } catch (e) {
        // Ignore JSON parse errors
      }
    }
    return DEFAULT_CUSTOMIZATION_SETTINGS;
  });

  const [activeSettings, setActiveSettings] = useState<CustomizationSettings>(settings);
  const [loading, setLoading] = useState(true);
  // A person's own theme covers the company's on their login only. A Super Admin always sees the company theme, which is what they change.
  const personalTheme = useAuthStore((s) => (s.isAuthenticated && s.user?.role !== "Super Admin" ? s.user?.ui_theme : null));
  const shownSettings = useMemo(() => withPersonalTheme(activeSettings, personalTheme), [activeSettings, personalTheme]);

  // Apply CSS Variables & Fonts to document root
  const applyStyles = useCallback((savedConf: CustomizationSettings) => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const christmas = savedConf.season_celebration === "christmas";
    const conf = christmas ? { ...savedConf, ...CHRISTMAS_PALETTE } : savedConf;
    if (christmas) root.style.setProperty("--portal-secondary", CHRISTMAS_PALETTE.primary_color as string);
    else root.style.removeProperty("--portal-secondary");

    // 1. Font Family & Google Font Link injection
    const fontName = conf.font_family || "Inter";
    const fontValue = fontName === "Inter"
      ? 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
      : `"${fontName}", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;

    root.style.setProperty("--portal-font-family", fontValue);

    // Inter is the base family and also the fallback for hardcoded styles: always load it.
    if (!document.getElementById("google-font-inter")) {
      const link = document.createElement("link");
      link.id = "google-font-inter";
      link.rel = "stylesheet";
      link.href = GOOGLE_FONTS_MAP.Inter;
      document.head.appendChild(link);
    }

    if (GOOGLE_FONTS_MAP[fontName]) {
      const linkId = `google-font-${fontName.toLowerCase().replace(/\s+/g, "-")}`;
      if (!document.getElementById(linkId)) {
        const link = document.createElement("link");
        link.id = linkId;
        link.rel = "stylesheet";
        link.href = GOOGLE_FONTS_MAP[fontName];
        document.head.appendChild(link);
      }
    }

    // 2. Header, Sidebar & Brand Colors (Green / Teal System)
    const headerBg = conf.header_bg_color || "#0F766E";
    const headerText = conf.header_text_color || "#FFFFFF";
    const primaryColor = conf.primary_color || headerBg || "#0F766E";
    const hoverColor = conf.hover_color || "#138A80";
    const activeColor = conf.active_color || "#14A092";
    const darkTextColor = conf.dark_text_color || "#093E3A";
    const lightBg = conf.light_bg_color || "#E6F8F6";
    const cardBg = conf.card_bg_color || "#F2FCFB";
    const borderColor = conf.border_color || "#CBEFEA";
    const sidebarBg = conf.sidebar_bg_color || "#093E3A";
    const sidebarHover = conf.sidebar_hover_color || hoverColor;
    const sidebarActive = conf.sidebar_active_color || activeColor;

    root.style.setProperty("--portal-header-bg", headerBg);
    root.style.setProperty("--portal-header-text", headerText);
    root.style.setProperty("--portal-sidebar-bg", sidebarBg);
    root.style.setProperty("--portal-sidebar-hover", sidebarHover);
    root.style.setProperty("--portal-sidebar-active", sidebarActive);

    // The chosen colours under names no theme overrides, with readable text for each (used by the Register and Analytics Bento themes).
    root.style.setProperty("--cz-header", headerBg);
    root.style.setProperty("--cz-sidebar", sidebarBg);
    root.style.setProperty("--cz-sidebar-hover", sidebarHover);
    root.style.setProperty("--cz-sidebar-active", sidebarActive);
    root.style.setProperty("--cz-primary", primaryColor);
    root.style.setProperty("--cz-primary-hover", hoverColor);
    const on = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? readableOn(c) : "#ffffff");
    const light = (c: string) => on(c) === "#000000";
    root.style.setProperty("--cz-header-on", on(headerBg) === on(headerText) ? on(headerBg) : headerText);
    root.style.setProperty("--cz-header-invert", light(headerBg) ? "0" : "1");
    root.style.setProperty("--cz-sidebar-on", on(sidebarBg));
    root.style.setProperty("--cz-sidebar-invert", light(sidebarBg) ? "0" : "1");
    root.style.setProperty("--cz-sidebar-mark", light(sidebarBg) ? "#8A5A00" : "#F7C64A");
    root.style.setProperty("--cz-sidebar-hover-on", on(sidebarHover));
    root.style.setProperty("--cz-sidebar-active-on", on(sidebarActive));
    root.style.setProperty("--cz-primary-on", on(primaryColor));
    root.style.setProperty("--cz-cover-dark", !light(headerBg) ? headerBg : !light(sidebarBg) ? sidebarBg : "#1B2D4A");

    // 3. Primary / Accent & Semantic Color Palette
    root.style.setProperty("--portal-primary-color", primaryColor);
    root.style.setProperty("--portal-hover-color", hoverColor);
    root.style.setProperty("--portal-active-color", activeColor);
    root.style.setProperty("--portal-dark-text", darkTextColor);
    root.style.setProperty("--portal-secondary-text", conf.secondary_text_color || "#52525B");
    root.style.setProperty("--portal-muted-text", conf.muted_text_color || "#71717A");
    root.style.setProperty("--portal-light-bg", lightBg);
    root.style.setProperty("--portal-card-bg", cardBg);
    root.style.setProperty("--portal-border-color", borderColor);

    // 4. Update core theme tokens for Tailwind & Semantic components
    root.style.setProperty("--background", lightBg);
    root.style.setProperty("--card", cardBg);
    root.style.setProperty("--border", borderColor);
    root.style.setProperty("--primary", primaryColor);
    root.style.setProperty("--foreground", darkTextColor);
    root.style.setProperty("--sidebar", sidebarBg);
    root.style.setProperty("--sidebar-primary", sidebarActive);
    root.style.setProperty("--sidebar-accent", sidebarHover);
    root.style.setProperty("--sidebar-border", borderColor);
    root.style.setProperty("--ring", primaryColor);

    // 5. Font Sizes & Scales
    const bodySize = conf.body_font_size ? (conf.body_font_size.endsWith("px") ? conf.body_font_size : `${conf.body_font_size}px`) : "12px";
    const descSize = conf.description_font_size ? (conf.description_font_size.endsWith("px") ? conf.description_font_size : `${conf.description_font_size}px`) : "13px";
    root.style.setProperty("--portal-body-size", bodySize);
    root.style.setProperty("--portal-desc-size", descSize);

    let headingMultiplier = "1";
    switch (conf.heading_scale) {
      case "compact":
        headingMultiplier = "0.9";
        break;
      case "large":
        headingMultiplier = "1.15";
        break;
      case "extra-large":
        headingMultiplier = "1.3";
        break;
      default:
        headingMultiplier = "1";
    }
    root.style.setProperty("--portal-heading-multiplier", headingMultiplier);
    // 6. Border Radius & Component Styling
    root.style.setProperty("--portal-radius", conf.border_radius || "12px");

    // 7. Sub-header Navigation Colors
    root.style.setProperty("--portal-sub-header-bg", conf.sub_header_bg || "#ffffff");
    root.style.setProperty("--portal-sub-header-active", conf.sub_header_active_color || primaryColor);

    // "jira" reuses the recent layout (data-ui-theme="recent") and restyles it through data-ui-skin.
    const themeId = conf.ui_theme || "recent";
    root.setAttribute("data-ui-theme", RECENT_LAYOUT.includes(themeId) && themeId !== "modern" ? "recent" : themeId);
    root.setAttribute("data-ui-skin", themeId === "jira" ? "jira" : RECENT_LAYOUT.includes(themeId) && themeId !== "modern" ? "vercel" : "");
    // Rules that are too slow to keep loaded for the other themes (see themes.css, "Planner: side popups").
    const drawers = document.getElementById("planner-drawers-css");
    if (themeId !== "planner") drawers?.remove();
    else if (!drawers) {
      const sheet = document.createElement("link");
      sheet.id = "planner-drawers-css";
      sheet.rel = "stylesheet";
      sheet.href = "/css/planner-drawers.css";
      document.head.appendChild(sheet);
    }
    // Dark Bento stands on Bento Dark's dark-surface rules (data-bento) and restyles them through data-darkbento.
    if (themeId === "bento-dark" || themeId === "dark-bento") root.setAttribute("data-bento", "dark"); else root.removeAttribute("data-bento");
    if (themeId === "dark-bento") root.setAttribute("data-darkbento", "on"); else root.removeAttribute("data-darkbento");
    if (themeId === "dark-bento" && !document.getElementById("google-font-manrope")) {
      const manrope = document.createElement("link");
      manrope.id = "google-font-manrope";
      manrope.rel = "stylesheet";
      manrope.href = "https://fonts.googleapis.com/css2?family=Manrope:wght@300;400;500;600;700&display=swap";
      document.head.appendChild(manrope);
    }
    if (themeId === "desktop-os") root.setAttribute("data-desktop", "os"); else { root.removeAttribute("data-desktop"); root.removeAttribute("data-dos-wp"); }
    if (themeId === "media-vault") root.setAttribute("data-vault", "on"); else root.removeAttribute("data-vault");
    if (themeId === "register") root.setAttribute("data-register", "on"); else root.removeAttribute("data-register");
    if (themeId === "analytics-bento") root.setAttribute("data-analytics", "on"); else root.removeAttribute("data-analytics");
    if (themeId === "planner") root.setAttribute("data-planner", "on"); else root.removeAttribute("data-planner");
    if (themeId === "planner" && !document.getElementById("google-font-planner")) {
      const plannerFont = document.createElement("link");
      plannerFont.id = "google-font-planner";
      plannerFont.rel = "stylesheet";
      plannerFont.href = "https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Instrument+Serif:ital@0;1&display=swap";
      document.head.appendChild(plannerFont);
    }
    if (themeId === "register" && !document.getElementById("google-font-register")) {
      const registerFont = document.createElement("link");
      registerFont.id = "google-font-register";
      registerFont.rel = "stylesheet";
      registerFont.href = "https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap";
      document.head.appendChild(registerFont);
    }
    if (themeId === "media-vault" && !document.getElementById("google-font-open-sans")) {
      const openSans = document.createElement("link");
      openSans.id = "google-font-open-sans";
      openSans.rel = "stylesheet";
      openSans.href = "https://fonts.googleapis.com/css2?family=Open+Sans:wght@400;500;600;700&display=swap";
      document.head.appendChild(openSans);
    }
    if ((themeId === "recent" || themeId === "bento-dark" || themeId === "analytics-bento") && !document.getElementById("google-font-geist")) {
      const geist = document.createElement("link");
      geist.id = "google-font-geist";
      geist.rel = "stylesheet";
      geist.href = "https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap";
      document.head.appendChild(geist);
    }

    if (themeId === "modern" && !document.getElementById("google-font-poppins")) {
      const poppins = document.createElement("link");
      poppins.id = "google-font-poppins";
      poppins.rel = "stylesheet";
      poppins.href = "https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap";
      document.head.appendChild(poppins);
    }

    root.setAttribute("data-season", conf.season_celebration || "none");

    // 8. Card Elevation & Button Style
    const elevationMap = {
      flat: "none",
      subtle: "0 1px 3px rgba(0,0,0,0.05), 0 1px 2px rgba(0,0,0,0.03)",
      floating: "0 10px 25px -5px rgba(0,0,0,0.1), 0 8px 10px -6px rgba(0,0,0,0.05)",
      glassmorphic: "0 8px 32px 0 rgba(31, 38, 135, 0.15)",
    };
    root.style.setProperty("--portal-card-shadow", elevationMap[conf.card_elevation || "subtle"] || elevationMap.subtle);

    const btnRadius = conf.button_style === "pill" ? "9999px" : conf.button_style === "sharp" ? "2px" : "9px";
    root.style.setProperty("--portal-btn-radius", btnRadius);

    // 9. Dynamic Favicon Injection (Resolves backend upload paths & updates links in place without removing React 19 fiber nodes)
    const rawFavicon = conf.favicon_url || "/icon.png";
    const resolvedFavicon = resolveCustomizationAssetUrl(rawFavicon) || "/icon.png";
    const cacheBuster = resolvedFavicon.startsWith("data:")
      ? ""
      : resolvedFavicon.includes("?")
      ? `&v=${Date.now()}`
      : `?v=${Date.now()}`;
    const finalFaviconUrl = `${resolvedFavicon}${cacheBuster}`;

    let iconLink = document.getElementById("portal-dynamic-favicon") as HTMLLinkElement | null;
    if (!iconLink) {
      iconLink = document.createElement("link");
      iconLink.id = "portal-dynamic-favicon";
      iconLink.rel = "icon";
      iconLink.type = "image/png";
      document.head.appendChild(iconLink);
    }
    iconLink.href = finalFaviconUrl;

    let shortcutLink = document.getElementById("portal-dynamic-shortcut-icon") as HTMLLinkElement | null;
    if (!shortcutLink) {
      shortcutLink = document.createElement("link");
      shortcutLink.id = "portal-dynamic-shortcut-icon";
      shortcutLink.rel = "shortcut icon";
      shortcutLink.type = "image/png";
      document.head.appendChild(shortcutLink);
    }
    shortcutLink.href = finalFaviconUrl;

    let appleLink = document.getElementById("portal-dynamic-apple-icon") as HTMLLinkElement | null;
    if (!appleLink) {
      appleLink = document.createElement("link");
      appleLink.id = "portal-dynamic-apple-icon";
      appleLink.rel = "apple-touch-icon";
      appleLink.href = finalFaviconUrl;
      document.head.appendChild(appleLink);
    }
    appleLink.href = finalFaviconUrl;

    // 10. Dashboard Welcome Banner Background Image CSS Variable
    const rawBanner = conf.welcome_banner_url || "/welcome-banner-bg.jpg";
    const resolvedBanner = resolveCustomizationAssetUrl(rawBanner) || "/welcome-banner-bg.jpg";
    root.style.setProperty("--portal-welcome-banner", `url('${resolvedBanner}')`);
  }, []);

  // Fetch settings from API on mount
  useEffect(() => {
    let isMounted = true;
    async function load() {
      try {
        const serverSettings = await customizationApi.getSettings();
        if (isMounted && serverSettings) {
          const normalized = normalizeCustomizationSettings(serverSettings);
          setSettings(normalized);
          setActiveSettings(normalized);
          try {
            localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(normalized));
          } catch (e) {}
        }
      } catch (err) {
        console.error("Failed to load portal customization settings:", err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    load();
    return () => {
      isMounted = false;
    };
  }, [applyStyles]);

  // Initial style apply from initial state
  useEffect(() => {
    applyStyles(shownSettings);
  }, [shownSettings, applyStyles]);

  // Update settings via API and persist
  const updateSettings = async (newSettings: Partial<CustomizationSettings>) => {
    const res = await customizationApi.updateSettings(newSettings);
    const updated: CustomizationSettings = {
      ...settings,
      ...newSettings,
      ...(res.settings || {}),
    };
    setSettings(updated);
    setActiveSettings(updated);
    applyStyles(updated);
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(updated));
    } catch (e) {}
  };

  // Reset settings to defaults
  const resetSettings = async () => {
    const res = await customizationApi.resetSettings();
    const reset = res.settings || DEFAULT_CUSTOMIZATION_SETTINGS;
    setSettings(reset);
    setActiveSettings(reset);
    applyStyles(reset);
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(reset));
    } catch (e) {}
  };

  // Real-time preview without saving
  const setPreviewSettings = (preview: Partial<CustomizationSettings>) => {
    const merged = { ...activeSettings, ...preview };
    setActiveSettings(merged);
    applyStyles(merged);
  };

  const resetPreview = () => {
    setActiveSettings(settings);
    applyStyles(settings);
  };

  return (
    <CustomizationContext.Provider
      value={{
        settings: shownSettings,
        loading,
        updateSettings,
        resetSettings,
        setPreviewSettings,
        resetPreview,
      }}
    >
      {children}
    </CustomizationContext.Provider>
  );
}

export function useCustomization() {
  const context = useContext(CustomizationContext);
  if (!context) {
    throw new Error("useCustomization must be used within a CustomizationProvider");
  }
  return context;
}
