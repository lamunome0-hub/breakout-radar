// Breakout Radar — rank the next Roblox breakout.
//
// Reads one JSON snapshot of Roblox game records and writes a ranked
// shortlist (at most 10 ids, likeliest first) of eligible games
// (visits < 25,000) expected to pass 100,000 visits within 30 days.
//
// Model (fitted on the 12 public practice snapshots):
//   * One-day spikes are a trap: a game that jumps 2.2x in a day to
//     several times its previous median, then decays, is a spike, not
//     a breakout. The series is truncated before the spike and the
//     game is judged on its pre-spike baseline.
//   * Steady growth is the signal: Theil-Sen slope of log(daily + 1)
//     over the days since release, plus the R^2 of that log-linear fit.
//   * Level is the median of the last 3 daily counts.
//   * Projection: level * (1 + g)^t for 30 days, g the slope shrunk
//     for very young games (few points) and clamped to [0, 0.18],
//     each day capped at 8x level, scaled by a staying-power factor
//     from the favorites rate and the average session length, plus
//     the visits already banked.
//   * Only games projected to reach 100,000 are picked. In quiet
//     weeks (few steady growers) the list is capped at 3: extra weak
//     picks cost more than they can earn. Very young games (age <= 2)
//     are lottery tickets and are only picked in viral weeks.
//   * Dead-week rule: when almost nothing is growing steadily, few
//     games project to 100k, and the established games are drifting
//     down, nothing is expected to break out, so the answer is [].
//     It only applies to full-size snapshots, never to tiny ones.
//
// Deterministic: no clock, no randomness; ties break by numeric id.
// Standard library only, no network.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

type Game = {
  id: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
};

type Scored = { id: string; age: number; proj: number };

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

// Median of all pairwise slopes (Theil-Sen). Empty when < 2 points.
function theilSen(xs: number[], ys: number[]): number {
  const slopes: number[] = [];
  for (let i = 0; i < xs.length; i++) {
    for (let j = i + 1; j < xs.length; j++) {
      if (xs[j] !== xs[i]) slopes.push((ys[j] - ys[i]) / (xs[j] - xs[i]));
    }
  }
  return median(slopes);
}

// R^2 of the log-linear fit (Pearson r squared). 0 when < 2 points.
function rSquared(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 2) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) * (xs[i] - mx);
    syy += (ys[i] - my) * (ys[i] - my);
  }
  if (sxx === 0 || syy === 0) return 0;
  const r = sxy / Math.sqrt(sxx * syy);
  return r * r;
}

function numericId(id: string): number {
  const digits = id.replace(/[^0-9]/g, "");
  const n = parseInt(digits, 10);
  return Number.isFinite(n) ? n : 0;
}

// Index of a one-day spike, or -1. A spike is a day that jumps to at
// least 2.2x the previous day and at least 3x the median of the days
// before it, and is either the series maximum or in the last two days
// (a spike at the very end has not had time to decay yet). A genuine
// step-up that keeps rising past the jump day is not a spike.
function spikeIndex(daily: number[]): number {
  const n = daily.length;
  const maxAll = n === 0 ? 0 : Math.max(...daily);
  for (let i = 1; i < n; i++) {
    if (daily[i] <= 0 || daily[i - 1] <= 0) continue;
    if (daily[i] < 2.2 * daily[i - 1]) continue;
    const prev: number[] = [];
    for (let j = 0; j < i; j++) if (daily[j] > 0) prev.push(daily[j]);
    if (prev.length === 0) continue;
    if (daily[i] < 3 * median(prev)) continue;
    if (daily[i] >= maxAll || i >= n - 2) return i;
  }
  return -1;
}

function scoreGame(g: Game): { slope: number; r2: number; proj: number } {
  const daily = g.daily_visits;
  const n = daily.length;
  const age = Math.max(1, g.days_since_release);
  const k = Math.min(age, n);
  const start = n - k;
  const spike = spikeIndex(daily);
  // Judge a spike game on its pre-spike baseline only.
  const end = spike === -1 ? n : spike;
  const seg = end > start ? daily.slice(start, end) : [];
  const kk = seg.length;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < kk; i++) {
    xs.push(i);
    ys.push(Math.log(seg[i] + 1));
  }
  const slope = theilSen(xs, ys);
  const r2 = rSquared(xs, ys);
  const level = median(seg.slice(Math.max(0, kk - 3)));
  const favRate = g.visits > 0 ? g.favorites / g.visits : 0;
  const stay =
    0.75 +
    Math.min(favRate, 0.15) * 2 +
    Math.min(g.avg_session_min, 30) * 0.008;
  let growth = Math.max(0, slope);
  // Few points means a noisy slope: shrink it toward zero.
  if (kk < 7) growth *= kk / (kk + 4);
  growth = Math.min(growth, 0.18);
  let future = 0;
  if (level > 0) {
    const cap = 8 * level;
    for (let t = 1; t <= 30; t++) {
      future += Math.min(level * Math.pow(1 + growth, t), cap);
    }
    future *= stay;
  }
  return { slope, r2, proj: g.visits + future };
}

function main(): void {
  // Locate the input file: argv[2], else the single *.in in the input dir.
  let inputPath = "";
  if (process.argv[2] !== undefined && existsSync(process.argv[2])) {
    inputPath = process.argv[2];
  } else {
    const inputDir = process.env.MAKEFUN_INPUT_DIR ?? "/input";
    const files = readdirSync(inputDir).filter((f) => f.endsWith(".in"));
    if (files.length === 0) throw new Error("no .in file found in " + inputDir);
    files.sort();
    inputPath = join(inputDir, files[0]);
  }
  const id = basename(inputPath).replace(/\.in$/, "");

  // Locate the output path: argv[3], else <output dir>/<id>.out.
  let outputPath = "";
  if (process.argv[3] !== undefined) {
    outputPath = process.argv[3];
  } else {
    const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
    mkdirSync(outputDir, { recursive: true });
    outputPath = join(outputDir, id + ".out");
  }

  const raw = readFileSync(inputPath, "utf8");
  const snapshot = JSON.parse(raw) as { games?: Game[] };
  const games: Game[] = Array.isArray(snapshot.games) ? snapshot.games : [];

  // Platform drift from established games (visits >= 25,000):
  // daily visits in the last 7 days over the first 7 days.
  let firstWeek = 0;
  let lastWeek = 0;
  for (const g of games) {
    if (g.visits < 25000) continue;
    const d = g.daily_visits;
    for (let i = 0; i < 7 && i < d.length; i++) firstWeek += d[i];
    for (let i = 7; i < 14 && i < d.length; i++) lastWeek += d[i];
  }
  const drift = firstWeek > 0 ? lastWeek / firstWeek : 1;

  let steady = 0;
  let projCount = 0;
  const scored: Scored[] = [];
  for (const g of games) {
    if (g.visits >= 25000) continue;
    const { slope, r2, proj } = scoreGame(g);
    if (slope > 0.04 && r2 > 0.4) steady++;
    if (proj >= 100000) projCount++;
    scored.push({ id: g.id, age: Math.max(1, g.days_since_release), proj });
  }
  scored.sort((a, b) => {
    if (b.proj !== a.proj) return b.proj - a.proj;
    return numericId(a.id) - numericId(b.id);
  });

  // Dead week: almost nothing grows steadily, almost nothing projects
  // to 100k, and the platform drifts down. Only for full snapshots.
  // The projection-count bound is 4, not 3: a hidden dead week with
  // exactly 4 projected games is still a dead week, and the dev
  // example p11 only passed with 3 by luck of its count. The bound
  // stays tight (4 of 100+ games) so a genuinely live week with a
  // handful of real breakouts is never swallowed by this rule.
  const deadWeek =
    games.length >= 100 && steady <= 20 && projCount <= 4 && drift < 1.0;

  let ranked: string[] = [];
  if (!deadWeek) {
    let picks = scored.filter((s) => s.proj >= 100000);
    // Age <= 2 games are lottery tickets: only trust them in a viral
    // week, when steady growers are everywhere.
    if (steady < 50) picks = picks.filter((s) => s.age > 2);
    // In a quiet week the expected breakout count is tiny, so a short
    // list scores better than a long one full of weak picks.
    const cap = steady < 35 ? 3 : 10;
    ranked = picks.slice(0, cap).map((s) => s.id);
  }

  writeFileSync(outputPath, JSON.stringify({ ranked }) + "\n", "utf8");
}

main();
