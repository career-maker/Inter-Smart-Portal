/** One look per page (and per season, for the calendar): its colours and the paper landmark on the hill. */
export type Pal = { sky: [string, string]; hills: [string, string, string, string, string]; sun: [string, string, string]; cloud: string; tree: string; accent: string; leaves: string[] };
export type Look = "winter" | "spring" | "summer" | "autumn" | "plans" | "health" | "money" | "family" | "library" | "journal" | "yoga" | "athlete" | "garden" | "student" | "travel" | "account";

const SUN: Pal["sun"] = ["#fff6c8", "#ffe07a", "#ffbf3a"], WARM: Pal["sun"] = ["#ffe9b8", "#ffc073", "#ff9350"], MOON: Pal["sun"] = ["#fbf7e4", "#e9e4c6", "#d6d0ad"];

export const LOOKS: Record<Look, Pal> = {
  winter: { sky: ["#3f6fcf", "#bfdcfb"], hills: ["#f4f9ff", "#d3e6fb", "#a9cbf2", "#7aa5e2", "#4c74c6"], sun: ["#fffdf0", "#fff1c4", "#ffe39a"], cloud: "#ffffff", tree: "#53618f", accent: "#ff5d6c", leaves: ["#1f9d7a", "#2bb48c", "#ffffff", "#157a66"] },
  spring: { sky: ["#3d86dc", "#ffe3ee"], hills: ["#ffd3e2", "#b9eab0", "#6fd3a0", "#36b3a0", "#2b7fc4"], sun: SUN, cloud: "#ffffff", tree: "#7a4a2a", accent: "#ff6f91", leaves: ["#ff9fc6", "#ffc2dc", "#5fd38a", "#ffffff"] },
  summer: { sky: ["#1f78dc", "#c9efff"], hills: ["#ffd86b", "#8fe3a0", "#2fc4a4", "#2a97e0", "#3c4fd0"], sun: SUN, cloud: "#ffffff", tree: "#7a4a2a", accent: "#ff5d6c", leaves: ["#ff6b6b", "#ffb020", "#22b864", "#ff8fc7"] },
  autumn: { sky: ["#5a49c4", "#ffc9a0"], hills: ["#ffc56b", "#ff9458", "#e0654f", "#a8487a", "#5a3a92"], sun: WARM, cloud: "#ffe6d8", tree: "#4a2a3a", accent: "#ffd166", leaves: ["#ffb020", "#ff7a3d", "#d8433f", "#ffd166"] },
  plans: { sky: ["#2f5fd0", "#cfe0ff"], hills: ["#a8dcb4", "#6cc79b", "#35a68f", "#2a80b8", "#3550b8"], sun: SUN, cloud: "#ffffff", tree: "#3c4a6e", accent: "#ff5d6c", leaves: ["#1d8f6c", "#2fb487", "#ffd166", "#157a66"] },
  health: { sky: ["#0f7cc4", "#c4f0ff"], hills: ["#a5e6ee", "#64cbe4", "#38a9dc", "#2583c9", "#1c5fae"], sun: SUN, cloud: "#ffffff", tree: "#1c4a7a", accent: "#ff6f7d", leaves: ["#ffffff"] },
  money: { sky: ["#0e6f6b", "#f6e3a4"], hills: ["#ffd873", "#aedc84", "#55bf88", "#239a7c", "#157265"], sun: SUN, cloud: "#fffdf0", tree: "#5b4a2a", accent: "#ffbf3a", leaves: ["#1b8a68", "#ffbf3a", "#36b07f", "#ff9a5c"] },
  family: { sky: ["#a8336e", "#ffcfa0"], hills: ["#ffcf8c", "#ff9f7e", "#e96f86", "#b04f9a", "#6c3f98"], sun: WARM, cloud: "#ffe3dc", tree: "#5a2a58", accent: "#ffd166", leaves: ["#ffd166", "#4fc1a6", "#ff7f7f", "#fff0dc"] },
  library: { sky: ["#0b1336", "#3a4fa8"], hills: ["#4b5cc0", "#2f6aa8", "#3f4aa0", "#203f78", "#141d4c"], sun: MOON, cloud: "#42539a", tree: "#0c1434", accent: "#ffd977", leaves: ["#2fbf9f", "#5b78e8", "#2a8fb8", "#8b6cf0"] },
  journal: { sky: ["#3d3aa6", "#ff9f94"], hills: ["#ffb88a", "#f07f96", "#b75fae", "#7a4bb0", "#43358c"], sun: WARM, cloud: "#ffd9d2", tree: "#33235e", accent: "#ffd166", leaves: ["#3f9f98", "#2c7f88", "#57b8a0", "#7f5fd0"] },
  yoga: { sky: ["#5b3fb8", "#ffc4dc"], hills: ["#ffd2e0", "#e9b2ea", "#bb95ee", "#8a78e6", "#5b52c8"], sun: ["#fff3f0", "#ffd3cf", "#ffb0b6"], cloud: "#fff0f6", tree: "#5a4490", accent: "#ff8fb8", leaves: ["#ff9fc6", "#ffffff", "#8fd8c4", "#ffc2dc"] },
  athlete: { sky: ["#2a3fb4", "#ffa3b4"], hills: ["#ffc07a", "#7ed0a0", "#35ae88", "#2b7fb0", "#26408f"], sun: WARM, cloud: "#ffe9dc", tree: "#3a3a5e", accent: "#ff5d6c", leaves: ["#1b9a72", "#48c394", "#ffd166", "#147a62"] },
  garden: { sky: ["#2176b8", "#dff7d4"], hills: ["#d5ee9c", "#9bd97c", "#5fc06c", "#2f9f68", "#1f7a5c"], sun: SUN, cloud: "#ffffff", tree: "#6a4a2a", accent: "#ff7f9f", leaves: ["#ff8fb0", "#2fa35f", "#ffd166", "#5fc06c"] },
  student: { sky: ["#2b5fce", "#c8e8ff"], hills: ["#ffd27a", "#ffa65c", "#5fbf98", "#2f8fb8", "#3148a8"], sun: SUN, cloud: "#ffffff", tree: "#5b3a2a", accent: "#ff5d6c", leaves: ["#ff8a4c", "#ffbf3a", "#2fa37f", "#e8604c"] },
  travel: { sky: ["#1766c2", "#bfeaff"], hills: ["#8fdfe6", "#4fc0e0", "#2c9cd6", "#1f79bf", "#1a56a0"], sun: WARM, cloud: "#ffffff", tree: "#1c4a7a", accent: "#ff5d6c", leaves: ["#ffffff"] },
  account: { sky: ["#2f6fd0", "#dff3ff"], hills: ["#ffd86b", "#8fe3a0", "#2fc4a4", "#2a97e0", "#3c4fd0"], sun: SUN, cloud: "#ffffff", tree: "#7a4a2a", accent: "#ff5d6c", leaves: ["#ff6b6b", "#ffb020", "#22b864", "#ff8fc7"] },
};
export const NIGHT = new Set<Look>(["library"]);
/** Pages by the sea: no trees and no windmill. */
export const SEA = new Set<Look>(["health", "travel"]);
/** How far from the left each landmark stands. */
export const MARK_AT = (look: Look) => (look === "library" ? 0.7 : look === "family" ? 0.72 : look === "travel" ? 0.8 : 0.79);

const Boat = ({ x, y, s, a, b, d }: { x: number; y: number; s: number; a: string; b: string; d: number }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}><g className="dl-breath" style={{ animationDuration: "4.5s", animationDelay: `${d}s` }}>
    <path d="M6 -26 L6 -150 L74 -26 Z" fill={a} /><path d="M-4 -26 L-4 -122 L-50 -26 Z" fill={b} /><path d="M-66 -16 L78 -16 L54 16 L-44 16 Z" fill="#fff" /><path d="M-60 -4 L69 -4 L63 4 L-54 4 Z" fill="#dbe8f6" />
  </g></g>
);
const House = ({ x, w, h, wall, roof, lit = "#ffe08a" }: { x: number; w: number; h: number; wall: string; roof: string; lit?: string }) => (
  <g transform={`translate(${x} 0)`}>
    <rect x={w * 0.62} y={-h - w * 0.5} width={w * 0.14} height={w * 0.44} fill={roof} />
    <rect y={-h} width={w} height={h + 14} fill={wall} /><path d={`M${-w * 0.12} ${-h} L${w / 2} ${-h - w * 0.56} L${w * 1.12} ${-h} Z`} fill={roof} />
    <rect x={w * 0.16} y={-h * 0.78} width={w * 0.24} height={w * 0.26} rx="3" fill={lit} /><rect x={w * 0.6} y={-h * 0.78} width={w * 0.24} height={w * 0.26} rx="3" fill={lit} /><rect x={w * 0.38} y={-h * 0.34} width={w * 0.24} height={h * 0.34 + 12} rx="4" fill={roof} />
  </g>
);

/** Far away, behind every hill. */
export function Backdrop({ look, x, y }: { look?: Look; x: number; y: number }) {
  if (look !== "plans") return null;
  return (
    <g transform={`translate(${x} ${y}) scale(.74)`}>
      <path d="M-330 90 L-150 -120 L-60 -20 L20 90 Z" fill="#6f8fdc" /><path d="M-150 -120 L-190 -73 L-162 -84 L-146 -66 L-128 -82 L-108 -73 Z" fill="#f3f8ff" />
      <path d="M-170 90 L50 -210 L280 90 Z" fill="#4f6fc8" /><path d="M50 -210 L280 90 L90 90 Z" fill="#3f5cb4" /><path d="M50 -210 L-4 -136 L22 -152 L44 -122 L70 -150 L104 -140 Z" fill="#fff" />
      <path d="M50 -208 V-268" stroke="#fff" strokeWidth="5" strokeLinecap="round" /><path className="dl-sway" d="M52 -268 L104 -250 L52 -232 Z" fill="#ffbf3a" />
    </g>
  );
}

/** The one thing that says which page this is. Drawn on the second hill. */
export function Landmark({ look, x, y, w }: { look: Look; x: number; y: number; w: number }) {
  const at = `translate(${x} ${y + 6}) scale(${look === "library" ? 0.92 : 1})`;
  if (look === "health") return <><Boat x={x} y={y + 22} s={1.15} a="#ff6f7d" b="#ffd166" d={0} /><Boat x={x - w * 0.13} y={y + 4} s={0.6} a="#fff" b="#7c8cf0" d={-2} /></>;
  if (look === "travel") return (
    <g transform={at} stroke="#e5484d" fill="none">
      <path d="M-420 -36 H380" strokeWidth="11" /><path d="M-190 30 V-190 M-166 30 V-190 M170 30 V-190 M194 30 V-190" strokeWidth="9" /><path d="M-194 -96 H-162 M-194 -150 H-162 M166 -96 H198 M166 -150 H198" strokeWidth="7" />
      <path d="M-420 -44 Q-290 -70 -178 -186 Q0 40 182 -186 Q290 -70 380 -44" strokeWidth="5" />
      {[-130, -90, -50, -10, 30, 70, 110, 150].map((q) => <path key={q} d={`M${q} -40 V${-186 + 113 * (1 - ((q - 2) / 180) ** 2) - 2}`} strokeWidth="2.5" />)}
    </g>
  );
  if (look === "money") return (
    <g transform={at}>
      {[["#fff3d6", "#e5486a", 118], ["#ffe0c2", "#1d8fe1", 146], ["#fff8e8", "#f5a700", 108], ["#ffe9d2", "#0e9f6e", 132]].map(([wall, c, h], i) => (
        <g key={i} transform={`translate(${i * 92 - 184} 0)`}>
          <rect y={-(h as number)} width="86" height={(h as number) + 16} rx="4" fill={wall as string} /><rect x="-3" y={-(h as number) - 8} width="92" height="11" rx="3" fill={c as string} />
          <rect x="14" y={-(h as number) + 16} width="22" height="22" rx="3" fill="#9cc8ea" /><rect x="50" y={-(h as number) + 16} width="22" height="22" rx="3" fill="#9cc8ea" />
          <rect x="10" y="-34" width="40" height="38" rx="3" fill="#7fb4e0" /><rect x="56" y="-36" width="22" height="50" rx="3" fill={c as string} />
          {[0, 1, 2, 3, 4].map((k) => <path key={k} d={`M${k * 18 - 2} -58 h18 v18 a9 9 0 0 1 -18 0 Z`} fill={k % 2 ? "#fff" : (c as string)} />)}
        </g>
      ))}
    </g>
  );
  if (look === "family") return (
    <g transform={at}>
      <g className="dl-breath" fill="#fff" opacity=".75"><circle cx="22" cy="-196" r="11" /><circle cx="36" cy="-222" r="15" /><circle cx="56" cy="-250" r="19" /></g>
      <House x={-190} w={92} h={74} wall="#fff1de" roof="#6c3f98" /><House x={-56} w={124} h={104} wall="#ffe3c8" roof="#c23a5e" /><House x={110} w={84} h={66} wall="#fff6ea" roof="#2c8f88" />
    </g>
  );
  if (look === "library") return (
    <g transform={at}>
      <g className="dl-beam"><path d="M0 -224 L-620 -330 L-620 -150 Z" fill="#ffe9a0" opacity=".2" /><path d="M0 -224 L460 -300 L460 -160 Z" fill="#ffe9a0" opacity=".2" /></g>
      <circle cy="-224" r="52" fill="#ffe08a" opacity=".3" /><path d="M-36 20 L-22 -196 H22 L36 20 Z" fill="#fff" /><path d="M-31 -64 L-27.500 -118 H27.500 L31 -64 Z M-24.500 -160 L-22 -196 H22 L24.500 -160 Z M-36 20 L-33.500 -18 H33.500 L36 20 Z" fill="#e5486a" />
      <rect x="-30" y="-204" width="60" height="10" rx="3" fill="#dbe2f6" /><rect x="-16" y="-240" width="32" height="37" fill="#ffe08a" /><path d="M-24 -240 L0 -272 L24 -240 Z" fill="#e5486a" />
      <rect x="44" y="-40" width="66" height="58" fill="#e8ecfb" /><path d="M36 -40 L77 -74 L118 -40 Z" fill="#7c5cff" /><rect x="66" y="-26" width="20" height="20" rx="2" fill="#ffe08a" />
    </g>
  );
  if (look === "journal") return (
    <g transform={at}>
      <path d="M-130 14 L-20 -140 L90 14 Z" fill="#ffd166" /><path d="M-20 -140 L90 14 L150 -8 L34 -136 Z" fill="#f29b4b" /><path d="M-52 14 L-20 -96 L12 14 Z" fill="#7a3f6a" /><path d="M-20 -96 L-52 14 L-72 14 Z" fill="#fff0c8" />
      <circle cx="222" cy="-12" r="70" fill="#ffc15a" opacity=".28" className="dl-breathe" style={{ transformOrigin: "222px -12px" }} /><g className="dl-sway" style={{ transformOrigin: "222px 10px" }}><path d="M222 -66 C256 -28 252 10 222 10 C192 10 188 -20 206 -36 C208 -24 216 -26 222 -66 Z" fill="#ff7a4c" /><path d="M223 -32 C240 -10 238 9 222 9 C207 9 208 -10 223 -32 Z" fill="#ffd977" /></g><path d="M190 18 L254 4 M190 4 L254 18" stroke="#5a2f4a" strokeWidth="9" strokeLinecap="round" />
    </g>
  );
  if (look === "yoga") return (
    <g transform={at}>
      {[[0, -6, 86, 26, "#6a5fc4"], [6, -52, 66, 23, "#8d80dd"], [-5, -92, 50, 19, "#fff"], [4, -124, 35, 15, "#c7b4f4"], [0, -148, 21, 11, "#ff9fc0"]].map(([a, b, c, d, f], i) => <ellipse key={i} cx={a as number} cy={b as number} rx={c as number} ry={d as number} fill={f as string} />)}
      <g transform="translate(168 8)">{[-64, -32, 0, 32, 64].map((r) => <path key={r} d="M0 0 C-22 -30 -18 -64 0 -84 C18 -64 22 -30 0 0 Z" fill={r === 0 ? "#fff" : Math.abs(r) === 32 ? "#ffd0e2" : "#ff9fc6"} transform={`rotate(${r})`} />).sort((a, b) => Math.abs(+b.key!) - Math.abs(+a.key!))}</g>
    </g>
  );
  if (look === "athlete") return (
    <g transform={at}>
      <path d="M-150 20 V-168 M150 20 V-168" stroke="#fff" strokeWidth="16" /><rect x="-166" y="-196" width="332" height="64" rx="8" fill="#e5486a" />
      {Array.from({ length: 24 }, (_, i) => <rect key={i} x={-144 + (i % 12) * 24} y={i < 12 ? -188 : -164} width="24" height="24" fill={(i + (i < 12 ? 0 : 1)) % 2 ? "#0e1530" : "#fff"} />)}
      {[-230, 230].map((q, i) => <g key={q} transform={`translate(${q} 0)`}><path d="M0 18 V-140" stroke="#fff" strokeWidth="6" strokeLinecap="round" /><path className="dl-sway" d="M2 -140 L56 -122 L2 -102 Z" fill={i ? "#ffd166" : "#4fd1a0"} /></g>)}
    </g>
  );
  if (look === "garden") return (
    <g transform={at}>
      <path d="M-150 14 V-92 L0 -176 L150 -92 V14 Z" fill="#dff4ff" opacity=".9" />{[-110, -62, -6, 50, 102].map((q, i) => <g key={q} transform={`translate(${q} 10)`}><path d={`M0 0 C-34 -20 -26 -58 0 ${-72 - (i % 2) * 22} C26 -58 34 -20 0 0 Z`} fill={i % 2 ? "#2f9f68" : "#5fc06c"} />{i % 2 === 0 && <circle cy="-40" r="8" fill={i ? "#ffbf3a" : "#ff7f7f"} />}</g>)}
      <path d="M-150 14 V-92 L0 -176 L150 -92 V14 M-150 -92 H150 M-75 14 V-134 M0 14 V-176 M75 14 V-134" stroke="#fff" strokeWidth="8" fill="none" strokeLinejoin="round" /><rect x="-160" y="4" width="320" height="16" rx="4" fill="#c98a52" />
    </g>
  );
  if (look === "student") return (
    <g transform={at}>
      <rect x="-190" y="-92" width="380" height="110" fill="#ffe6c8" /><rect x="-198" y="-104" width="396" height="16" rx="3" fill="#c94a4a" /><rect x="-52" y="-150" width="104" height="168" fill="#fff3e0" /><path d="M-66 -150 L0 -204 L66 -150 Z" fill="#c94a4a" /><path d="M0 -202 V-250" stroke="#fff" strokeWidth="5" /><path className="dl-sway" d="M2 -250 L44 -236 L2 -222 Z" fill="#ffd166" />
      <circle cy="-112" r="22" fill="#fff" stroke="#3148a8" strokeWidth="5" /><path d="M0 -112 V-126 M0 -112 H10" stroke="#3148a8" strokeWidth="4" strokeLinecap="round" /><path d="M-20 18 V-46 a20 20 0 0 1 40 0 V18 Z" fill="#3148a8" />
      {[-168, -118, 84, 134].map((q) => <rect key={q} x={q} y="-68" width="32" height="40" rx="4" fill="#8fc2ea" />)}
    </g>
  );
  return null;
}

/** The look of each month, January first. */
export const SEASON: Look[] = ["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "autumn", "autumn", "autumn", "winter"];
