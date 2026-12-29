import type { CSSProperties } from "react";

/* Every table is numbered by the "Sl. No" rule at the end of app/themes.css. A table that shows one page of a longer list
   says how many rows come before it, so page 2 carries on from page 1. A table with its own numbers has class "own-numbers". */
export const slAfter = (rowsBefore: number) => ({ "--sl-from": Math.max(0, rowsBefore || 0) }) as CSSProperties;
