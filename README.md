# PitchLock

> **v0** — Pure frontend UI/UX prototype of a high-contrast chromatic tuner. No real Web Audio / microphone integration yet (pitch states and string plucks are simulated).

## Live Preview

- **Pure instrument view** (zero chrome, tap anywhere to wake): https://accordatore-cromatico.pages.dev/
- **Interactive demo (`?demo=1`)** (state controls, layout switcher, cents slider, string simulator): https://accordatore-cromatico.pages.dev/?demo=1

## Highlights

- **Zero-clutter HUD**: Single-screen mobile-first layout (`100dvh`, strictly zero scroll from `360px` to desktop). No menus, navbars, settings chrome, skeuomorphism, or glassmorphism.
- **Readable at 1 meter**: High-contrast obsidian dark theme (`#07080A`), oversized dominant note letter with absolute-positioned sharp/flat/octave satellites (zero horizontal shift), and `font-variant-numeric: tabular-nums` with pinned decimal alignment (`0.00px` jitter).
- **60fps physical motion**: Damped second-order spring cursor on a non-linear cent scale, underdamped elastic lock jaws inside `±2¢`, velocity-proportional motion wake, one-shot wake/lock shockwaves, and optional guarded haptic feedback.
- **All 5 tuner states**:
  - `idle` — dormant reticle; tap anywhere (or press `Space`/`Enter`) to wake
  - `listening` — calm active standby waiting for signal
  - `tuning` — flat/sharp deviation (`-50` to `+50¢`) with amber→coral gradient and directional cues
  - `in-tune` — broad-surface emerald lock chamber within `±2¢`
  - `hold` — soft smooth attenuation preserving the last stable note and lock memory
- **Two layout variants (`?demo=1`)**:
  - **Linear** — horizontal Vernier scale with optical lock rails and corner brackets
  - **Radial** — concentric `-120°/+120°` collimator ring with 4 quadrant lock clamps
- **Realistic string simulation & Easter egg (`?demo=1`)**: **Simula corda** cycles through standard 6-string guitar tuning (`E2 A2 D3 G3 B3 E4`) with pluck attack dip, vibrato, human correction pause, magnetic lock, and hold decay. Locking all 6 strings in order (`E → A → D → G → B → E`) unlocks a Steam-style `"ready to rock!"` achievement toast.

## Tech Stack

Pure static, zero-dependency HTML, CSS, and vanilla JavaScript (`index.html`, `styles.css`, `app.js`, `favicon.svg`). Ready to deploy directly on Cloudflare Pages, Vercel, or GitHub Pages with no build step.

## Local Preview

```bash
python3 -m http.server 8080
```

Open `http://localhost:8080/` for the pure view or `http://localhost:8080/?demo=1` for the demo controls (keyboard shortcuts in demo mode: `1–5` states, `L` layout, `S` simulate string).
