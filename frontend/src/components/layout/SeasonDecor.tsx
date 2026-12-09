"use client";

// Season Celebration add-on: garland + falling snow. Visibility is driven by html[data-season] (globals.css).
const FLAKES = Array.from({ length: 24 }, (_, i) => ({
  left: `${(i * 41) % 100}%`,
  size: 3 + (i % 4),
  dur: 9 + (i % 7) * 2,
  delay: -((i * 5) % 14),
}));

export function SeasonDecor() {
  return (
    <>
      <div className="season-garland" aria-hidden="true">
        {Array.from({ length: 150 }, (_, i) => (
          <i key={i} style={{ ["--d" as string]: `${(i % 7) * 0.3}s` }} />
        ))}
      </div>
      <div className="season-snow" aria-hidden="true">
        {FLAKES.map((f, i) => (
          <i key={i} style={{ left: f.left, width: f.size, height: f.size, animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s` }} />
        ))}
      </div>
    </>
  );
}
