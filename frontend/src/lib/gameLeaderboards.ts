import api from "@/services/api";

export interface GameLeaderboardEntry {
  id: string;
  name: string;
  role: string;
  score: number;
  formattedScore?: string;
  avatarBg: string;
  avatarText: string;
  isCurrentUser?: boolean;
}

export type GameKeyType = "runner" | "neongalaxy" | "cybermatrix" | "bugsmart" | "battleroyale" | "imposter";

export interface GameInfo {
  key: GameKeyType;
  title: string;
  subtitle: string;
  icon: string;
  accentColor: string;
  scoreUnit: string;
}

export const GAME_INFO_MAP: Record<GameKeyType, GameInfo> = {
  runner: {
    key: "runner",
    title: "Pixel Runner",
    subtitle: "Office Obstacle Sprint",
    icon: "🏃💨",
    accentColor: "#c084fc",
    scoreUnit: "pts",
  },
  neongalaxy: {
    key: "neongalaxy",
    title: "Neon Galaxy",
    subtitle: "Star Fighter Space Arcade",
    icon: "🚀",
    accentColor: "#38bdf8",
    scoreUnit: "pts",
  },
  cybermatrix: {
    key: "cybermatrix",
    title: "Cyber Matrix",
    subtitle: "Terminal Code Breaker",
    icon: "⚡",
    accentColor: "#00ffcc",
    scoreUnit: "pts",
  },
  bugsmart: {
    key: "bugsmart",
    title: "BugSmart Bounty",
    subtitle: "Cartoon Bug Hunt & QA",
    icon: "🐞",
    accentColor: "#43ddff",
    scoreUnit: "₹ bounty",
  },
  battleroyale: {
    key: "battleroyale",
    title: "Bug Battle Royale",
    subtitle: "Team QA vs Team DEV Boss",
    icon: "👾",
    accentColor: "#fb7185",
    scoreUnit: "pts",
  },
  imposter: {
    key: "imposter",
    title: "Imposter Aircraft",
    subtitle: "Radar Squad Intercept",
    icon: "✈️",
    accentColor: "#fb923c",
    scoreUnit: "intercepts",
  },
};

export interface CurrentUserInfo {
  id?: string | number;
  name?: string;
  role?: string;
  initials?: string;
}

const AVATAR_COLORS = [
  "bg-indigo-600", "bg-sky-600", "bg-pink-600", "bg-blue-600",
  "bg-teal-600", "bg-amber-600", "bg-purple-600", "bg-emerald-600",
];

interface ApiRow {
  id: string;
  name: string;
  role?: string | null;
  score: number;
}

function toEntries(rows: ApiRow[], gameKey: GameKeyType, currentUser: CurrentUserInfo): GameLeaderboardEntry[] {
  const me = currentUser.id ? String(currentUser.id) : "";
  const unit = GAME_INFO_MAP[gameKey].scoreUnit;
  const entries = rows.map((r) => {
    const isMe = String(r.id) === me;
    const initials = r.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
    return {
      id: String(r.id),
      name: r.name,
      role: r.role || "Team Member",
      score: r.score,
      formattedScore:
        gameKey === "bugsmart" ? `₹${r.score.toLocaleString()}`
        : gameKey === "imposter" ? `${r.score} ${r.score === 1 ? "jet" : "jets"}`
        : `${r.score.toLocaleString()} ${unit}`,
      avatarBg: isMe ? "bg-[var(--portal-primary-color)]" : AVATAR_COLORS[Number(r.id) % AVATAR_COLORS.length],
      avatarText: initials || "IS",
      isCurrentUser: isMe,
    };
  });
  // Show the logged-in user even before their first score so "Your Rank" always has a row.
  if (me && !entries.some((e) => e.isCurrentUser)) {
    entries.push({
      id: me,
      name: currentUser.name || "You",
      role: currentUser.role || "Team Member",
      score: 0,
      formattedScore: `0 ${unit}`,
      avatarBg: "bg-[var(--portal-primary-color)]",
      avatarText: currentUser.initials || "IS",
      isCurrentUser: true,
    });
  }
  return entries;
}

/** Real scores from the server: one row per employee, best score per game. */
export async function fetchGameLeaderboard(
  gameKey: GameKeyType,
  currentUser: CurrentUserInfo
): Promise<GameLeaderboardEntry[]> {
  const res = await api.get(`/game-scores/${gameKey}`);
  return toEntries(res.data.data, gameKey, currentUser);
}

/** Save a finished run (server keeps the best, or the running total for cumulative games). */
export async function submitGameScore(
  gameKey: GameKeyType,
  score: number,
  currentUser: CurrentUserInfo
): Promise<GameLeaderboardEntry[]> {
  const res = await api.post("/game-scores", { game: gameKey, score: Math.floor(score) });
  return toEntries(res.data.data, gameKey, currentUser);
}
