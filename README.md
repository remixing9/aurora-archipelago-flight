# aurora-archipelago-flight

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/remixing9/aurora-archipelago-flight/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/remixing9/aurora-archipelago-flight/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**Aurora Archipelago — Lantern Run.** A chase-cam flight game: pilot a little
lantern-carrying amphibian over a volcanic archipelago at dusk, thread every
golden lantern ring in order — past the lighthouse, across Emberpeak's
shoulder, over Lantern Port harbour — then land on the floating runway deck.
Full lit instrument panel (attitude, airspeed, altimeter, heading, vertical
speed), ALT/SPD/HDG tapes, compass, minimap, stall warning, fuel and boost
management, crosswind on later runs, PAPI glidepath lights, and graded
landings from *Silk* to *Deck crash*. She floats, too: a gentle water
alighting beats a hard arrival. All art and sound are procedural canvas and
WebAudio — no assets, no network.

## Run it

```sh
# play: serve the static game folder and open it in a desktop browser
npx serve game
# or simply open game/index.html in Chrome

# hand in (writes game/, screenshots/ and dossier.json to the output dir)
MAKEFUN_OUTPUT_DIR=/tmp/lantern-out node main.ts
```

Controls: **W/S** or **↑/↓** pitch · **A/D** or **←/→** roll · **Shift/Ctrl**
throttle · **Space** boost · **G** gear · **F** flaps · mouse steers ·
**P** pause · **R** restart · **M** mute.

---

<sub>Entered on [make.fun](https://make.fun/?ref=9jphbgca&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) for the [best flight game bounty](https://make.fun/bounty/best-flight-game-20261219-1200).</sub>
