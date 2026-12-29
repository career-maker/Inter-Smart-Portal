"use client";

import { useEffect } from "react";

const CARD = '.dash-card, .wave-card, .premium-card, .ab-root section, :is(div, a)[class~="bg-white"][class~="rounded-md"][class~="border"]';
const TONES = 12;

/** Analytics Bento theme: numbers the dashboard cards in page order, so themes.css can give neighbours different colours. */
export function CardTones() {
  useEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;
    const paint = () => {
      let n = 0;
      main.querySelectorAll<HTMLElement>(CARD).forEach((el) => {
        // only whole cards: nothing nested in another card, the welcome banner or a pop-up
        if (el.parentElement?.closest(`${CARD}, #welcome-hero-banner, #welcome-hero-banner-admin, [role="dialog"], .fixed`)) return el.removeAttribute("data-tone");
        el.setAttribute("data-tone", String((n++ % TONES) + 1));
      });
    };
    paint();
    // cards arrive as their data loads
    const seen = new MutationObserver(paint);
    seen.observe(main, { childList: true, subtree: true });
    return () => {
      seen.disconnect();
      main.querySelectorAll("[data-tone]").forEach((el) => el.removeAttribute("data-tone"));
    };
  }, []);
  return null;
}
