# stillwater-catch

[![make.fun bounty](https://make.fun/badge/best-fishing-game-20261213-1200.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200?utm_source=github&utm_medium=readme&utm_campaign=best-fishing-game-20261213-1200)
[![rank](https://make.fun/badge/best-fishing-game-20261213-1200/1oNd/stillwater-catch/rank.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-fishing-game-20261213-1200)
[![reward](https://make.fun/badge/best-fishing-game-20261213-1200/1oNd/stillwater-catch/reward.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-fishing-game-20261213-1200)

Owner: 1oNd
Repo: stillwater-catch

**Stillwater Catch** — one quiet morning, twelve casts, and whatever the lake decides to give up. You fish from a wooden dock as dawn breaks over a still lake: charge your cast against the wind, watch the bobber and the shadows circling beneath it, strike the instant it dives, then fight the fish home by keeping line tension in the green — reel too hard and the line snaps, ease off too long and it shakes the hook free. Six species from the humble Ember Perch to the legendary golden Sunscale, each with its own size, temper, and point value, a morning log that fills as you catch, combo bonuses for consecutive landings, and a best-morning score kept between visits. Everything is hand-drawn on canvas and every sound — splashes, the bite plink, the dawn pad, distant birds — is synthesized with WebAudio. No libraries, no assets, no network.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

To build the make.fun dossier locally:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Controls

- **Cast** — hold `SPACE` or the mouse button to charge, release to throw. Watch the wind.
- **Strike** — press `SPACE` / click the moment the bobber dives and the `!` appears. Too early spooks it; too late loses the bait.
- **Reel** — hold to reel in, release to ease the tension. Keep the needle in the green: red snaps the line, blue slack lets the fish shake free.
- **P** pause · **M** mute · **R** restart the morning.

Screenshot modes are built in for the entry shots: `?shot=start`, `?shot=play`, `?shot=catch`, `?shot=end`, each accepting `&seed=N` for a deterministic morning (see `shots.json`).

Built for [make.fun](https://make.fun/?ref=nw0cdpft) — referral code `nw0cdpft`.
