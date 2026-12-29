"use client";

import { useEffect } from "react";

const CARD = '.dash-card, .wave-card, .premium-card, .ab-root section, :is(div, a)[class~="bg-white"]:is([class~="rounded-md"], [class~="rounded-2xl"])[class~="border"]';
const TONES = 8;

/**
 * Dashboard cards, in page order. Every theme: cards rise into place as they are scrolled to (hover lift is in globals.css).
 * `tones` (Analytics Bento theme): also numbers the figure cards and link tiles, which themes.css fills with solid colours, and the content cards, which get a light colour each.
 */
export function CardTones({ tones = false }: { tones?: boolean }) {
  useEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const known = new WeakSet<Element>();

    const shown = new IntersectionObserver((entries) => {
      entries.filter((e) => e.isIntersecting).forEach((e, i) => {
        shown.unobserve(e.target);
        // translate and scale as their own properties: the themes force `transform: none` on some cards
        e.target.animate([{ opacity: 0, translate: "0 22px", scale: "0.97" }, { opacity: 1, translate: "0 0", scale: "1" }],
          { duration: 520, delay: i * 70, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards" });
      });
    });

    const paint = () => {
      let n = 0, soft = 0;
      main.querySelectorAll<HTMLElement>(CARD).forEach((el) => {
        // only whole cards: nothing nested in another card, the welcome banner or a pop-up
        if (el.parentElement?.closest(`${CARD}, #welcome-hero-banner, #welcome-hero-banner-admin, [role="dialog"], .fixed`)) {
          el.removeAttribute("data-tone");
          el.removeAttribute("data-tint");
          el.removeAttribute("data-dash-card");
          return;
        }
        el.setAttribute("data-dash-card", "");
        if (tones) {
          const solid = el.matches("a, a > *") || !!el.querySelector(":scope > .kpi-number");
          el.setAttribute(solid ? "data-tone" : "data-tint", String(((solid ? n++ : soft++) % TONES) + 1));
          el.removeAttribute(solid ? "data-tint" : "data-tone");
        }
        if (!still && !known.has(el)) {
          known.add(el);
          shown.observe(el);
        }
      });
    };
    paint();
    // cards arrive as their data loads
    const seen = new MutationObserver(paint);
    seen.observe(main, { childList: true, subtree: true });
    return () => {
      seen.disconnect();
      shown.disconnect();
      main.querySelectorAll("[data-tone], [data-tint], [data-dash-card]").forEach((el) => {
        el.removeAttribute("data-tone");
        el.removeAttribute("data-tint");
        el.removeAttribute("data-dash-card");
      });
    };
  }, [tones]);
  return null;
}
