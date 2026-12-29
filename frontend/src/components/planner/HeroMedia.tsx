"use client";

import { useEffect, useRef } from "react";
import { resolveCustomizationAssetUrl } from "@/services/customization";

/** Value of `planner_hero_url` that means the drawn paper scene. */
export const PAPER_SCENE = "scene";
export const isVideoUrl = (url: string) => /\.(mp4|webm|ogg|mov)($|\?)/i.test(url);

/** The admin's own video or picture behind the Planner's greeting. It stays still for people who asked for less motion. */
export function HeroMedia({ url, className = "", children }: { url: string; className?: string; children?: React.ReactNode }) {
  const src = resolveCustomizationAssetUrl(url), video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) el.pause();
    else el.play().catch(() => {}); // the browser may refuse; the first frame stays
  }, [src]);
  return (
    <div className={`relative overflow-hidden rounded-[28px] bg-[#1c2547] ${className}`}>
      {isVideoUrl(src)
        ? <video key={src} ref={video} src={src} muted loop playsInline preload="auto" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />
        // eslint-disable-next-line @next/next/no-img-element -- an uploaded file from the API host
        : <img src={src} alt="" className="absolute inset-0 h-full w-full object-cover" />}
      <span aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(90deg,rgba(11,16,48,.72),rgba(11,16,48,.3)_65%,rgba(11,16,48,.45))]" />
      <div className="relative h-full">{children}</div>
    </div>
  );
}
