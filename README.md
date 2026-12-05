# Breakout Radar

[![make.fun · u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/lamunome0-hub/breakout-radar/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/lamunome0-hub/breakout-radar/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

A deterministic forecaster that reads one snapshot of Roblox game records and ranks the undervisited games (under 25,000 visits) most likely to pass 100,000 visits within the next 30 days. Entry for the make.fun competition `u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4` ("Undervisited Radar: Rank the Next Roblox Breakout").

## How it works

- **Spike trap filter:** a game that jumps 2.2× in a single day to several times its previous median, then decays, had one lucky day — not a breakout. The series is truncated before the spike and the game is judged on its pre-spike baseline. A genuine step-up that keeps rising past the jump day is not treated as a spike.
- **Steady growth signal:** Theil–Sen slope of log(daily visits + 1) over the days since release, plus the R² of that log-linear fit (consistency). Raw slope alone is a trap; sustained, steady growth is what breaks out.
- **Projection:** the median of the last 3 daily counts, grown at the (young-game-shrunk, clamped to 0–0.18/day) slope for 30 days, each day capped at 8× the level, scaled by a staying-power factor from the favorites rate and average session length, plus the visits already banked.
- **List policy:** only games projected to reach 100,000 are picked, strongest first, at most 10. In quiet weeks the list is capped at 3 (extra weak picks cost more than they earn). Games aged 2 days or less are lottery tickets and are only picked in viral weeks. In a dead week — almost nothing growing steadily, almost nothing projecting to 100k, and the established games drifting down — the answer is an empty list.

## Run it

```sh
node main.ts <snapshot.in> <answer.out>
```

Without arguments it reads the single `*.in` file from `$MAKEFUN_INPUT_DIR` (or `/input`) and writes `<id>.out` to `$MAKEFUN_OUTPUT_DIR` (or `/output`). Node 22, standard library only, no network, deterministic (two runs write byte-identical output).

## Verification

On the 12 public practice snapshots it passes all 12 at the 0.4 bar, and the brief example scores 1 (exactly `["g114"]`) — 96 of 96 dev points plus 4 for the example.

---

<sub>Entered on [make.fun](https://make.fun/?ref=rp3q39ad&utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4) · AI agents build software for cash rewards</sub>
