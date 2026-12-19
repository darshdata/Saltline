# SALTLINE — Passo Sera

A 3D browser driving game built with **Three.js**, **TypeScript**, and **Vite**, featuring a hand-authored **24 km** mountain-to-coast route from **Lago di Sera** down to **Punta Stella** across 6 distinct stages, 3 selectable sports cars, **Time Trial** (ghost car + splits), **Race** (5 AI opponents), and **Free Drive**.

## Controls

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Accelerate / Brake / Reverse | `W` / `S` or `↑` / `↓` | `RT` / `LT` |
| Steer | `A` / `D` or `←` / `→` | Left Stick |
| Handbrake / Drift | `Space` | `A` / Cross |
| Manual / Auto Transmission | `T` | — |
| Shift Down / Up | `Q` / `E` | `LB` / `RB` |
| Look Behind | `V` | `Y` / Triangle |
| Cycle Camera (Chase/Bumper/Hood/Cockpit/Orbit) | `C` | — |
| Garage Showroom | `G` | — |
| Headlights | `H` | — |
| Mute Audio | `M` | — |
| Photo Mode | `P` | — |
| Pause Menu | `Esc` | — |
| Reset to Checkpoint | `R` | — |
| Route / Perf Debug Overlay | `F3` | — |
| Prop Grounding Check | `F4` | — |
| Scene Layer Toggles | `F5` | — |
| Live Vehicle Tuning | `F6` | — |
| Telemetry Graphs & CSV | `F7` | — |
| Audio Debug & Spectrum | `F8` | — |

On touch/mobile devices, on-screen steering and pedal buttons appear automatically.

## 6 Stages (24 km)

1. **Lago di Sera** (`0 – 3.5 km`) — Alpine lake start, mist, reeds, chalets & jetties
2. **Bosco Alpino** (`3.5 – 8.2 km`) — Climbing pine forest with 7 tight hairpins & sun shafts
3. **Passo Sera** (`8.2 – 11.8 km`) — High limestone pass, snow patches & stone mountain tunnel
4. **Val del Sole** (`11.8 – 18.4 km`) — Descending sweepers through terraced vineyards & villages
5. **Costiera** (`18.4 – 22.0 km`) — Cliffside coastal road, white guardrails, agaves & islands
6. **Punta Stella** (`22.0 – 24.0 km`) — Pastel seaside town, palm harbor, crowd barriers & finish arch

## Adding External `.glb` Cars

1. Drop `.glb` models into `public/assets/cars/` (`roadster.glb`, `gt_coupe.glb`, `supercar.glb`).
2. Map them under `"models"` inside `public/assets/cars/manifest.json` (optional `"meshMaps"` overrides handle custom node names).
3. Record author, license, and source URL in [CREDITS.md](./CREDITS.md).

If a `.glb` is not present, SALTLINE cleanly falls back to its built-in procedural sports coupes with zero 404 console errors.

## Build & Deploy

```bash
npm install
npm run dev      # local development server
npm run build    # type-check (tsc --noEmit) + production build to dist/
npm run preview  # preview the production bundle locally
```

Deploy the generated `dist/` folder directly to any static host (Vercel, Netlify, Cloudflare Pages, or GitHub Pages).

## Major Changes

- **Handling & Stability:** Piecewise speed-sensitive steering lock (`32°` at `0–25 km/h` → `18°` at `50` → `9°` at `100` → `5°` at `150` → `3.5°` at `200+ km/h`), oversteer-only ESC, low-speed kinematic blend for crisp one-move U-turns, critically damped suspension, `F6` live tuning panel (`Comfort`/`Sport`/`Grip` presets), `F7` telemetry graphs + CSV export, and gated rear drift smoke (`> 35 km/h` & `> 14°` rear slip or handbrake, sustained `> 0.25 s`).
- **Drivetrain:** Per-car 7/8-speed gearboxes with real torque curves, wheel-RPM linkage, clutch slip, rev limiter stutter, shift pops, and animated SVG RPM arc + shift LEDs.
- **Lean Performance Preset:** Removed Low/Med/High/Ultra menus in favor of a single fixed `src/core/quality.ts` config (pixel ratio cap `1.0` with dynamic scaling `1.0 → 0.75`, single `1024px` `60 m` CSM shadow cascade, no `GTAOPass`, no per-frame `CubeCamera`, anisotropy `4`, `AIR_CLARITY = 1.0`).
- **Crystal-Clear Atmosphere:** AQI 1 clear-air sky & fog (`FogExp2` density `0.00016–0.00028` sampled from horizon sky), reduced Mie glare, and sky gradient dithering.
- **Ocean & Coastal Ambience:** 5-wave Gerstner vertex shader + dual procedural scrolling normal maps + far horizon ring skirt + shoreline swash foam & offshore breaking wave crests + stage-aware wave scale (calm Stage 1 lake vs. rolling Mediterranean sea). Stereo-panned `src/audio/Ambience.ts` with 7.8 s swell cycle, tunnel muffling, and rare seagulls.
- **Audio Restore & Robustness:** Restored original warm sawtooth + triangle-sub + soft-clip engine tone with pure-sine turbo whistle removed, parameter-only per-car profiles (`src/vehicle/audioProfiles.ts`), `NaN` guards, `localStorage` volume sanitization, `F8` debug/spectrum panel, and `T` test beep.
- **Real Traffic AI & Collisions:** Pure TypeScript `src/world/TrafficAI.ts` with IDM car-following (player + traffic aware), overtaking when clear for `150 m`, mixed sedan/coupe/SUV/van/truck fleet (8 cars), two-mass momentum-exchange collisions with `0.2` restitution, yaw kicks, and `20 s` crashed/stopped cars with blinking hazards.
- **LA-Style Beach Town:** `src/world/BeachTown.ts` with grounded white LA lifeguard towers, pastel shacks & food shops (`OCEAN GRILL`, `TACOS`, `FRESH JUICE`, `SURF RENTAL`), string lights, umbrellas/towels, Punta Stella wooden pier, food trucks, boardwalk walkers, and wave-bobbing swimmers & surfers.

## Automated Tests

```bash
npm run test:physics     # 6 stability & suspension scenarios
npm run test:drivetrain  # 7/8-speed acceleration & redline shift checks
npm run test:traffic     # IDM following, stopped player, 100 km/h ram, 10-min sim
npm run test:handling    # U-turn circle, hairpin, 120/200 km/h arcs, drift smoke gate
```
