"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { Phone, Mail, ChevronRight, UserPlus, Search } from "lucide-react";
import { LifeBuoy3D } from "@/components/ui/icons3d";
import { useAuthStore } from "@/store/auth";
import api from "@/services/api";
import emergencyContactsApi, { EmergencyContact } from "@/services/emergencyContacts";

const fallbackAvatarBgs = [
  "bg-[var(--portal-primary-color)]",
  "bg-indigo-600",
  "bg-blue-600",
  "bg-rose-500",
  "bg-emerald-600",
  "bg-amber-600",
  "bg-purple-600",
];

export function EmergencyContactsCard({
  title = "Emergency Contacts",
  subtitle = "We're here to assist you",
  className = "",
}: {
  title?: string;
  subtitle?: string;
  className?: string;
}) {
  const { user } = useAuthStore();
  const userRoleStr = (user?.role || "").toLowerCase();
  const isSuperAdmin =
    userRoleStr.includes("super admin") ||
    userRoleStr === "admin" ||
    (Array.isArray((user as any)?.roles) &&
      (user as any).roles.some(
        (r: any) =>
          typeof r === "string" &&
          (r.toLowerCase().includes("admin") || r.toLowerCase().includes("super"))
      ));

  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [loading, setLoading] = useState(true);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState(false);

  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const filtered = q
    ? contacts.filter((c) =>
        [c.name, c.role, c.department, c.email, c.phone]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))
      )
    : contacts;
  // Auto-scroll only when content overflows and not searching; list rendered twice for a seamless loop.
  const auto = scroll && !q;
  const list = auto ? [...filtered, ...filtered] : filtered;
  const hover = useRef(false);
  const holdUntil = useRef(0);

  useEffect(() => {
    const box = boxRef.current, el = listRef.current;
    if (!box || !el) return;
    const total = auto ? el.scrollHeight / 2 : el.scrollHeight;
    setScroll(total > box.clientHeight);
  }, [filtered, auto]);

  useEffect(() => {
    if (boxRef.current) boxRef.current.scrollTop = 0;
  }, [q]);

  // The list glides with a transform: scrollTop only moves in whole pixels, which looked like flicker at this speed.
  // Hovering, or touching/scrolling in the last 3s, hands the position to scrollTop so the user can scroll by hand.
  useEffect(() => {
    const box = boxRef.current, el = listRef.current;
    if (!auto || !box || !el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0, last = performance.now(), shift = 0;
    const settle = () => {
      if (!shift) return;
      el.style.transform = "";
      box.scrollTop += shift;
      shift = 0;
    };
    const tick = (now: number) => {
      const dt = Math.min(now - last, 50); // no jump after the tab was in the background
      last = now;
      if (hover.current || now < holdUntil.current) {
        settle();
      } else {
        // One full copy of the list: from the first row to the same row in the second copy
        const loop = el.children[el.children.length / 2].getBoundingClientRect().top - el.children[0].getBoundingClientRect().top;
        shift += dt * 0.025; // ~25px/s
        const over = box.scrollTop + shift - loop;
        if (over >= 0) {
          box.scrollTop = 0;
          shift = over;
        }
        el.style.transform = `translate3d(0, ${-shift}px, 0)`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      settle();
    };
  }, [auto, filtered]);

  const hold = () => { holdUntil.current = performance.now() + 3000; };

  useEffect(() => {
    let isMounted = true;

    const fetchContacts = async () => {
      try {
        setLoading(true);
        const res = await emergencyContactsApi.getContacts();
        let list: EmergencyContact[] = Array.isArray(res?.contacts) ? res.contacts : [];

        // If any contact is missing profile_photo_path, fetch employee directory to resolve photos
        const needsPhotos = list.some((c) => !c.profile_photo_path && !c.profile_photo_url);
        if (needsPhotos && list.length > 0) {
          try {
            const empRes = await api.get("/employees", { params: { per_page: "all" } });
            const empList: any[] = Array.isArray(empRes.data?.data)
              ? empRes.data.data
              : Array.isArray(empRes.data)
              ? empRes.data
              : [];

            if (empList.length > 0) {
              const photoMap = new Map<string, string>();
              empList.forEach((e) => {
                const p = e.profile_photo_path || e.profile_photo_url;
                if (p) {
                  if (e.id) photoMap.set(`id:${e.id}`, p);
                  if (e.email) photoMap.set(`email:${e.email.toLowerCase().trim()}`, p);
                  if (e.name) photoMap.set(`name:${e.name.toLowerCase().trim()}`, p);
                  const full = `${e.first_name || ""} ${e.last_name || ""}`.trim();
                  if (full) photoMap.set(`name:${full.toLowerCase()}`, p);
                }
              });

              list = list.map((c) => {
                if (c.profile_photo_path || c.profile_photo_url) return c;
                const p =
                  (c.id ? photoMap.get(`id:${c.id}`) : null) ||
                  (c.email ? photoMap.get(`email:${c.email.toLowerCase().trim()}`) : null) ||
                  (c.name ? photoMap.get(`name:${c.name.toLowerCase().trim()}`) : null);
                return p ? { ...c, profile_photo_path: p, profile_photo_url: p } : c;
              });
            }
          } catch {
            // Silently continue with API returned contacts
          }
        }

        if (isMounted) {
          setContacts(list);
        }
      } catch (err) {
        console.error("Failed to load emergency contacts:", err);
        if (isMounted) {
          setContacts([]);
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    fetchContacts();

    return () => {
      isMounted = false;
    };
  }, []);

  return (
    <div
      style={{
        fontFamily:
          'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
      className={`bg-white dark:bg-slate-800 rounded-md p-5 sm:p-6 border border-slate-200/90 dark:border-slate-700/60 shadow-xs transition hover:shadow-md flex flex-col justify-between ${className}`}
    >
      {/* Card Header */}
      <div className="mb-4">
        <div className="flex items-center justify-between gap-2">
          <h2
            style={{
              fontFamily: 'var(--portal-font-family, Inter, sans-serif)',
              fontSize: "calc(14px * var(--portal-heading-multiplier, 1))",
              lineHeight: "20px",
              fontWeight: 600,
              color: "rgb(15, 24, 36)",
            }}
            className="dark:text-white flex items-center gap-2 box-title"
          >
            <LifeBuoy3D className="w-4 h-4 text-[var(--portal-primary-color)] dark:text-purple-400 shrink-0" />
            <span className="flex items-center gap-1.5">
              <span>{title}</span>
              {contacts.length > 0 && (
                <span className="text-xs font-semibold text-[var(--portal-primary-color)] dark:text-purple-300">
                  {contacts.length}
                </span>
              )}
            </span>
          </h2>
          {isSuperAdmin && (
            <Link
              href="/employees"
              title="Manage employees and assign emergency contacts"
              className="text-xs font-semibold text-[var(--portal-primary-color)] dark:text-purple-400 hover:underline flex items-center gap-0.5"
            >
              <span>Manage</span>
              <ChevronRight className="w-3 h-3" />
            </Link>
          )}
        </div>
        <p
          style={{
            fontSize: "var(--portal-desc-size, 13px)",
            lineHeight: "20px",
            color: "rgb(94, 105, 120)",
          }}
          className="dark:text-slate-400 font-normal box-subtitle card-desc"
        >
          {subtitle}
        </p>
      </div>

      {/* Loading state */}
      {loading && (
        <div className="space-y-3 py-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="animate-pulse flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-slate-200 dark:bg-slate-700 shrink-0" />
              <div className="space-y-1.5 flex-1">
                <div className="h-3.5 bg-slate-200 dark:bg-slate-700 rounded w-28" />
                <div className="h-3 bg-slate-200 dark:bg-slate-700 rounded w-20" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State - No Emergency Contacts assigned */}
      {!loading && contacts.length === 0 && (
        <div className="py-6 px-4 text-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700/70 bg-slate-50/50 dark:bg-slate-900/30 my-1">
          <div className="w-10 h-10 rounded-full bg-purple-50 dark:bg-purple-950/40 text-[var(--portal-primary-color)] dark:text-purple-400 flex items-center justify-center mx-auto mb-2.5 shadow-2xs">
            <LifeBuoy3D data-tile="" className="w-5 h-5" />
          </div>
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            No emergency contacts assigned
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs mx-auto leading-relaxed">
            Emergency contacts will appear here once assigned by administrators.
          </p>
          {isSuperAdmin && (
            <div className="mt-3">
              <Link
                href="/employees"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--portal-primary-color)] text-white hover:bg-[var(--portal-hover-color)] transition-colors shadow-2xs"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Assign in Employee Management</span>
              </Link>
            </div>
          )}
        </div>
      )}

      {/* Search */}
      {!loading && contacts.length > 0 && (
        <div className="relative mb-3">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search emergency contacts"
            aria-label="Search emergency contacts"
            className="w-full h-9 pl-8 pr-3 text-[13px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--portal-primary-color)]/30"
          />
        </div>
      )}

      {/* Assigned Contacts - auto-scrolls slowly; hover/touch/wheel pauses it and user can scroll manually */}
      {!loading && contacts.length > 0 && filtered.length === 0 && (
        <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
          No contacts match &ldquo;{query.trim()}&rdquo;
        </p>
      )}
      {!loading && filtered.length > 0 && (
        <div
          ref={boxRef}
          tabIndex={0}
          aria-label="Emergency contacts list"
          onMouseEnter={() => { hover.current = true; }}
          onMouseLeave={() => { hover.current = false; }}
          onWheel={hold}
          onTouchStart={hold}
          onTouchMove={hold}
          onTouchEnd={hold}
          onFocus={hold}
          onKeyDown={hold}
          className="ec-wrap shrink-0 grow-0 h-[220px] sm:h-[240px] overflow-y-auto overscroll-contain"
        >
          <div
            ref={listRef}
            className="space-y-3 pb-3 divide-y divide-slate-100 dark:divide-slate-700/50"
          >
          {list.map((contact, index) => {
            const avatarClass =
              contact.avatar_bg &&
              (contact.avatar_bg.startsWith("bg-[#") ||
                contact.avatar_bg.includes("indigo") ||
                contact.avatar_bg.includes("rose") ||
                contact.avatar_bg.includes("emerald") ||
                contact.avatar_bg.includes("purple") ||
                contact.avatar_bg.includes("blue"))
                ? contact.avatar_bg
                : fallbackAvatarBgs[(contact.id || index) % fallbackAvatarBgs.length];

            const photoUrl = contact.profile_photo_path || contact.profile_photo_url;

            return (
              <div
                key={`${contact.id || index}-${index}`}
                className={`space-y-1.5 ${index > 0 || auto ? "pt-3" : "pt-0"} pb-1`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`relative w-9 h-9 rounded-full ${avatarClass} text-white font-semibold text-xs flex items-center justify-center shrink-0 shadow-2xs overflow-hidden`}
                    >
                      <span className="select-none">{contact.initials || "EC"}</span>
                      {photoUrl && (
                        <img
                          src={photoUrl}
                          alt={contact.name}
                          className="absolute inset-0 w-full h-full object-cover"
                          onError={(e) => {
                            (e.currentTarget as HTMLElement).style.display = "none";
                          }}
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div
                        style={{
                          fontSize: "13px",
                          lineHeight: "20px",
                          fontWeight: 500,
                          color: "rgb(15, 24, 36)",
                        }}
                        className="dark:text-white truncate font-medium"
                      >
                        {contact.name}
                      </div>
                      <div
                        style={{
                          fontSize: "12px",
                          lineHeight: "18px",
                          color: "rgb(94, 105, 120)",
                        }}
                        className="dark:text-slate-400 font-normal truncate"
                      >
                        {contact.role}
                      </div>
                    </div>
                  </div>

                  {contact.department && (
                    <span className="hidden sm:inline-flex text-xs font-semibold text-[var(--portal-primary-color)] dark:text-purple-300 shrink-0">
                      {contact.department}
                    </span>
                  )}
                </div>

                {/* Contact channels with direct email and phone links */}
                <div className="pl-12 flex flex-wrap items-center gap-x-4 gap-y-1">
                  {contact.email && (
                    <a
                      href={`mailto:${contact.email}`}
                      style={{
                        fontSize: "13px",
                        lineHeight: "20px",
                        color: "var(--portal-primary-color, #00806E)",
                      }}
                      title={`Email ${contact.name}`}
                      className="dark:text-purple-400 inline-flex items-center gap-1.5 hover:underline transition-colors group cursor-pointer"
                    >
                      <Mail className="w-3.5 h-3.5 text-slate-400 group-hover:text-[var(--portal-primary-color)] shrink-0" />
                      <span className="font-medium truncate max-w-[200px] sm:max-w-none">
                        {contact.email}
                      </span>
                    </a>
                  )}
                  {contact.phone && (
                    <a
                      href={`tel:${contact.phone}`}
                      style={{
                        fontSize: "13px",
                        lineHeight: "20px",
                        color: "rgb(15, 24, 36)",
                      }}
                      title={`Call ${contact.name}`}
                      className="dark:text-slate-200 inline-flex items-center gap-1.5 hover:text-[var(--portal-primary-color)] dark:hover:text-purple-300 transition-colors group cursor-pointer"
                    >
                      <Phone className="w-3.5 h-3.5 text-slate-400 group-hover:text-[var(--portal-primary-color)] shrink-0" />
                      <span className="font-normal">{contact.phone}</span>
                    </a>
                  )}
                </div>
              </div>
            );
          })}
          </div>
        </div>
      )}
    </div>
  );
}

export default EmergencyContactsCard;
