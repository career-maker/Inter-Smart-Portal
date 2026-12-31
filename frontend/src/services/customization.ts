import api from "./api";

export type UiTheme = "recent" | "jira" | "bento-dark" | "dark-bento" | "desktop-os" | "media-vault" | "register" | "analytics-bento" | "planner" | "classic" | "glass" | "neumorphism" | "brutalism" | "clay" | "minimal" | "modern";

export interface CustomizationSettings {
  id?: number;
  font_family: string;
  header_bg_color: string;
  header_text_color: string;
  sidebar_bg_color: string;
  header_subtitle?: string;
  show_header_subtitle?: boolean;
  sidebar_active_color?: string;
  ui_theme?: UiTheme;
  season_celebration?: "none" | "christmas";
  card_elevation?: "flat" | "subtle" | "floating" | "glassmorphic";
  button_style?: "rounded" | "pill" | "sharp";
  density?: "compact" | "comfortable" | "spacious";
  footer_copyright?: string;
  primary_color: string;
  body_font_size: string;
  heading_scale: "compact" | "normal" | "large" | "extra-large";
  description_font_size: string;
  page_title_base: string;
  page_title_format: string;
  favicon_url?: string;
  logo_url?: string;
  welcome_banner_url?: string;
  welcome_banner_media_type?: "image" | "video";
  login_bg_video_url?: string;
  /** "scene" for the drawn paper scene, or the address of a video or picture */
  planner_hero_url?: string;
  sidebar_hover_color?: string;
  hover_color?: string;
  active_color?: string;
  dark_text_color?: string;
  secondary_text_color?: string;
  muted_text_color?: string;
  light_bg_color?: string;
  card_bg_color?: string;
  border_color?: string;
  border_radius?: string;
  sub_header_bg?: string;
  sub_header_active_color?: string;
  login_heading?: string;
  login_subheading?: string;
  title_separator?: string;
  extra_colors?: Record<string, string> | null;
  created_at?: string;
  updated_at?: string;
}

export const DEFAULT_CUSTOMIZATION_SETTINGS: CustomizationSettings = {
  font_family: "Inter",
  header_bg_color: "#252525",
  header_text_color: "#FFFFFF",
  sidebar_bg_color: "#1C1C1C",
  header_subtitle: "PERFECTION AT ITS FINEST",
  show_header_subtitle: true,
  sidebar_active_color: "#00806E",
  sidebar_hover_color: "#333333",
  hover_color: "#006B5C",
  active_color: "#006B5C",
  dark_text_color: "#161D2C",
  secondary_text_color: "#52525B",
  muted_text_color: "#71717A",
  light_bg_color: "#F5F7FC",
  card_bg_color: "#FDFBFE",
  border_color: "#E4E7F0",
  ui_theme: "recent",
  card_elevation: "subtle",
  button_style: "rounded",
  density: "comfortable",
  footer_copyright: "© 2026 Inter Smart. All rights reserved.",
  primary_color: "#00806E",
  body_font_size: "14px",
  heading_scale: "normal",
  description_font_size: "12px",
  page_title_base: "Inter Smart",
  page_title_format: "{title} | {pagename}",
  favicon_url: "/icon.png",
  logo_url: "/logo.png",
  welcome_banner_url: "/welcome-banner-bg.jpg",
  welcome_banner_media_type: "image",
  login_bg_video_url: "/videos/login-bg.mp4",
  planner_hero_url: "scene",
  border_radius: "14px",
  sub_header_bg: "#FFFFFF",
  sub_header_active_color: "#00806E",
  login_heading: "Sign in to your workplace",
  login_subheading: "Perfection at its finest. Workforce management portal",
  title_separator: "|",
  extra_colors: null,
};

/** The Register theme's own colours. */
export const ARMY_BLUE_COLORS = {
  sidebar_bg_color: "#1B2D4A",
  sidebar_hover_color: "#243B5E",
  sidebar_active_color: "#34527F",
  header_bg_color: "#1B2D4A",
  primary_color: "#24406B",
  hover_color: "#1A3157",
  active_color: "#24406B",
  dark_text_color: "#151D29",
  light_bg_color: "#F3F5F8",
  card_bg_color: "#FFFFFF",
  border_color: "#D5DBE4",
  header_text_color: "#FFFFFF",
  sub_header_active_color: "#24406B",
  secondary_text_color: "#424E61",
  muted_text_color: "#5B6677",
};

/** The Analytics Bento theme's own colours: white menu and header, near-black actions. */
export const ANALYTICS_COLORS: typeof ARMY_BLUE_COLORS = {
  sidebar_bg_color: "#FFFFFF",
  sidebar_hover_color: "#F5F5F5",
  sidebar_active_color: "#F0F0F0",
  header_bg_color: "#FFFFFF",
  primary_color: "#0A0A0A",
  hover_color: "#262626",
  active_color: "#0A0A0A",
  dark_text_color: "#0A0A0A",
  light_bg_color: "#FAFAFA",
  card_bg_color: "#FFFFFF",
  border_color: "#E5E5E5",
  header_text_color: "#0A0A0A",
  sub_header_active_color: "#0A0A0A",
  secondary_text_color: "#404040",
  muted_text_color: "#6B6B6B",
};

/** The Planner theme's own colours: cool white page, navy ink, ultramarine actions. */
export const PLANNER_COLORS: typeof ARMY_BLUE_COLORS = {
  sidebar_bg_color: "#FFFFFF",
  sidebar_hover_color: "#F7F8FC",
  sidebar_active_color: "#E8ECFF",
  header_bg_color: "#F2F4FA",
  primary_color: "#3451E8",
  hover_color: "#2238C2",
  active_color: "#3451E8",
  dark_text_color: "#0E1530",
  light_bg_color: "#F2F4FA",
  card_bg_color: "#FFFFFF",
  border_color: "#E4E7F1",
  header_text_color: "#0E1530",
  sub_header_active_color: "#3451E8",
  secondary_text_color: "#4A5272",
  muted_text_color: "#5F6786",
};

/** The Dark Bento theme's own colours, measured from the reference picture: blue-black page, slate tiles, electric blue to teal. */
export const DARK_BENTO_COLORS: typeof ARMY_BLUE_COLORS = {
  sidebar_bg_color: "#14181D",
  sidebar_hover_color: "#1F232C",
  sidebar_active_color: "#1A1D25",
  header_bg_color: "#0E121A",
  primary_color: "#2F7BFF",
  hover_color: "#4B8DFF",
  active_color: "#2F7BFF",
  dark_text_color: "#E9EDF5",
  light_bg_color: "#0E121A",
  card_bg_color: "#161B25",
  border_color: "#262C38",
  header_text_color: "#E9EDF5",
  sub_header_active_color: "#E9EDF5",
  secondary_text_color: "#A9B1C1",
  muted_text_color: "#8D96A8",
};

/** Themes that come with their own colours; picking one applies them, and every colour can still be changed. */
export const THEME_COLORS: Partial<Record<UiTheme, typeof ARMY_BLUE_COLORS>> = {
  register: ARMY_BLUE_COLORS,
  "analytics-bento": ANALYTICS_COLORS,
  planner: PLANNER_COLORS,
  "dark-bento": DARK_BENTO_COLORS,
};

/** Themes drawn on the side menu layout (data-ui-theme="recent"). */
export const RECENT_LAYOUT: UiTheme[] = ["recent", "jira", "modern", "bento-dark", "dark-bento", "desktop-os", "media-vault", "register", "analytics-bento", "planner"];

/** The company settings as one person sees them: their own theme with that theme's colours. Logos, texts and season stay the company's. */
export function withPersonalTheme(company: CustomizationSettings, theme?: UiTheme | null): CustomizationSettings {
  if (!theme || theme === company.ui_theme) return company;
  // colours that came with the company's theme do not belong on another one
  const plain = company.ui_theme && THEME_COLORS[company.ui_theme]
    ? Object.fromEntries(Object.keys(ARMY_BLUE_COLORS).map((k) => [k, DEFAULT_CUSTOMIZATION_SETTINGS[k as keyof typeof ARMY_BLUE_COLORS]]))
    : {};
  return { ...company, ...(THEME_COLORS[theme] ?? plain), ui_theme: theme };
}

/** The portal's original colours. While these are still saved, a theme with colours of its own shows those instead. */
const usesOriginalColors = (s: CustomizationSettings) =>
  [s.header_bg_color, s.sidebar_bg_color, s.primary_color].join().toUpperCase() === "#252525,#1C1C1C,#00BDA1";

export function normalizeCustomizationSettings(raw?: any): CustomizationSettings {
  const settings = readCustomizationSettings(raw);
  const own = settings.ui_theme && THEME_COLORS[settings.ui_theme];
  return own && usesOriginalColors(settings) ? { ...settings, ...own } : settings;
}

function readCustomizationSettings(raw?: any): CustomizationSettings {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_CUSTOMIZATION_SETTINGS };
  }

  const extra = raw.extra_colors && typeof raw.extra_colors === "object" ? raw.extra_colors : {};

  return {
    ...DEFAULT_CUSTOMIZATION_SETTINGS,
    ...raw,
    // Preserve header, primary, and subheader colors explicitly
    header_bg_color:
      raw.header_bg_color ||
      extra.header_bg_color ||
      DEFAULT_CUSTOMIZATION_SETTINGS.header_bg_color,
    primary_color:
      raw.primary_color ||
      extra.primary_color ||
      raw.header_bg_color ||
      DEFAULT_CUSTOMIZATION_SETTINGS.primary_color,
    header_text_color:
      raw.header_text_color ||
      extra.header_text_color ||
      DEFAULT_CUSTOMIZATION_SETTINGS.header_text_color,
    sub_header_bg:
      raw.sub_header_bg ||
      extra.sub_header_bg ||
      DEFAULT_CUSTOMIZATION_SETTINGS.sub_header_bg,
    sub_header_active_color:
      raw.sub_header_active_color ||
      extra.sub_header_active_color ||
      DEFAULT_CUSTOMIZATION_SETTINGS.sub_header_active_color,
    sidebar_active_color:
      raw.sidebar_active_color ||
      extra.sidebar_active_color ||
      DEFAULT_CUSTOMIZATION_SETTINGS.sidebar_active_color,
    sidebar_bg_color:
      raw.sidebar_bg_color ||
      extra.sidebar_bg_color ||
      DEFAULT_CUSTOMIZATION_SETTINGS.sidebar_bg_color,
    ui_theme: (raw.ui_theme || extra.ui_theme || DEFAULT_CUSTOMIZATION_SETTINGS.ui_theme) as UiTheme,
    season_celebration: (raw.season_celebration || extra.season_celebration || "none") as "none" | "christmas",
    // Flatten any values stored inside extra_colors (used as database fallback)
    login_bg_video_url:
      raw.login_bg_video_url ||
      extra.login_bg_video_url ||
      DEFAULT_CUSTOMIZATION_SETTINGS.login_bg_video_url,
    planner_hero_url: raw.planner_hero_url || extra.planner_hero_url || DEFAULT_CUSTOMIZATION_SETTINGS.planner_hero_url,
    welcome_banner_url:
      raw.welcome_banner_url ||
      extra.welcome_banner_url ||
      DEFAULT_CUSTOMIZATION_SETTINGS.welcome_banner_url,
    welcome_banner_media_type:
      raw.welcome_banner_media_type ||
      extra.welcome_banner_media_type ||
      DEFAULT_CUSTOMIZATION_SETTINGS.welcome_banner_media_type,
    sidebar_hover_color:
      raw.sidebar_hover_color ||
      extra.sidebar_hover_color ||
      DEFAULT_CUSTOMIZATION_SETTINGS.sidebar_hover_color,
    hover_color:
      raw.hover_color ||
      extra.hover_color ||
      DEFAULT_CUSTOMIZATION_SETTINGS.hover_color,
    active_color:
      raw.active_color ||
      extra.active_color ||
      DEFAULT_CUSTOMIZATION_SETTINGS.active_color,
    dark_text_color:
      raw.dark_text_color ||
      extra.dark_text_color ||
      DEFAULT_CUSTOMIZATION_SETTINGS.dark_text_color,
    secondary_text_color:
      raw.secondary_text_color ||
      extra.secondary_text_color ||
      DEFAULT_CUSTOMIZATION_SETTINGS.secondary_text_color,
    muted_text_color:
      raw.muted_text_color ||
      extra.muted_text_color ||
      DEFAULT_CUSTOMIZATION_SETTINGS.muted_text_color,
    light_bg_color:
      raw.light_bg_color ||
      extra.light_bg_color ||
      DEFAULT_CUSTOMIZATION_SETTINGS.light_bg_color,
    card_bg_color:
      raw.card_bg_color ||
      extra.card_bg_color ||
      DEFAULT_CUSTOMIZATION_SETTINGS.card_bg_color,
    border_color:
      raw.border_color ||
      extra.border_color ||
      DEFAULT_CUSTOMIZATION_SETTINGS.border_color,
  };
}

export const customizationApi = {
  getSettings: async (): Promise<CustomizationSettings> => {
    const res = await api.get(`/customization/settings?_t=${Date.now()}`);
    return normalizeCustomizationSettings(res.data?.settings);
  },

  updateSettings: async (payload: Partial<CustomizationSettings>): Promise<{ message: string; settings: CustomizationSettings }> => {
    const res = await api.post("/customization/settings", payload);
    return {
      message: res.data?.message || "Settings updated successfully",
      settings: normalizeCustomizationSettings(res.data?.settings || payload),
    };
  },

  uploadAsset: async (file: File, type?: "favicon" | "logo" | "welcome_banner" | "login_bg_video" | "welcome_banner_video" | "planner_hero"): Promise<{ success: boolean; url: string; message: string }> => {
    const formData = new FormData();
    formData.append("file", file);
    if (type) formData.append("type", type);
    const res = await api.post("/customization/upload", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return res.data;
  },

  resetSettings: async (): Promise<{ message: string; settings: CustomizationSettings }> => {
    const res = await api.post("/customization/reset");
    return {
      message: res.data?.message || "Settings reset to defaults",
      settings: normalizeCustomizationSettings(res.data?.settings),
    };
  },
};

/**
 * Resolve customization asset URLs (favicons, logos, welcome banners, videos) whether they are data URLs,
 * local frontend static assets, or uploaded backend files.
 */
export function resolveCustomizationAssetUrl(url?: string | null): string {
  if (!url) return "";

  // 1. Data URLs or blob URLs
  if (url.startsWith("data:") || url.startsWith("blob:")) {
    return url;
  }

  // 2. Full HTTP(S) URLs
  if (url.startsWith("http://") || url.startsWith("https://")) {
    // Fix workplace.intersmart.in single /api/uploads/ to /api/api/uploads/
    if (url.includes("workplace.intersmart.in/api/uploads/customization/")) {
      return url.replace(
        "workplace.intersmart.in/api/uploads/customization/",
        "workplace.intersmart.in/api/api/uploads/customization/"
      );
    }
    // Fix workplace.intersmart.in root /uploads/customization/ to /api/api/uploads/
    if (url.includes("workplace.intersmart.in/uploads/customization/")) {
      return url.replace(
        "workplace.intersmart.in/uploads/customization/",
        "workplace.intersmart.in/api/api/uploads/customization/"
      );
    }
    return url;
  }

  // 3. Local static files in frontend public/ directory
  if (
    url === "/icon.png" ||
    url === "/logo.png" ||
    url === "/logo-dark.png" ||
    url === "/favicon.ico" ||
    url === "/welcome-banner-bg.jpg" ||
    url.startsWith("/videos/") ||
    url.startsWith("/icons/")
  ) {
    return url;
  }

  // 4. Uploaded assets on the backend server
  const rawApi = process.env.NEXT_PUBLIC_API_URL || "https://workplace.intersmart.in/api";
  let backendBase = rawApi.replace(/\/+$/, "");

  // On cPanel production, Laravel API is routed through https://workplace.intersmart.in/api/api/
  if (backendBase.includes("workplace.intersmart.in")) {
    backendBase = "https://workplace.intersmart.in/api/api";
  }

  const cleanPath = url.startsWith("/") ? url : `/${url}`;
  return `${backendBase}${cleanPath}`;
}
