export type Tone = "blue" | "violet" | "coral" | "green" | "sun" | "sky" | "pink" | "ink";

/** Something with a time today. Minutes from midnight. */
export interface Block {
  id: string;
  title: string;
  start: number;
  end: number;
  tone: Tone;
  /** still going on */
  live?: boolean;
}

export const fmt = (m: number) => {
  const hh = Math.floor(m / 60);
  const mm = Math.round(m % 60);
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
};

/** Tile gradients and ink colours, shared by every card. */
export const TONE: Record<Tone, { bg: string; ink: string; soft: string }> = {
  blue: { bg: "linear-gradient(150deg, #4f6bff 0%, #2f45d6 100%)", ink: "var(--dl-tone-blue)", soft: "var(--dl-soft-blue)" },
  violet: { bg: "linear-gradient(150deg, #9a7dff 0%, #6a4ae8 100%)", ink: "var(--dl-tone-violet)", soft: "var(--dl-soft-violet)" },
  coral: { bg: "linear-gradient(150deg, #ff8fa6 0%, #e5486a 100%)", ink: "var(--dl-tone-coral)", soft: "var(--dl-soft-coral)" },
  green: { bg: "linear-gradient(150deg, #2fd39a 0%, #0e9f6e 100%)", ink: "var(--dl-tone-green)", soft: "var(--dl-soft-green)" },
  sky: { bg: "linear-gradient(150deg, #5ec8ff 0%, #1d8fe1 100%)", ink: "var(--dl-tone-sky)", soft: "var(--dl-soft-sky)" },
  sun: { bg: "linear-gradient(150deg, #ffd25e 0%, #f5a700 100%)", ink: "var(--dl-tone-sun)", soft: "var(--dl-soft-sun)" },
  pink: { bg: "linear-gradient(150deg, #ff9ccf 0%, #e0559b 100%)", ink: "var(--dl-tone-pink)", soft: "var(--dl-soft-pink)" },
  ink: { bg: "linear-gradient(150deg, #3a4370 0%, #0e1530 100%)", ink: "var(--dl-tone-ink)", soft: "var(--dl-soft-ink)" },
};
