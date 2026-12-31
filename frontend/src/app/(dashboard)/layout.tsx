"use client";

import { useEffect, useLayoutEffect, useState, useCallback, useRef, useMemo } from "react";
import { useRouter, usePathname } from "next/navigation";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import Link from "next/link";
import { useAuthStore } from "@/store/auth";
import { useThemeStore } from "@/store/theme";
import {
  LogOut, Menu, X, ChevronRight, Home, ChevronDown, PanelLeftClose, PanelLeftOpen,
  Search, Command, StickyNote, MessageSquare, Volume2, VolumeX, Palette, Hand,
} from "lucide-react";
import { HelpCircle3D, LayoutDashboard3D, PenLine3D } from "@/components/ui/icons3d";
import { NotificationDropdown } from "@/components/layout/NotificationDropdown";
import DoubleClickGuard from "@/components/layout/DoubleClickGuard";
import StaleTabGuard from "@/components/layout/StaleTabGuard";
import { RecognitionTicker } from "@/components/layout/RecognitionTicker";
import { BookmarksDropdown } from "@/components/layout/BookmarksDropdown";
import { CommandPalette } from "@/components/CommandPalette";
import { DesktopContextMenu } from "@/components/layout/DesktopContextMenu";
import { DesktopShell, DesktopTitleBar, DesktopHomeGrid, type DosItem } from "@/components/layout/DesktopShell";
import api, { revokeLogin } from "@/services/api";
import teamPermissionsApi from "@/services/teamPermissions";
import Script from "next/script";
import { RoyalAvatar, RoyalName } from "@/components/ui/RoyalAvatar";
import { DashboardPageLoader, PageLoader } from "@/components/ui/PageLoader";
import { setAuthCookie, clearAuthCookie } from "@/lib/authCookies";
import { StickyNotesWidget } from "@/components/sticky-notes/StickyNotesWidget";
import { useStickyNotesStore } from "@/store/stickyNotesStore";
import { useChatPushNotifications } from "@/hooks/useChatPushNotifications";
import ChatWidget from "@/components/ChatWidget";
import { useCustomization } from "@/context/CustomizationContext";
import { RECENT_LAYOUT } from "@/services/customization";
import { DarkBentoRail, DARK_BENTO_ICONS } from "@/components/layout/DarkBentoRail";
import { ThemePickerDialog } from "@/components/layout/ThemePickerDialog";
import { GestureControl } from "@/components/gesture/GestureControl";
import { AddToHomeScreenModal } from "@/components/layout/AddToHomeScreenModal";
import { DesktopPushConsent } from "@/components/layout/DesktopPushConsent";
import { SideChatsContainer } from "@/components/chat/SideChatsContainer";
import { ChartFills } from "@/components/planner/Charts";
import { PlannerWaterNudge } from "@/components/planner/Water";
import { PlannerBanner } from "@/components/planner/PlannerBanner";
import { NAV_ITEM_ICONS } from "@/lib/navItemIcons";
import { NAV_GROUPS, KNOWLEDGE_HUB_URL, applyMenuLayout, type NavGroup, type NavItem, type MenuLayout } from "@/lib/navGroups";
import { playRecentSound, soundForElement } from "@/lib/recentSounds";
import "@/styles/portal-accent.css";

type StandaloneLink = {
  href: string;
  label: string;
  icon: React.ElementType;
};

const STANDALONE: StandaloneLink[] = [
  { href: "/dashboard", label: "Home", icon: LayoutDashboard3D },
  { href: "/help", label: "How to use portal", icon: HelpCircle3D },
];

function isItemVisible(item: NavItem, role: string, permissions: Record<string, boolean> = {}) {
  if (item.href === "/project-management/bugzilla") {
    if (role === "Super Admin") return true;
    return Boolean(
      permissions.bugzilla_viewer ||
      permissions.bugzilla_reporter ||
      permissions.bugzilla_developer
    );
  }
  if (item.href === "/project-management/tasks" && (permissions.task_cross_team_view || permissions.team_view)) {
    return true;
  }
  if (item.href === "/project-management/bug-reports" && permissions.bug_reports_cross_team) {
    return true;
  }
  if (item.href === "/progress-report" && (permissions.progress_report_any || permissions.team_view)) {
    return true;
  }
  if (item.href === "/holidays" && permissions.team_view) {
    return true;
  }
  if ((item.href === "/leaves/approvals" || item.href === "/leaves/approvals?tab=wfh") && permissions.is_approver) {
    return true;
  }
  if (item.roles && !item.roles.includes(role)) return false;
  return true;
}

function groupHasVisibleItems(group: NavGroup, role: string, permissions: Record<string, boolean> = {}) {
  if (group.roles && !group.roles.includes(role)) return false;
  return group.items.some((item) => isItemVisible(item, role, permissions));
}

/** The side-menu item a page belongs to: the longest menu link that is the path or a parent of it. */
function bestMenuItem(path: string): string | undefined {
  const hrefs = NAV_GROUPS.flatMap((g) => g.items.map((i) => i.href.split("?")[0]));
  return hrefs.filter((h) => path === h || path.startsWith(h + "/")).sort((a, b) => b.length - a.length)[0];
}

function pathBelongsToGroup(group: NavGroup, pathname: string, currentTab?: string | null) {
  if (group.id === "wfh") {
    if (pathname === "/wfh" || pathname.startsWith("/wfh/")) return true;
    if (pathname === "/leaves/approvals" && currentTab === "wfh") return true;
    return false;
  }
  if (group.id === "leaves") {
    if (pathname === "/leaves/approvals" && currentTab === "wfh") return false;
    return group.items.some((item) => {
      const clean = item.href.split("?")[0];
      return pathname === clean || pathname.startsWith(clean + "/");
    });
  }
  if (group.id === "addons") {
    if (pathname === "/customization" || pathname.startsWith("/customization/")) return true;
  }
  return group.items.some((item) => {
    const clean = item.href.split("?")[0];
    return pathname === clean || pathname.startsWith(clean + "/");
  });
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, user, logout, updateUser } = useAuthStore();
  const { settings: customizationSettings } = useCustomization();
  const { toggleStickyNotes, notesCount } = useStickyNotesStore();
  const { unreadChatCount, latestConversationId } = useChatPushNotifications();
  const isDark = useThemeStore((state) => state.isDark);
  // "Recent" theme swaps the icon rail for a wide text sidebar (recent.design style)
  const isRecent = !isDark && RECENT_LAYOUT.includes(customizationSettings?.ui_theme || "recent");
  const isDarkBento = !isDark && customizationSettings?.ui_theme === "dark-bento";
  const isVault = !isDark && customizationSettings?.ui_theme === "media-vault";
  // icon on every entry, menu open until the person collapses it
  const wideMenu = isVault || (!isDark && ["register", "analytics-bento", "dark-bento"].includes(customizationSettings?.ui_theme || ""));
  const isPlanner = !isDark && customizationSettings?.ui_theme === "planner";
  const router = useRouter();
  const pathname = usePathname();
  const [currentTab, setCurrentTab] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setCurrentTab(new URLSearchParams(window.location.search).get("tab"));
    }
  }, [pathname]);

  const [isHydrated, setIsHydrated] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(true);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  // Recent theme sidebar: collapsed rail by default (choice remembered per browser) and which dropdown groups are open
  const [recentCollapsed, setRecentCollapsed] = useState(true);
  const [recentOpenGroups, setRecentOpenGroups] = useState<string[]>([]);
  useEffect(() => {
    try {
      const saved = localStorage.getItem("recent_sidebar_collapsed");
      // Media Vault shows the full side menu until the user collapses it; other themes start collapsed
      setRecentCollapsed(saved === null ? !wideMenu : saved !== "0");
    } catch {}
  }, [wideMenu]);
  // Themes size the page by the menu's state. They read it from <html>, because asking CSS "does the page contain an open menu"
  // (:has) made every small change restyle the whole page.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (isRecent) root.setAttribute("data-menu", recentCollapsed ? "collapsed" : "open"); else root.removeAttribute("data-menu");
    return () => root.removeAttribute("data-menu");
  }, [isRecent, recentCollapsed]);
  const toggleRecentCollapsed = (next: boolean) => {
    setRecentCollapsed(next);
    try { localStorage.setItem("recent_sidebar_collapsed", next ? "1" : "0"); } catch {}
  };
  // Recent theme: recent.design-style click sounds on every interactive element.
  // Each account can turn them off; saved on the user record (PUT /me/preferences), so it follows them to every device.
  const soundsOff = !!user?.ui_sounds_off;
  const soundsOffRef = useRef(soundsOff);
  soundsOffRef.current = soundsOff;
  const toggleSounds = () => {
    const next = !soundsOffRef.current;
    soundsOffRef.current = next;
    updateUser({ ui_sounds_off: next });
    api.put("/me/preferences", { ui_sounds_off: next }).catch(() => {
      soundsOffRef.current = !next;
      updateUser({ ui_sounds_off: !next });
    });
  };
  useEffect(() => {
    if (!isRecent) return;
    const onClick = (e: MouseEvent) => {
      if (soundsOffRef.current || !(e.target instanceof Element)) return;
      const sound = soundForElement(e.target);
      if (sound) playRecentSound(sound);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [isRecent]);
  const toggleRecentGroup = (id: string) =>
    setRecentOpenGroups((prev) => (prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id]));

  // Search Modal & Flyout State
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [gestureOpen, setGestureOpen] = useState(false);
  const [flyoutState, setFlyoutState] = useState<{ groupId: string; top: number } | null>(null);
  const [pendingLeavesCount, setPendingLeavesCount] = useState(0);
  const [pendingWfhCount, setPendingWfhCount] = useState(0);
  // Unread notifications by the page they open, so the side menu shows the same numbers as the bell.
  const [unreadByPath, setUnreadByPath] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!isAuthenticated) return;
    const load = () =>
      api.get("/notifications/unread?limit=300").then((r) => {
        const by: Record<string, number> = {};
        const opened: string[] = [];
        const here = bestMenuItem(pathname || "");
        for (const n of r.data?.data?.notifications ?? []) {
          const raw: string = n?.data?.action_url || "";
          if (!raw) continue;
          let path = raw;
          try { path = new URL(raw, "http://x").pathname; } catch { /* keep raw */ }
          // opening a menu item clears the notifications that belong to it
          if (here && bestMenuItem(path) === here) { opened.push(n.id); continue; }
          by[path] = (by[path] || 0) + 1;
        }
        setUnreadByPath(by);
        if (opened.length) {
          Promise.allSettled(opened.map((id) => api.post(`/notifications/mark-as-read/${id}`))).then(() => window.dispatchEvent(new Event("notifications-refresh")));
        }
      }).catch(() => {});
    load();
    const t = setInterval(load, 60000);
    window.addEventListener("notifications-refresh", load);
    window.addEventListener("notifications-changed", load);
    return () => { clearInterval(t); window.removeEventListener("notifications-refresh", load); window.removeEventListener("notifications-changed", load); };
  }, [isAuthenticated, pathname]);
  const [userPermissions, setUserPermissions] = useState<Record<string, boolean>>({});
  const [features, setFeatures] = useState<Record<string, boolean>>({});
  const inApp = typeof window !== "undefined" && (!!(window as any).isDesktopApp || (() => { try { return localStorage.getItem("mobile_app") === "1"; } catch { return false; } })());
  // Super Admin's menu arrangement for Team Lead / Employee (display only)
  const [menuLayouts, setMenuLayouts] = useState<Record<string, MenuLayout>>({});
  useEffect(() => {
    if (isAuthenticated) api.get("/menu-layout").then((r) => setMenuLayouts(r.data?.layouts || {})).catch(() => {});
  }, [isAuthenticated]);
  const navGroups = useMemo(
    () => applyMenuLayout(
      NAV_GROUPS.filter((g) => (!g.feature || features[g.feature]) && !(g.webOnly && inApp))
        .map((g) => ({ ...g, items: g.items.filter((i) => !i.feature || features[i.feature]) })),
      menuLayouts[user?.role || ""]
    ),
    [features, inApp, menuLayouts, user?.role]
  );
  // A notification counts on the menu item whose link is its longest match (/work/projects/5 -> "My projects", /work/go-live -> "Go-live requests").
  const itemUnread = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const [path, n] of Object.entries(unreadByPath)) {
      const best = bestMenuItem(path);
      if (best) counts[best] = (counts[best] || 0) + n;
    }
    return counts;
  }, [unreadByPath]);
  const unreadFor = (href: string) => (href.includes("?") || href === "/leaves/approvals" ? 0 : itemUnread[href] || 0);
  const flyoutTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (isAuthenticated) {
      teamPermissionsApi.getMyPermissions()
        .then((res) => {
          setUserPermissions(res.permissions || {});
        })
        .catch((err) => console.warn("Failed to fetch user permissions in layout", err));
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      // Optional modules stay hidden unless switched on; a failure just keeps them hidden.
      api.get("/features").then((res) => setFeatures(res.data || {})).catch(() => {});
    }
  }, [isAuthenticated]);

  // Fetch pending approvals for Team Leads, Super Admins, and delegated approvers
  useEffect(() => {
    const isApprover = user?.role === "Team Lead" || user?.role === "Super Admin" || (user as any)?.is_approver || userPermissions?.is_approver;
    if (isApprover) {
      const fetchPendingCount = async () => {
        // Strictly skip approval polling when actively using chat or when window is hidden
        if (pathname === "/chat" || (typeof document !== "undefined" && document.visibilityState !== "visible")) {
          return;
        }
        try {
          const [leavesRes, wfhRes] = await Promise.allSettled([
            api.get("/leave-requests?status=Pending"),
            api.get("/wfh-requests?status=Pending"),
          ]);
          if (leavesRes.status === "fulfilled") {
            setPendingLeavesCount(leavesRes.value.data?.data?.data?.length ?? 0);
          }
          if (wfhRes.status === "fulfilled") {
            setPendingWfhCount(wfhRes.value.data?.data?.data?.length ?? 0);
          }
        } catch (e) {
          console.error("Failed to fetch pending approvals", e);
        }
      };

      if (pathname !== "/chat") {
        fetchPendingCount();
      }

      const interval = setInterval(fetchPendingCount, 120000);
      return () => clearInterval(interval);
    }
  }, [user?.role, (user as any)?.is_approver, userPermissions?.is_approver, pathname]);

  // Close menu when clicking outside
  useEffect(() => {
    if (!menuOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('button[aria-label="Toggle menu"]')) return;
      if (target.closest('[role="navigation"]') || target.closest('.fixed.inset-0')) return;

      setMenuOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [menuOpen]);

  // Close flyout on outside click
  useEffect(() => {
    if (!flyoutState) return;

    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('#light-theme-sidebar') && !target.closest('#light-theme-flyout-portal')) {
        // Defer state update so current click event loop completes without being cancelled by layout re-render
        setTimeout(() => {
          setFlyoutState(null);
        }, 0);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [flyoutState]);

  // Determine which group should start open based on current path
  useEffect(() => {
    const active = navGroups.find((g) => pathBelongsToGroup(g, pathname));
    if (active) setOpenGroup(active.id);
  }, [pathname]);

  useEffect(() => {
    setIsHydrated(useAuthStore.persist.hasHydrated());
    const unsub = useAuthStore.persist.onFinishHydration(() => setIsHydrated(true));
    return () => unsub();
  }, []);

  // Force hide scrollbar during hydration on mobile
  useEffect(() => {
    if (!isHydrated) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isHydrated]);

  useEffect(() => {
    if (isHydrated && !isAuthenticated) {
      clearAuthCookie();
      router.push("/login");
    } else if (isHydrated && user?.role === "Candidate") {
      // Candidates only have their own status page.
      router.replace("/candidate");
    } else if (isHydrated && isAuthenticated) {
      const currentToken = useAuthStore.getState().token || (typeof window !== "undefined" ? localStorage.getItem("token") : null);
      if (currentToken) {
        setAuthCookie(currentToken);
      }
    }
  }, [isHydrated, isAuthenticated, user?.role, router]);

  // Listen for storage events (e.g. login/logout in another tab)
  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === "token" || e.key === "auth-storage") {
        const currentToken = typeof window !== "undefined" ? localStorage.getItem("token") : null;
        if (!currentToken) {
          // Already signed out: logging out again rewrites the store and sends two open tabs into an endless loop
          if (!useAuthStore.getState().isAuthenticated) return;
          clearAuthCookie();
          logout();
          router.push("/login");
        } else {
          setAuthCookie(currentToken);
          // Re-sync with server /me to ensure current tab has the right user and role
          api.get("/me").then((res) => {
            if (res.data?.user) {
              useAuthStore.setState({ user: res.data.user, token: currentToken, isAuthenticated: true });
            }
          }).catch((err) => {
            if (err.response?.status !== 401) return; // slow network or server restart: keep the login
            clearAuthCookie();
            logout();
            router.push("/login");
          });
        }
      }
    };
    window.addEventListener("storage", handleStorageChange);
    return () => window.removeEventListener("storage", handleStorageChange);
  }, [logout, router]);

  // Refresh user profile once on initial authenticated load only
  const [meFetched, setMeFetched] = useState(false);
  useEffect(() => {
    if (!isHydrated || !isAuthenticated || meFetched) return;
    setMeFetched(true);
    api.get("/me").then((res) => {
      if (res.data?.user) {
        const serverUser = res.data.user;
        const localUser = useAuthStore.getState().user;
        // If local user id or role doesn't match server user, replace completely
        if (!localUser || localUser.id !== serverUser.id || localUser.role !== serverUser.role) {
          useAuthStore.setState({ user: serverUser });
        } else {
          updateUser(serverUser);
        }
      }
    }).catch((err) => {
      if (err.response?.status === 401) {
        handleLogout();
      }
    });
  }, [isHydrated, isAuthenticated]);

  if (!isHydrated) {
    const isDashboard = !pathname || pathname === "/" || pathname === "/dashboard";
    if (isDashboard) {
      return <DashboardPageLoader />;
    }
    return <PageLoader fullScreen={true} />;
  }

  // Show the loader (not a blank page) while the redirect to /login or /candidate runs
  if (!isAuthenticated || user?.role === "Candidate") return <PageLoader fullScreen={true} />;

  const userRole = user?.role ?? "";
  // Desktop OS theme: desktop icons / taskbar / start menu come from the same menu the sidebar uses
  const dosApps: DosItem[] = [
    ...STANDALONE.map((s) => ({ href: s.href, label: s.label, icon: s.icon })),
    ...navGroups
      .filter((g) => groupHasVisibleItems(g, userRole, userPermissions))
      .map((g) => ({ href: g.items.find((i) => isItemVisible(i, userRole, userPermissions) && !i.external)?.href || "/dashboard", label: g.label, icon: g.icon, children: g.items.filter((i) => !i.external && isItemVisible(i, userRole, userPermissions)).map((i) => ({ href: i.href, label: i.label })) })),
  ];
  const dosAll: DosItem[] = [
    ...dosApps,
    ...navGroups.flatMap((g) => g.items.filter((i) => !i.external && isItemVisible(i, userRole, userPermissions)).map((i) => ({ href: i.href, label: i.label, icon: g.icon }))),
  ].filter((a, i, arr) => arr.findIndex((b) => b.href === a.href && b.label === a.label) === i);

  const handleLogout = () => {
    revokeLogin();
    clearAuthCookie();
    logout();
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem("token");
        localStorage.removeItem("auth-storage");
        sessionStorage.clear();
      } catch {}
    }
    router.push("/login");
  };

  const toggleGroup = (id: string) => {
    setOpenGroup((prev) => (prev === id ? null : id));
  };

  const closeMenu = () => setMenuOpen(false);

  const handleLightGroupMouseEnter = (groupId: string, e: React.MouseEvent<HTMLElement>) => {
    if (flyoutTimeoutRef.current) clearTimeout(flyoutTimeoutRef.current);
    const rect = e.currentTarget.getBoundingClientRect();
    const windowH = typeof window !== "undefined" ? window.innerHeight : 800;
    const groupObj = navGroups.find((g) => g.id === groupId);
    const visibleCount = groupObj ? groupObj.items.filter((i) => isItemVisible(i, userRole, userPermissions)).length : 8;
    const estHeight = 40 + (visibleCount * 36) + 16;
    const maxTop = Math.max(10, windowH - estHeight - 20);
    const safeTop = Math.max(10, Math.min(rect.top, maxTop));
    setFlyoutState({ groupId, top: safeTop });
  };

  const handleLightGroupMouseLeave = () => {
    flyoutTimeoutRef.current = setTimeout(() => {
      setFlyoutState(null);
    }, 250);
  };

  const handleLightFlyoutMouseEnter = () => {
    if (flyoutTimeoutRef.current) clearTimeout(flyoutTimeoutRef.current);
  };

  const handleLightFlyoutMouseLeave = () => {
    flyoutTimeoutRef.current = setTimeout(() => {
      setFlyoutState(null);
    }, 250);
  };

  // Resolve currently open flyout group definition
  const activeFlyoutGroupObj = flyoutState ? navGroups.find((g) => g.id === flyoutState.groupId) : null;
  const activeFlyoutVisibleItems = activeFlyoutGroupObj ? activeFlyoutGroupObj.items.filter((i) => isItemVisible(i, userRole, userPermissions)) : [];


  // Role-based Sub-Header Tabs (Keka exact style)
  type SubTabItem = {
    label: string;
    href: string;
    badge?: string;
    external?: boolean;
  };

  const knowledgeHubTab: SubTabItem = { label: "Knowledge Hub", href: KNOWLEDGE_HUB_URL, external: true };

  const getSubTabs = (): SubTabItem[] => {
    const userRoleStr = (userRole || "").toLowerCase();
    const isTeamLead = userRole === "Team Lead" || userRoleStr.includes("lead") || Boolean((user as any)?.is_lead);
    const isSuperAdmin = userRole === "Super Admin" || userRoleStr === "admin";
    const canViewAllTasks = isSuperAdmin || isTeamLead || Boolean(userPermissions.task_cross_team_view || userPermissions.team_view);

    if (isSuperAdmin || userRole === "HR") {
      return [
        { label: "Dashboard", href: "/dashboard" },
        { label: "Community", href: "/community" },
        { label: "Chat", href: "/chat" },
        { label: "Employee Management", href: "/employees" },
        { label: "Attendance Management", href: "/attendance/management" },
        { label: "Calendar", href: "/calendar" },
        { label: "Hubstaff", href: "/project-management/hubstaff" },
        knowledgeHubTab,
      ];
    }
    if (isTeamLead) {
      return [
        { label: "Dashboard", href: "/dashboard" },
        { label: "Community", href: "/community" },
        { label: "Chat", href: "/chat" },
        { label: "Tasks", href: "/project-management/tasks" },
        { label: "Attendance", href: "/attendance" },
        { label: "Calendar", href: "/calendar" },
        { label: "Hubstaff", href: "/project-management/hubstaff" },
        knowledgeHubTab,
      ];
    }
    // Default for Employees
    return [
      { label: "Dashboard", href: "/dashboard" },
      { label: "Community", href: "/community" },
      { label: "Chat", href: "/chat" },
      { label: "Tasks", href: canViewAllTasks ? "/project-management/tasks" : "/project-management/tasks/my" },
      { label: "Attendance", href: "/attendance" },
      { label: "Calendar", href: "/calendar" },
      { label: "Hubstaff", href: "/project-management/hubstaff" },
      knowledgeHubTab,
    ];
  };

  const subTabs = getSubTabs();

  const userInitials = `${user?.first_name?.[0] || ""}${user?.last_name?.[0] || ""}`.toUpperCase() || "AP";

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-background flex">
      {/* ─────────────────────────────────────────────────────────────────────────────
          SIDEBAR - LIGHT THEME (KEKA EXACT STYLE: NAVY #0e2638, SOFT BLUE LABELS #8ea7bc,
          ACTIVE SOLID RECTANGLE #071724 WITH WHITE TEXT, CLEAN PORTAL SUBMENU, NO OUTLINES)
      ───────────────────────────────────────────────────────────────────────────── */}
      {isRecent && (
        <aside
          id="recent-sidebar"
          aria-label="Sidebar"
          data-collapsed={recentCollapsed ? "true" : "false"}
          className={`hidden md:flex flex-col fixed inset-y-0 left-0 z-50 bg-white select-none transition-[width] duration-200 ease-out ${
            recentCollapsed ? "w-[64px]" : "w-[240px]"
          }`}
        >
          {isDarkBento && !recentCollapsed && <DarkBentoRail pathname={pathname} onTheme={() => setThemeOpen(true)} onLogout={handleLogout} />}
          <div className={`flex items-center h-16 shrink-0 ${recentCollapsed ? "justify-center px-0" : "justify-between pl-5 pr-3"}`}>
            {!recentCollapsed && isDarkBento && (
              <Link href="/profile" className="db-person">
                <RoyalAvatar src={user?.profile_photo_path} name={`${user?.first_name} ${user?.last_name}`} userId={user?.id} className="w-9 h-9 rounded-[10px] shrink-0" />
                <span><b>{user?.first_name} {user?.last_name}</b><small>{(user as { employee_code?: string } | null)?.employee_code ? `ID: ${(user as { employee_code?: string }).employee_code}` : user?.role}</small></span>
              </Link>
            )}
            {!recentCollapsed && !isDarkBento && (
              <Link href="/dashboard" aria-label="Home" className="flex items-center min-w-0">
                <img
                  src={customizationSettings?.logo_url || "/logo.png"}
                  alt="Logo"
                  className="h-8 w-auto max-w-[150px] object-contain object-left brightness-0"
                />
              </Link>
            )}
            <button
              type="button"
              onClick={() => toggleRecentCollapsed(!recentCollapsed)}
              aria-label={recentCollapsed ? "Expand side menu" : "Collapse side menu"}
              aria-expanded={!recentCollapsed}
              title={recentCollapsed ? "Expand menu" : "Collapse menu"}
              className="recent-icon-btn"
            >
              {recentCollapsed ? <PanelLeftOpen className="w-[18px] h-[18px]" /> : <PanelLeftClose className="w-[18px] h-[18px]" />}
            </button>
          </div>

          {recentCollapsed ? (
            <nav
              aria-label="Primary navigation"
              className="flex-1 overflow-y-auto overflow-x-hidden flex flex-col items-center gap-1 pt-2 pb-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {STANDALONE.map(({ href, label, icon }) => {
                const active = pathname === href;
                const Icon = (isDarkBento && DARK_BENTO_ICONS[href]) || icon;
                return (
                  <Link
                    key={href}
                    href={href}
                    prefetch={true}
                    aria-label={label}
                    title={label}
                    aria-current={active ? "page" : undefined}
                    data-active={active ? "true" : "false"}
                    className="recent-icon-btn"
                  >
                    <Icon className="w-[18px] h-[18px]" />
                  </Link>
                );
              })}
              {navGroups.map((group) => {
                if (!groupHasVisibleItems(group, userRole, userPermissions)) return null;
                const GroupIcon = (isDarkBento && DARK_BENTO_ICONS[group.id]) || group.icon;
                const groupActive = pathBelongsToGroup(group, pathname, currentTab);
                return (
                  <button
                    key={group.id}
                    type="button"
                    aria-label={group.label}
                    title={group.label}
                    data-active={groupActive ? "true" : "false"}
                    onClick={() => {
                      toggleRecentCollapsed(false);
                      setRecentOpenGroups((prev) => (prev.includes(group.id) ? prev : [...prev, group.id]));
                    }}
                    className="recent-icon-btn"
                  >
                    <GroupIcon className="w-[18px] h-[18px]" />
                  </button>
                );
              })}
            </nav>
          ) : (
            <nav
              aria-label="Primary navigation"
              className="flex-1 overflow-y-auto overflow-x-hidden px-5 pt-4 pb-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {isVault && (
                <button type="button" onClick={() => setSearchModalOpen(true)} className="vault-cta">
                  <Command aria-hidden="true" className="w-4 h-4 shrink-0" />
                  Quick launch
                </button>
              )}
              {isDarkBento && <p className="db-nav-label">Menu</p>}
              <section className="flex flex-col items-start gap-1 mb-3">
                {STANDALONE.map(({ href, label, icon }) => {
                  const active = pathname === href;
                  const NavIcon = (isDarkBento && DARK_BENTO_ICONS[href]) || icon;
                  return (
                    <Link
                      key={href}
                      href={href}
                      prefetch={true}
                      aria-current={active ? "page" : undefined}
                      data-active={active ? "true" : "false"}
                      className="recent-nav-link"
                    >
                      <NavIcon aria-hidden="true" className="recent-nav-icon w-[18px] h-[18px] shrink-0" />
                      {label}
                      {active && <span aria-hidden="true" className="recent-nav-dot" />}
                    </Link>
                  );
                })}
              </section>

              {navGroups.map((group) => {
                if (!groupHasVisibleItems(group, userRole, userPermissions)) return null;
                const visibleItems = group.items.filter((item) => isItemVisible(item, userRole, userPermissions));
                const hasExactMatch = visibleItems.some((i) => pathname === i.href);
                const groupActive = pathBelongsToGroup(group, pathname, currentTab);
                const isOpen = recentOpenGroups.includes(group.id);
                const listId = `recent-nav-${group.id}`;
                const GroupIcon = (isDarkBento && DARK_BENTO_ICONS[group.id]) || group.icon;
                const countFor = (href: string) =>
                  href === "/leaves/approvals"
                    ? pendingLeavesCount
                    : href === "/leaves/approvals?tab=wfh"
                    ? pendingWfhCount
                    : unreadFor(href);
                const groupCount = visibleItems.reduce((sum, item) => sum + countFor(item.href), 0);
                return (
                  <section key={group.id} className="flex flex-col items-stretch">
                    <button
                      type="button"
                      onClick={() => toggleRecentGroup(group.id)}
                      aria-expanded={isOpen}
                      aria-controls={listId}
                      data-active={groupActive ? "true" : "false"}
                      className="recent-nav-group"
                    >
                      <GroupIcon aria-hidden="true" className="recent-nav-icon w-[18px] h-[18px] shrink-0" />
                      <span className="truncate">{group.label}</span>
                      {!isOpen && groupCount > 0 && <span className="recent-nav-count">{groupCount}</span>}
                      <ChevronDown
                        aria-hidden="true"
                        className={`recent-nav-chevron w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${isOpen ? "rotate-180" : ""}`}
                      />
                    </button>
                    {isOpen && (
                      <div id={listId} className="flex flex-col items-start gap-1 pl-3 pt-1 pb-2">
                        {visibleItems.map((item) => {
                          const active = hasExactMatch
                            ? pathname === item.href
                            : pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href + "/"));
                          const count = countFor(item.href);
                          const ItemIcon = NAV_ITEM_ICONS[item.href] || group.icon;
                          const content = (
                            <>
                              <ItemIcon aria-hidden="true" className="w-4 h-4 shrink-0" />
                              <span className="truncate">{item.label}</span>
                              {count > 0 && <span className="recent-nav-count">{count}</span>}
                              {active && <span aria-hidden="true" className="recent-nav-dot" />}
                            </>
                          );
                          if ((item as any).external) {
                            return (
                              <a
                                key={`${item.href}__${item.label}`}
                                href={item.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="recent-nav-link"
                              >
                                {content}
                              </a>
                            );
                          }
                          return (
                            <Link
                              key={`${item.href}__${item.label}`}
                              href={item.href}
                              prefetch={true}
                              aria-current={active ? "page" : undefined}
                              data-active={active ? "true" : "false"}
                              className="recent-nav-link"
                            >
                              {content}
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
            </nav>
          )}

          <div className={`py-4 shrink-0 border-t border-[#E5E5E2] flex flex-col gap-3 ${recentCollapsed ? "items-center px-0" : "px-5"}`}>
            <button
              type="button"
              role="switch"
              aria-checked={!soundsOff}
              aria-label="Sound effects"
              title={soundsOff ? "Sound effects off" : "Sound effects on"}
              onClick={toggleSounds}
              className={recentCollapsed ? "recent-icon-btn" : "recent-sound-toggle"}
            >
              {soundsOff ? <VolumeX className="w-[18px] h-[18px] shrink-0" /> : <Volume2 className="w-[18px] h-[18px] shrink-0" />}
              {!recentCollapsed && (
                <>
                  <span className="truncate">Sound effects</span>
                  <span aria-hidden="true" className="recent-switch" data-on={soundsOff ? "false" : "true"} />
                </>
              )}
            </button>
            <Link
              href="/profile"
              className="flex items-center gap-2.5 min-w-0 rounded-lg focus-visible:outline-2 focus-visible:outline-[#0B0B0B]"
              title={`${user?.first_name} ${user?.last_name} (${user?.role})`}
            >
              <RoyalAvatar
                src={user?.profile_photo_path}
                name={`${user?.first_name} ${user?.last_name}`}
                userId={user?.id}
                className="w-7 h-7 rounded-full shrink-0"
              />
              {!recentCollapsed && (
                <span className="min-w-0 flex flex-col leading-[1.4]">
                  <span className="text-[13px] font-medium text-[#0B0B0B] truncate">
                    {user?.first_name} {user?.last_name}
                  </span>
                  <span className="text-[12px] text-black/50 truncate">{user?.role}</span>
                </span>
              )}
            </Link>
          </div>
        </aside>
      )}

      {!isDark && !isRecent && (
        <>
          <aside
            id="light-theme-sidebar"
            style={{
              backgroundColor: "var(--portal-sidebar-bg, #0f172a)",
              fontFamily: 'var(--portal-font-family, Inter, sans-serif)'
            }}
            className="hidden md:flex flex-col fixed inset-y-0 left-0 z-50 w-[84px] border-r border-white/10 select-none shadow-xl overflow-hidden"
          >
            <style>{`
              #light-theme-sidebar, #light-theme-sidebar * {
                scrollbar-width: none !important;
                -ms-overflow-style: none !important;
              }
              #light-theme-sidebar ::-webkit-scrollbar {
                display: none !important;
                width: 0 !important;
                height: 0 !important;
              }
            `}</style>
            {/* Top header area above side menu with looping animation GIF */}
            <div
              style={{ backgroundColor: "var(--portal-sidebar-bg, #0f172a)", filter: "brightness(0.85)" }}
              className="sidebar-brand-top h-16 shrink-0 border-b border-white/10 flex items-center justify-center p-2 select-none"
            >
              <img
                src="/preloader.gif"
                alt="Animation"
                className="h-10 w-10 object-contain"
              />
            </div>

            {/* Navigation Items - Full Width Rectangles */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden py-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <nav className="space-y-0 px-0">
                {/* Standalone Link (Home / Dashboard) */}
                {STANDALONE.map(({ href, label, icon: Icon }) => {
                  const active = pathname === href;
                  return (
                    <Link
                      key={href}
                      href={href}
                      prefetch={true}
                      onClick={() => setFlyoutState(null)}
                      data-active={active ? "true" : "false"}
                      style={{
                        backgroundColor: active ? "var(--portal-sidebar-active, #2563eb)" : "transparent",
                        borderRadius: 0,
                      }}
                      className={`group w-full flex flex-col items-center justify-center py-3 px-1 !rounded-none transition-colors relative cursor-pointer ${
                        active ? "font-semibold" : "font-normal"
                      }`}
                    >
                      <Icon
                        style={{ color: active ? "#ffffff" : "rgba(255, 255, 255, 0.75)" }}
                        className="w-5 h-5 mb-1 shrink-0 transition-colors group-hover:!text-white"
                      />
                      <span
                        style={{ color: active ? "#ffffff" : "rgba(255, 255, 255, 0.75)" }}
                        className="text-xs leading-[14px] text-center tracking-tight truncate max-w-full px-0.5 group-hover:!text-white"
                      >
                        {label}
                      </span>
                    </Link>
                  );
                })}

                {/* Nav Groups */}
                {navGroups.map((group) => {
                  if (!groupHasVisibleItems(group, userRole, userPermissions)) return null;
                  const groupActive = pathBelongsToGroup(group, pathname, currentTab);
                  const isFlyoutOpen = flyoutState?.groupId === group.id;
                  const isHighlighted = groupActive || isFlyoutOpen;
                  const GroupIcon = group.icon;
                  const groupBadgeCount =
                    group.id === "leaves"
                      ? pendingLeavesCount
                      : group.id === "wfh"
                      ? pendingWfhCount
                      : group.items.reduce((sum, i) => sum + unreadFor(i.href), 0);

                  return (
                    <div
                      key={group.id}
                      className="relative w-full"
                      onMouseEnter={(e) => handleLightGroupMouseEnter(group.id, e)}
                      onMouseLeave={handleLightGroupMouseLeave}
                    >
                      <button
                        type="button"
                        data-active={isHighlighted ? "true" : "false"}
                        onClick={(e) => {
                          if (isFlyoutOpen) {
                            setFlyoutState(null);
                          } else {
                            const rect = e.currentTarget.getBoundingClientRect();
                            setFlyoutState({ groupId: group.id, top: Math.max(10, rect.top) });
                          }
                        }}
                        style={{
                          backgroundColor: isHighlighted ? "var(--portal-sidebar-active, #2563eb)" : "transparent",
                          borderRadius: 0,
                        }}
                        className={`group w-full flex flex-col items-center justify-center py-3 px-1 !rounded-none transition-colors relative cursor-pointer ${
                          isHighlighted ? "font-semibold" : "font-normal"
                        }`}
                      >
                        {/* Notification badge */}
                        {groupBadgeCount > 0 && (
                          <span className="absolute top-1.5 right-2 bg-[#ff5252] text-white text-xs font-semibold rounded-full px-1.5 py-0.2 min-w-[18px] text-center shadow-md animate-pulse">
                            {groupBadgeCount}
                          </span>
                        )}

                        <GroupIcon
                          style={{ color: isHighlighted ? "#ffffff" : "rgba(255, 255, 255, 0.75)" }}
                          className="w-5 h-5 mb-1 shrink-0 transition-colors group-hover:!text-white"
                        />
                        <span
                          style={{ color: isHighlighted ? "#ffffff" : "rgba(255, 255, 255, 0.75)" }}
                          className="text-xs leading-[14px] text-center tracking-tight truncate max-w-full px-0.5 group-hover:!text-white"
                        >
                          {group.shortLabel || group.label}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </nav>
            </div>

            {/* User Profile Mini Badge */}
            <div
              style={{ backgroundColor: "var(--portal-sidebar-bg, #0f172a)", filter: "brightness(0.9)" }}
              className="sidebar-profile-bottom pt-2.5 pb-2 border-t border-white/10 shrink-0 flex flex-col items-center justify-center"
            >
              <Link
                href="/profile"
                className="flex flex-col items-center justify-center px-1 py-0.5 rounded-none hover:bg-[var(--portal-sidebar-hover,rgba(255,255,255,0.1))] transition-colors group cursor-pointer w-full"
                title={`${user?.first_name} ${user?.last_name} (${user?.role})`}
              >
                <div className="my-1.5 flex items-center justify-center">
                  <RoyalAvatar
                    src={user?.profile_photo_path}
                    name={`${user?.first_name} ${user?.last_name}`}
                    userId={user?.id}
                    className="w-8 h-8 rounded-full"
                  />
                </div>
                <span style={{ color: "rgba(255, 255, 255, 0.75)" }} className="text-xs font-medium truncate max-w-[74px] text-center group-hover:!text-white mt-0.5">
                  {user?.first_name}
                </span>
              </Link>
            </div>
          </aside>

          {/* ── Fixed Position Floating Submenu Flyout (High Contrast, Never Clipped) ── */}
          {flyoutState && activeFlyoutGroupObj && activeFlyoutVisibleItems.length > 0 && (
            <div
              key={flyoutState.groupId}
              id="light-theme-flyout-portal"
              onMouseEnter={handleLightFlyoutMouseEnter}
              onMouseLeave={handleLightFlyoutMouseLeave}
              style={{
                top: `${flyoutState.top}px`,
                backgroundColor: "var(--portal-sidebar-bg, #0f172a)",
                borderColor: "rgba(255, 255, 255, 0.12)",
                fontFamily: 'var(--portal-font-family, Inter, sans-serif)',
                maxHeight: "calc(100vh - 20px)",
              }}
              className="fixed left-[84px] w-64 rounded-r-xl rounded-bl-xl shadow-2xl border border-white/10 z-[999] py-1.5 animate-in fade-in zoom-in-95 duration-150 flex flex-col overflow-hidden"
            >
              {/* Submenu Title */}
              <div
                style={{
                  backgroundColor: "rgba(0, 0, 0, 0.25)",
                  borderColor: "rgba(255, 255, 255, 0.1)",
                }}
                className="px-4 py-2 text-xs font-semibold border-b flex items-center justify-between shrink-0"
              >
                <span style={{ color: "#ffffff" }} className="font-semibold">{activeFlyoutGroupObj.label}</span>
                <span style={{ color: "rgba(255, 255, 255, 0.6)" }} className="text-xs font-normal">Menu</span>
              </div>

              {/* Submenu Links - Hidden scrollbar but seamlessly scrollable */}
              <div
                style={{
                  scrollbarWidth: "none",
                  msOverflowStyle: "none",
                }}
                className="py-1 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
              >
                {activeFlyoutVisibleItems.map((item) => {
                  const hasExactMatch = activeFlyoutVisibleItems.some((i) => pathname === i.href);
                  const active = hasExactMatch
                    ? pathname === item.href
                    : pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href + "/"));
                  const isExternal = (item as any).external;

                  const itemContent = (
                    <div className="flex items-center justify-between w-full">
                      <span style={{ color: active ? "#ffffff" : "rgba(255, 255, 255, 0.75)" }} className="truncate font-medium group-hover:!text-white">
                        {item.label}
                      </span>
                      {item.href === "/leaves/approvals" && pendingLeavesCount > 0 && (
                        <span className="bg-[#ff5252] text-white text-xs font-semibold rounded-full px-1.5 py-0.5 min-w-[20px] text-center ml-2">
                          {pendingLeavesCount}
                        </span>
                      )}
                      {item.href === "/leaves/approvals?tab=wfh" && pendingWfhCount > 0 && (
                        <span className="bg-[#ff5252] text-white text-xs font-semibold rounded-full px-1.5 py-0.5 min-w-[20px] text-center ml-2">
                          {pendingWfhCount}
                        </span>
                      )}
                      {unreadFor(item.href) > 0 && (
                        <span className="bg-[#ff5252] text-white text-xs font-semibold rounded-full px-1.5 py-0.5 min-w-[20px] text-center ml-2">
                          {unreadFor(item.href)}
                        </span>
                      )}
                      <ChevronRight style={{ color: "rgba(255, 255, 255, 0.6)" }} className="w-3.5 h-3.5 opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 transition shrink-0 ml-1 group-hover:!text-white" />
                    </div>
                  );

                  if (isExternal) {
                    return (
                      <a
                        key={`${item.href}__${item.label}`}
                        href={item.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group flex items-center px-4 py-2.5 text-[13px] transition-colors cursor-pointer"
                      >
                        {itemContent}
                      </a>
                    );
                  }

                  return (
                    <Link
                      key={`${item.href}__${item.label}`}
                      href={item.href}
                      prefetch={true}
                      onClick={() => setFlyoutState(null)}
                      data-active={active ? "true" : undefined}
                      style={{
                        backgroundColor: active ? "var(--portal-sidebar-active, #2563eb)" : "transparent",
                      }}
                      className="group flex items-center px-4 py-2.5 text-[13px] transition-colors cursor-pointer"
                    >
                      {itemContent}
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      {/* ─────────────────────────────────────────────────────────────────────────────
          SIDEBAR - DARK THEME (100% UNTOUCHED ORIGINAL WITH COLLAPSE / EXPAND DRAWER)
      ───────────────────────────────────────────────────────────────────────────── */}
      {isDark && (
        <aside className={`hidden md:flex flex-col fixed inset-y-0 left-0 z-50 bg-slate-900 border-r border-slate-800 transition duration-300 ease-in-out ${isSidebarCollapsed ? 'w-20' : 'w-64'}`}>
          <div className={`h-16 flex items-center ${isSidebarCollapsed ? 'justify-center' : 'justify-between px-4'} border-b border-slate-800 shrink-0 relative`}>
            {!isSidebarCollapsed && (
              <Link href="/dashboard" className="flex items-center min-w-0 pr-2">
                <img src="/logo-dark.png" alt="Inter Smart Logo" className="h-10 sm:h-12 w-auto object-contain shrink-0 max-w-[150px]" />
              </Link>
            )}
            <button 
              onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)} 
              className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors shrink-0"
            >
              {isSidebarCollapsed ? <PanelLeftOpen className="w-6 h-6" /> : <PanelLeftClose className="w-5 h-5" />}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto overflow-x-hidden py-4 custom-scrollbar">
            <nav className="space-y-6">
              {/* Standalone Links */}
              <div className="px-3">
                {STANDALONE.map(({ href, label, icon: Icon }) => {
                  const active = pathname === href;
                  return (
                    <Link key={href} href={href} prefetch={true} className={`flex items-center gap-3 px-3 py-2.5 text-sm font-semibold transition-colors rounded-xl ${active ? "bg-amber-500/20 text-amber-400" : "text-slate-400 hover:bg-slate-800 hover:text-white"}`} title={isSidebarCollapsed ? label : undefined}>
                      <Icon className="h-5 w-5 shrink-0" />
                      {!isSidebarCollapsed && <span className="truncate">{label}</span>}
                    </Link>
                  );
                })}
              </div>

              {/* Nav Groups */}
              {navGroups.map((group) => {
                if (!groupHasVisibleItems(group, userRole, userPermissions)) return null;
                const visibleItems = group.items.filter((item) => isItemVisible(item, userRole, userPermissions));
                const isOpen = openGroup === group.id;
                const groupActive = pathBelongsToGroup(group, pathname);
                const GroupIcon = group.icon;

                return (
                  <div key={group.id} className="px-3">
                    {!isSidebarCollapsed && (
                      <div className="px-3 mb-2 text-xs font-semibold text-slate-500">
                        {group.label}
                      </div>
                    )}
                    
                    {isSidebarCollapsed ? (
                      <button onClick={() => { setIsSidebarCollapsed(false); setOpenGroup(group.id); }} className={`w-full flex items-center justify-center p-2.5 text-sm font-semibold transition-colors rounded-xl ${groupActive ? "text-amber-400 bg-amber-500/10" : "text-slate-400 hover:text-white hover:bg-slate-800"}`} title={group.label}>
                         <GroupIcon className="h-5 w-5 shrink-0" />
                      </button>
                    ) : (
                      <div className="space-y-1">
                        <button onClick={() => toggleGroup(group.id)} className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-semibold transition-colors rounded-xl ${groupActive && !isOpen ? "text-amber-400" : "text-slate-400 hover:text-white hover:bg-slate-800"}`}>
                          <span className="flex items-center gap-3 min-w-0">
                            <GroupIcon className="h-5 w-5 shrink-0" />
                            <span className="truncate">{group.label}</span>
                          </span>
                          <ChevronDown className={`h-4 w-4 shrink-0 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
                        </button>
                        
                        {isOpen && (
                          <div className="mt-1 space-y-1">
                            {visibleItems.map((item) => {
                              const hasExactMatch = visibleItems.some((i) => pathname === i.href);
                              const active = hasExactMatch ? pathname === item.href : pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href + "/"));
                              const isExternal = (item as any).external;

                              const itemContent = (
                                <>
                                  <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0 opacity-60 ml-2" />
                                  <span className="flex items-center gap-2 truncate">
                                    {item.label}
                                    {item.href === "/leaves/approvals" && pendingLeavesCount > 0 && (
                                      <span className="bg-red-500 text-white text-xs font-semibold rounded-full px-1.5 py-0.5 min-w-[20px] text-center shrink-0">{pendingLeavesCount}</span>
                                    )}
                                    {item.href === "/leaves/approvals?tab=wfh" && pendingWfhCount > 0 && (
                                      <span className="bg-red-500 text-white text-xs font-semibold rounded-full px-1.5 py-0.5 min-w-[20px] text-center shrink-0">{pendingWfhCount}</span>
                                    )}
                                    {unreadFor(item.href) > 0 && (
                                      <span className="bg-red-500 text-white text-xs font-semibold rounded-full px-1.5 py-0.5 min-w-[20px] text-center shrink-0">{unreadFor(item.href)}</span>
                                    )}
                                  </span>
                                </>
                              );

                              if (isExternal) {
                                return (
                                  <a key={item.href} href={item.href} target="_blank" rel="noopener noreferrer" className={`flex items-center gap-3 pl-8 pr-3 py-2 text-sm transition-colors rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white`}>
                                    {itemContent}
                                  </a>
                                );
                              }

                              return (
                                <Link key={item.href} href={item.href} prefetch={true} className={`flex items-center gap-3 pl-8 pr-3 py-2 text-sm transition-colors rounded-xl ${active ? "bg-amber-500/20 text-amber-400 font-semibold" : "text-slate-400 hover:bg-slate-800 hover:text-white"}`}>
                                  {itemContent}
                                </Link>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>
          </div>
          
          {/* User Profile Area (Desktop Bottom) */}
          {!isSidebarCollapsed && (
            <div className="p-4 border-t border-slate-800 shrink-0">
               <Link href="/profile" className="flex items-center gap-3 hover:bg-slate-800 p-2 rounded-xl transition-colors cursor-pointer">
                <RoyalAvatar
                  src={user?.profile_photo_path}
                  name={`${user?.first_name} ${user?.last_name}`}
                  userId={user?.id}
                  className="w-9 h-9 rounded-full bg-amber-400 text-sm font-semibold text-white"
                />
                <div className="min-w-0 flex-1">
                  <RoyalName
                    name={`${user?.first_name} ${user?.last_name}`}
                    userId={user?.id}
                    className="text-sm font-semibold text-white truncate"
                  />
                  <p className="text-xs text-slate-400 truncate">{user?.role}</p>
                </div>
              </Link>
            </div>
          )}
        </aside>
      )}

      {/* Main Wrapper */}
      <div id="dos-window" data-home={pathname === "/dashboard"} className={`flex-1 flex flex-col min-w-0 min-h-screen transition duration-300 ease-in-out ${
        isRecent ? (recentCollapsed ? 'md:pl-[64px]' : 'md:pl-[240px]') : !isDark ? 'md:pl-[84px]' : isSidebarCollapsed ? 'md:pl-20' : 'md:pl-64'
      }`}>
        {/* ── FIXED TOP HEADER & SUB-TABS BAR (ALWAYS PINNED AT TOP ON SCROLL) ── */}
        <div
          id="global-fixed-header-container"
          className={`fixed top-0 right-0 z-50 transition duration-300 ease-in-out shadow-md ${
            isRecent ? (recentCollapsed ? 'left-0 md:left-[64px]' : 'left-0 md:left-[240px]') : !isDark ? 'left-0 md:left-[84px]' : isSidebarCollapsed ? 'left-0 md:left-20' : 'left-0 md:left-64'
          }`}
        >


          {/* ── TOP HEADER (DYNAMIC CUSTOMIZATION COLOR FOR LIGHT THEME, SLATE-900 FOR DARK THEME) ── */}
          <header
            id="portal-top-header"
            style={{
              backgroundColor: !isDark ? "var(--portal-header-bg, #00806E)" : undefined,
              color: !isDark ? "var(--portal-header-text, #ffffff)" : undefined,
              fontFamily: 'var(--portal-font-family, Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif)'
            }}
            className={`${
              !isDark ? "" : "bg-slate-900/95 border-b border-white/10 text-slate-200"
            } transition-colors w-full`}
          >
            <div className="px-2.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-1.5 sm:gap-6">
              
              {/* Left: Mobile Hamburger + Logo */}
              <div className="flex items-center gap-1.5 sm:gap-4 shrink-0 min-w-0">
                <button
                  style={{ backgroundColor: "transparent", border: "none", outline: "none", boxShadow: "none", color: "var(--portal-header-text, #ffffff)" }}
                  className="portal-header-icon w-9 h-9 min-[360px]:w-10 min-[360px]:h-10 flex items-center justify-center -ml-1 bg-transparent hover:!bg-transparent active:!bg-transparent focus:!bg-transparent focus:outline-none shrink-0 md:hidden cursor-pointer"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-label="Toggle menu"
                >
                  {menuOpen ? <X className="h-6 w-6 portal-header-icon" style={{ color: "var(--portal-header-text, #ffffff)" }} /> : <Menu className="h-6 w-6 portal-header-icon" style={{ color: "var(--portal-header-text, #ffffff)" }} />}
                </button>
                
                <Link href="/dashboard" className="flex items-center shrink-0 min-w-0">
                  <img
                    src={customizationSettings?.logo_url || "/logo.png"}
                    alt="Logo"
                    className="h-6 sm:h-9 w-auto max-w-[90px] sm:max-w-none object-contain object-left brightness-0 invert"
                  />
                </Link>
              </div>

              {/* Center: Search Bar with in-place expandable dropdown */}
              <div className="flex-1 max-w-lg mx-auto relative hidden sm:block">
                <button
                  type="button"
                  onClick={() => setSearchModalOpen((prev) => !prev)}
                  className="portal-search-input-btn w-full bg-white hover:bg-slate-50 transition-colors rounded-full px-4 py-2 flex items-center justify-between text-xs text-slate-600 shadow-md border border-white/30 cursor-pointer group"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Search className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                    <span className="text-slate-400 font-normal truncate">
                      Search
                    </span>
                  </div>
                  <kbd className="portal-keycap shrink-0 ml-2">
                    Alt + K
                  </kbd>
                </button>

                {/* In-place Expandable Command Palette on desktop */}
                <CommandPalette open={searchModalOpen} onOpenChange={setSearchModalOpen} />
              </div>

              {/* Right: Actions & User Avatar */}
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto">
                {/* Mobile search trigger */}
                <button
                  type="button"
                  onClick={() => setSearchModalOpen(true)}
                  style={{ color: "var(--portal-header-text, #ffffff)" }}
                  className="header-action-btn w-9 h-9 min-[360px]:w-10 min-[360px]:h-10 flex items-center justify-center rounded-full hover:bg-white/15 active:bg-white/25 sm:hidden transition-colors cursor-pointer shrink-0"
                  aria-label="Search"
                >
                  <Search className="w-5 h-5 portal-header-icon" style={{ color: "var(--portal-header-text, #ffffff)" }} />
                </button>

                <button
                  onClick={() => setSearchModalOpen(true)}
                  style={{ color: "var(--portal-header-text, #ffffff)" }}
                  className="header-action-btn p-2 rounded-full hover:bg-white/15 hidden md:flex transition-colors cursor-pointer shrink-0"
                  title="Quick launch"
                  aria-label="Quick launch"
                >
                  <Command className="w-5 h-5 portal-header-icon" style={{ color: "var(--portal-header-text, #ffffff)" }} />
                </button>

                {/* Bookmarks (Hidden on small mobile to prevent header overflow) */}
                <div className="hidden sm:block">
                  <BookmarksDropdown />
                </div>

                {/* macOS Sticky Notes Header Action */}
                <button
                  type="button"
                  onClick={toggleStickyNotes}
                  style={{ color: "var(--portal-header-text, #ffffff)" }}
                  className="header-action-btn w-9 h-9 min-[360px]:w-10 min-[360px]:h-10 flex items-center justify-center rounded-full hover:bg-white/15 active:bg-white/25 transition-colors cursor-pointer shrink-0 relative"
                  title="Sticky Notes (macOS Stickies)"
                  aria-label="Toggle Sticky Notes"
                >
                  <StickyNote className="w-5 h-5 portal-header-icon" style={{ color: "var(--portal-header-text, #ffffff)" }} />
                  {notesCount > 0 && (
                    <span className="portal-badge absolute -top-0.5 -right-0.5">
                      {notesCount > 99 ? '99+' : notesCount}
                    </span>
                  )}
                </button>

                {/* Quick Chat Header Action */}
                <Link
                  href={latestConversationId ? `/chat?conversationId=${latestConversationId}` : "/chat"}
                  style={{ color: "var(--portal-header-text, #ffffff)" }}
                  className="header-action-btn w-9 h-9 min-[360px]:w-10 min-[360px]:h-10 flex items-center justify-center rounded-full hover:bg-white/15 active:bg-white/25 transition-colors cursor-pointer shrink-0 relative"
                  title={unreadChatCount > 0 ? `${unreadChatCount} new message(s) - Open Direct Chat` : "Direct Chat"}
                  aria-label="Open Direct Chat"
                >
                  <MessageSquare className="w-5 h-5 portal-header-icon" style={{ color: "var(--portal-header-text, #ffffff)" }} />
                  {unreadChatCount > 0 && (
                    <span className="portal-badge absolute -top-0.5 -right-0.5">
                      {unreadChatCount > 99 ? "99+" : unreadChatCount}
                    </span>
                  )}
                </Link>

                <NotificationDropdown />

                <DropdownMenu>
                  <DropdownMenuTrigger
                    className="w-9 h-9 min-[360px]:w-10 min-[360px]:h-10 flex items-center justify-center rounded-full hover:bg-white/15 active:bg-white/25 transition-colors cursor-pointer shrink-0 ml-0.5 focus-visible:outline-2 focus-visible:outline-white"
                    aria-label="Account menu"
                    title={`${user?.first_name} ${user?.last_name}`}
                  >
                    <RoyalAvatar
                      src={user?.profile_photo_path}
                      name={`${user?.first_name} ${user?.last_name}`}
                      userId={user?.id}
                      className="w-7.5 h-7.5 sm:w-8 sm:h-8 rounded-full ring-1.5 ring-white/30"
                    />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="bg-white border-slate-200 min-w-40">
                    <DropdownMenuItem onClick={() => router.push("/profile")} className="cursor-pointer text-slate-700">
                      My profile
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setThemeOpen(true)} className="cursor-pointer text-slate-700">
                      <Palette className="mr-2 h-4 w-4" /> Change theme
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setGestureOpen(true)} className="cursor-pointer text-slate-700">
                      <Hand className="mr-2 h-4 w-4" /> Hand and eye control
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={handleLogout} className="cursor-pointer text-slate-700">
                      <LogOut className="mr-2 h-4 w-4" /> Logout
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>

            {/* Mobile-only Command Palette */}
            <div className="sm:hidden">
              <CommandPalette open={searchModalOpen} onOpenChange={setSearchModalOpen} />
            </div>
          </header>
          <DesktopContextMenu onOpenSearch={() => setSearchModalOpen(true)} />
          <DesktopShell apps={dosApps} all={dosAll} />

          {/* ── KEKA SUB-HEADER TAB NAVIGATION BAR (STICKY WITH HEADER - ZERO SCROLLBAR, FULL HEIGHT) ── */}
          <div
            id="sub-header-tabs-bar"
            style={{
              backgroundColor: !isDark ? "var(--portal-sub-header-bg, #ffffff)" : undefined,
              fontFamily: 'var(--portal-font-family, Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif)'
            }}
            className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 overflow-hidden w-full transition-colors"
          >
            <style>{`
              #sub-header-tabs-bar, #sub-header-tabs-bar * {
                scrollbar-width: none !important;
                -ms-overflow-style: none !important;
              }
              #sub-header-tabs-bar ::-webkit-scrollbar {
                display: none !important;
                width: 0 !important;
                height: 0 !important;
              }
              /* Force no background on ALL sub-header tab links — underline only */
              #sub-header-tabs-bar a {
                background-color: transparent !important;
                background: none !important;
              }
              #sub-header-tabs-bar a:hover {
                background-color: transparent !important;
                background: none !important;
                opacity: 0.75;
              }
            `}</style>
            <div className="px-4 sm:px-8 flex items-center gap-6 sm:gap-8 h-11 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {subTabs.map((tab) => {
                const active = tab.external
                  ? false
                  : tab.href === "/dashboard"
                  ? pathname === "/dashboard"
                  : pathname === tab.href || pathname.startsWith(tab.href + "/");

                return (
                  <Link
                    key={tab.href}
                    href={tab.href}
                    prefetch={!tab.external}
                    {...(tab.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                    data-subtab={active ? "active" : "inactive"}
                    style={{
                      fontFamily: 'var(--portal-font-family, Inter, sans-serif)',
                      fontSize: "14px",
                      lineHeight: "16px",
                      fontWeight: active ? 600 : 500,
                      color: active
                        ? "var(--portal-sub-header-active, var(--portal-primary-color, #2563eb))"
                        : "rgb(71, 85, 105)",
                      backgroundColor: "transparent",
                    }}
                    className="relative h-full flex items-center transition-colors shrink-0 gap-1.5 cursor-pointer focus:outline-none focus:ring-0 !bg-transparent hover:!bg-transparent active:!bg-transparent focus:!bg-transparent"
                  >
                    <span className="py-2">{tab.label}</span>
                    {tab.badge && (
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-500 inline-block" />
                    )}
                    {/* Underline only — no background fill on active tab */}
                    {active && (
                      <span
                        style={{ backgroundColor: "var(--portal-sub-header-active, var(--portal-primary-color, #2563eb))" }}
                        className="absolute bottom-0 inset-x-0 h-[2.5px] rounded-t-sm"
                      />
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        </div>

        {/* Precise Spacer for Fixed 104px Header (64px Purple Bar + 40px SubTabs) */}
        <DesktopTitleBar items={dosAll} />
        <div className="dos-spacer h-[104px] shrink-0 w-full" />
        <DesktopHomeGrid apps={dosApps} />

        {/* Page Content (Full width across wide displays, zero awkward side gaps) */}
        <main key={pathname} className="flex-1 px-4 sm:px-6 lg:px-8 xl:px-10 pt-4 sm:pt-5 pb-14 sm:pb-16 w-full max-w-full relative z-0 [isolation:isolate]" data-phone-dock={user?.role !== "Super Admin" && !pathname.startsWith("/chat") ? "" : undefined}>
          {isPlanner && <PlannerBanner pathname={pathname} />}
          {children}
        </main>

        {/* ── FLASH MARQUEE (PINNED AT BOTTOM IN HEADER PURPLE WITH WHITE TEXT) ── */}
        <RecognitionTicker isDark={isDark} isSidebarCollapsed={isSidebarCollapsed} isRecent={isRecent} isRecentCollapsed={recentCollapsed} />
        <DoubleClickGuard />
        <StaleTabGuard />
      </div>

      {/* ─────────────────────────────────────────────────────────────────────────────
          MOBILE DRAWER (HIGH CONTRAST BRIGHT TEXT FOR ALL DEVICES, ZERO OVERFLOW BUG)
      ───────────────────────────────────────────────────────────────────────────── */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <style>{`
            #mobile-nav-drawer, #mobile-nav-drawer * {
              box-sizing: border-box;
            }
            #mobile-nav-drawer ::-webkit-scrollbar {
              display: none !important;
              width: 0 !important;
              height: 0 !important;
            }
            #mobile-nav-drawer a {
              color: #ffffff !important;
              text-decoration: none !important;
            }
            #mobile-nav-drawer .drawer-category-title {
              color: #8ea7bc !important;
            }
            #mobile-nav-drawer .drawer-subitem {
              color: #f1f5f9 !important;
            }
            #mobile-nav-drawer .drawer-subitem:hover {
              color: #ffffff !important;
              background-color: #133249 !important;
            }
            #mobile-nav-drawer .drawer-subitem-active {
              color: #ffffff !important;
              background-color: #071724 !important;
            }
          `}</style>
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={closeMenu} />
          <div
            id="mobile-nav-drawer"
            style={{
              backgroundColor: "#0e2638",
              fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
            }}
            className="relative w-4/5 max-w-xs border-r border-[#1a3a52] flex flex-col h-full z-10 text-white shadow-2xl overflow-hidden"
          >
            {/* Drawer Header */}
            <div className="h-16 flex items-center justify-between px-5 border-b border-[#1a3a52] bg-[#0c2233] shrink-0">
              <img
                src={customizationSettings?.logo_url || "/logo.png"}
                alt="Logo"
                className="h-8 object-contain brightness-0 invert"
              />
              <button
                onClick={closeMenu}
                style={{ backgroundColor: "transparent", border: "none" }}
                className="p-1.5 rounded-lg text-[#8ea7bc] hover:text-white hover:bg-[#133249] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Drawer Navigation List with High-Contrast Text */}
            <div
              style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
              className="flex-1 overflow-y-auto overflow-x-hidden py-4 px-3 space-y-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {STANDALONE.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  prefetch={true}
                  onClick={closeMenu}
                  style={{ backgroundColor: "#071724", color: "#ffffff" }}
                  className="flex items-center gap-3.5 px-3.5 py-2.5 text-sm font-semibold rounded-xl border border-white/10 shadow-sm cursor-pointer hover:bg-[#133249]"
                >
                  <Icon className="h-5 w-5 text-amber-400 shrink-0" />
                  <span style={{ color: "#ffffff" }} className="font-semibold text-white">{label}</span>
                </Link>
              ))}

              {/* Mobile Drawer Sticky Notes Shortcut */}
              <button
                type="button"
                onClick={() => {
                  closeMenu();
                  toggleStickyNotes();
                }}
                style={{ backgroundColor: "#071724", color: "#ffffff" }}
                className="w-full flex items-center justify-between px-3.5 py-2.5 text-sm font-semibold rounded-xl border border-white/10 shadow-sm cursor-pointer hover:bg-[#133249]"
              >
                <div className="flex items-center gap-3.5">
                  <PenLine3D className="h-5 w-5 shrink-0" />
                  <span style={{ color: "#ffffff" }} className="font-semibold text-white">Sticky Notes</span>
                </div>
                {notesCount > 0 && (
                  <span className="bg-amber-400 text-slate-900 text-xs font-semibold px-2 py-0.5 rounded-full">
                    {notesCount}
                  </span>
                )}
              </button>

              {navGroups.map((group) => {
                if (!groupHasVisibleItems(group, userRole, userPermissions)) return null;
                const visibleItems = group.items.filter((item) => isItemVisible(item, userRole, userPermissions));
                const GroupIcon = group.icon;

                return (
                  <div key={group.id} className="space-y-1.5 pt-2">
                    <div className="px-3 text-xs font-semibold flex items-center gap-2">
                      <GroupIcon className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                      <span className="drawer-category-title font-semibold">{group.label}</span>
                    </div>
                    <div className="space-y-1 pl-2 border-l border-[#1a3a52] ml-2">
                      {visibleItems.map((item) => {
                        const hasExactMatch = visibleItems.some((i) => pathname === i.href);
                        const active = hasExactMatch
                          ? pathname === item.href
                          : pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href + "/"));

                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            prefetch={true}
                            onClick={closeMenu}
                            className={`flex items-center justify-between px-3 py-2 text-xs rounded-lg transition-colors cursor-pointer ${
                              active ? "drawer-subitem-active font-bold border-l-2 border-amber-400" : "drawer-subitem font-normal"
                            }`}
                          >
                            <span style={{ color: active ? "#ffffff" : "#f1f5f9" }} className="truncate font-medium">
                              {item.label}
                            </span>
                            <ChevronRight style={{ color: "#8ea7bc" }} className="w-3.5 h-3.5 shrink-0 ml-1" />
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Drawer Bottom User & Logout */}
            <div className="p-4 border-t border-[#1a3a52] bg-[#0c2233] space-y-3 shrink-0">
              <div className="flex items-center gap-3">
                <RoyalAvatar
                  src={user?.profile_photo_path}
                  name={`${user?.first_name} ${user?.last_name}`}
                  userId={user?.id}
                  className="w-9 h-9 rounded-full"
                />
                <div className="min-w-0 flex-1">
                  <div style={{ color: "#ffffff" }} className="text-sm font-semibold text-white truncate">
                    {user?.first_name} {user?.last_name}
                  </div>
                  <div style={{ color: "#8ea7bc" }} className="text-xs text-[#8ea7bc] truncate">
                    {user?.role}
                  </div>
                </div>
              </div>
              <button
                onClick={handleLogout}
                style={{ color: "#ffffff", backgroundColor: "#dc2626" }}
                className="w-full flex items-center justify-center gap-2 py-2.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl transition shadow-md cursor-pointer border border-red-500"
              >
                <LogOut className="h-4 w-4 text-white" />
                <span style={{ color: "#ffffff" }} className="text-white font-semibold">Logout</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <ThemePickerDialog open={themeOpen} onClose={() => setThemeOpen(false)} />
      {user && <GestureControl key={user.id} userId={user.id} open={gestureOpen} onClose={() => setGestureOpen(false)} onSearch={() => setSearchModalOpen(true)} />}
      {isPlanner && <><ChartFills /><PlannerWaterNudge /></>}

      {/* Floating Sticky Notes Widget (Available across all user roles) */}
      <StickyNotesWidget />

      {/* Floating AI Portal Assistant Chat Widget */}
      <ChatWidget onGestures={() => setGestureOpen(true)} />

      {/* Mobile/Tablet: Add to Home Screen bottom sheet matching native iOS/Android style */}
      <AddToHomeScreenModal />

      {/* Desktop: Push Notification Cookie-Consent Style Bottom Popup */}
      <DesktopPushConsent />

      {/* Global Side Chats System */}
      <SideChatsContainer />
    </div>
  );
}
