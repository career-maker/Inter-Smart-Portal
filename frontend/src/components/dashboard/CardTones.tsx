"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

const CARD = '.dash-card, .wave-card, .premium-card, .ab-root section, :is(div, a)[class~="bg-white"]:is([class~="rounded-md"], [class~="rounded-2xl"])[class~="border"]';
const TONES = 8;

/**
 * Dashboard cards, in page order. Every theme: cards rise into place as they are scrolled to (hover shadow is in globals.css).
 * `tones` (Analytics Bento theme): also numbers the figure cards and link tiles, which themes.css fills with solid colours, and the content cards, which get a light colour each.
 */
export function CardTones({ tones = false }: { tones?: boolean }) {
  const tonesRef = useRef(tones);
  const repaint = useRef<(() => void) | null>(null);

  // the theme arrives after the first cards: recolour them, but do not play their entrance again
  useEffect(() => {
    tonesRef.current = tones;
    repaint.current?.();
  }, [tones]);

  useLayoutEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const waiting = new Map<Element, Animation>();
    const known = new WeakSet<Element>();
    let n = 0, soft = 0;

    const shown = new IntersectionObserver((entries) => {
      entries.filter((e) => e.isIntersecting).forEach((e, i) => {
        shown.unobserve(e.target);
        const rise = waiting.get(e.target);
        waiting.delete(e.target);
        rise?.effect?.updateTiming({ delay: Math.min(i, 5) * 60 });
        rise?.play();
      });
    });

    const paint = () => {
      main.querySelectorAll<HTMLElement>(CARD).forEach((el) => {
        // only whole cards: nothing nested in another card, the welcome banner or a pop-up
        if (el.parentElement?.closest(`${CARD}, #welcome-hero-banner, #welcome-hero-banner-admin, [role="dialog"], .fixed`)) {
          el.removeAttribute("data-tone");
          el.removeAttribute("data-tint");
          el.removeAttribute("data-dash-card");
          waiting.get(el)?.cancel();
          waiting.delete(el);
          return;
        }
        el.setAttribute("data-dash-card", "");
        if (tonesRef.current) {
          const solid = el.matches("a, a > *") || !!el.querySelector(":scope > .kpi-number");
          // a card keeps its colour: renumbering made cards change colour while others were still loading
          if (!el.hasAttribute(solid ? "data-tone" : "data-tint")) {
            el.setAttribute(solid ? "data-tone" : "data-tint", String(((solid ? n++ : soft++) % TONES) + 1));
            el.removeAttribute(solid ? "data-tint" : "data-tone");
          }
        } else {
          el.removeAttribute("data-tone");
          el.removeAttribute("data-tint");
        }
        if (!still && !known.has(el)) {
          known.add(el);
          // hidden from its very first frame; starting the fade only once seen showed the card, hid it, then showed it again
          // translate as its own property: the themes force `transform: none` on some cards
          const rise = el.animate([{ opacity: 0, translate: "0 16px" }, { opacity: 1, translate: "0 0" }],
            { duration: 480, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards" });
          rise.pause();
          waiting.set(el, rise);
          shown.observe(el);
        }
      });
    };
    repaint.current = paint;
    paint();
    // cards arrive as their data loads
    const seen = new MutationObserver(paint);
    seen.observe(main, { childList: true, subtree: true });
    return () => {
      seen.disconnect();
      shown.disconnect();
      repaint.current = null;
      waiting.forEach((rise) => rise.cancel());
      main.querySelectorAll("[data-tone], [data-tint], [data-dash-card]").forEach((el) => {
        el.removeAttribute("data-tone");
        el.removeAttribute("data-tint");
        el.removeAttribute("data-dash-card");
      });
    };
  }, []);
  return null;
}
