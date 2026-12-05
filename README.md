# ⚡ Prism Pulse — Daily Optical Puzzle for Reddit

**Prism Pulse** is a bite-sized, daily optical logic game built natively for **Reddit Interactive Posts** with **Devvit Web** (`@devvit/web`, React 19, TypeScript, Tailwind CSS 4, Hono, and Redis).

Every day at `00:00 UTC`, a fresh, mathematically verified `7×7` optical circuit drops for the entire subreddit. Place and rotate **Mirrors (`/`)** and **Half-Silvered Splitters (`⧄`)** to bounce, split, warp through **Brass Void Portals**, and **additively blend laser colors** (`Coral ▲ + Cyan ● = Violet ★`, `Cyan ● + Gold ◆ = Emerald ⬢`, `Coral ▲ + Gold ◆ = Amber ❖`) to ignite every crystal target in **Par pieces or fewer**.

---

## Why Prism Pulse Is Built for Reddit

1. **Zero-Friction In-Feed Splash (`splash.html`)**: Animated live Canvas prism preview right inside the Reddit feed showing Today's Daily `#N`, difficulty tier, Par, live subreddit solver count, and your streak.
2. **Fresh Daily Progression (Mon → Sun)**:
   - **Mon (`CHILL`)** & **Tue (`BRIGHT`)**: Clean single-beam mirror & splitter warm-ups (`Par 3–4`).
   - **Wed (`SPECTRUM`)** & **Thu (`REFRACT`)**: Dual-beam additive color blending (`Par 4–5`).
   - **Fri (`PORTAL`)** & **Sat (`PRISMATIC`)**: Linked Void Portals + spectral crossings (`Par 5–6`).
   - **Sun (`MASTER`)**: High-precision Observatory Master circuits (`Par 5–7`).
   - Includes a **7-Day Archive** and **Endless Practice Lab** so players can always jump into another circuit.
   - Automated daily post scheduler (`0 0 * * *` cron in `devvit.json`) + moderator menu action (`Post Today's Prism Pulse`).
3. **Reddit-Native Social Loops**:
   - **One-Click Spoiler-Free Comment Sharing** (`reddit.submitComment` `runAs: 'USER'`): Posts a crisp visual beam silhouette, star rating, pieces vs Par, time, streak, and subreddit rank directly to the thread without spoiling mirror orientations.
   - **Live Subreddit Heatmap & Piece Distribution** (Devvit Redis): Compare where the rest of `r/subreddit` placed pieces (`%` tile heat overlay) and how your piece count stacks up.
   - **Daily Leaderboard with Real Reddit Usernames & Snoovatars** + automatic **Par Master User Flair** (`⚡ Par Master · 🔥Nd`).
   - **Community Puzzle Forge (UGC)**: Design your own `7×7` optical puzzle, prove it is solvable by solving it yourself inside the editor, and publish it directly as a brand-new playable Interactive Reddit Post (`reddit.submitCustomPost`).
4. **Anti-Cheat & Polish**:
   - The deterministic raytracer (`src/shared/engine.ts`) runs identically on both client and Devvit server (`POST /api/submit`) so every leaderboard score, streak, and heatmap entry is server-verified.
   - 60fps High-DPI Canvas with procedural WebAudio pentatonic chimes, trauma-based screen shake, 90ms final-ignition hit-stop, squash-and-stretch piece pops, full keyboard navigation (`Arrows`/`WASD` + `Space`/`1`/`2`/`3`/`Z`/`R`/`H`), colorblind-safe geometric symbols + color-blend recipe pips, and dedicated **Sound** & **Reduce Motion** toggles.

---

## Architecture

- `src/shared/types.ts` — Shared strict TypeScript types, colorbit spectrum table, and API contracts.
- `src/shared/engine.ts` — Loop-safe deterministic optical raytracer, star/score calculator, spoiler-free Reddit comment card formatter, and UGC puzzle validator.
- `src/shared/generator.ts` — Deterministic UTC date-seeded constructive daily puzzle generator with strict non-redundancy pruning (365 consecutive days verified by unit tests).
- `src/server/` — Hono serverless API on `@devvit/web/server` (Redis leaderboards, streaks, heatmaps, server-side solution verification, `submitComment`, `setUserFlair`, `submitCustomPost`, daily cron scheduler, and moderator menu).
- `src/client/splash.tsx` — Lightweight inline feed splash screen with live prism Canvas.
- `src/client/game.tsx` — Full expanded game shell (`Play`, `Archive`, `Rank`, `Forge`), 60fps `PrismCanvas`, procedural WebAudio synth, and shareable `VictoryModal`.

---

## Development & Verification

```bash
npm install
npm run test:types   # Strict TypeScript build across shared, server, and client
npm run lint         # ESLint + React Hooks + floating-promise checks
npm run test:unit    # Optical physics + 365 consecutive daily puzzles verification
npm run build        # Production Vite build (dist/client + dist/server)
npm run dev          # Live playtest in a Reddit test subreddit via Devvit CLI
```
