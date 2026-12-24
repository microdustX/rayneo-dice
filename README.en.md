# Orbit Dice · 随动掷骰子

<p align="center">
  <a href="README.md">简体中文</a> · <strong>English</strong> · <a href="README.ja.md">日本語</a>
</p>

A head-motion polyhedral dice RApp built for **RayNeo iO AR glasses** with `@rayneo/rapp-pack` and TypeScript. Synchronizes 3D dice between phone and AR glasses with real-time IMU head-gesture rolling, 2D tray collisions, and a full set of tabletop RPG polyhedral dice.

## Screenshots

<table>
  <tr>
    <td align="center" width="32%" rowspan="2">
      <img src="docs/screenshots/phone-ui.png" alt="Phone UI in Champagne Silk Gold" width="240" /><br />
      <sub>Phone UI — Champagne Gold theme & 3D dice picker</sub>
    </td>
    <td align="center" width="68%">
      <img src="docs/screenshots/glasses-d6-multi.png" alt="Glasses AR POV with 4 rolling D6 dice" width="100%" /><br />
      <sub>Glasses AR POV — Multi-dice rolling & collision</sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/screenshots/glasses-d20.png" alt="Glasses AR POV with D20" width="48%" />
      <img src="docs/screenshots/glasses-d100.png" alt="Glasses AR POV with D100" width="48%" /><br />
      <sub>Glasses AR POV — D20 (18) & D100 percentile dice (70 · 8 → 78)</sub>
    </td>
  </tr>
</table>

<details>
<summary>More vector numeral & projection renders</summary>
<p align="center">
  <img src="docs/numerals.png" alt="Polyhedral numerals & vector outlines" width="48%" />
  <img src="docs/d20-rolling.png" alt="D20 rolling projection" width="48%" />
</p>
</details>

## Highlights

- **Full Polyhedral Set with Per-Die Memory**: Includes **Classic Pipped D6** (1–4 dice by default, expandable up to 6 in Settings) plus wireframe numbered **D4, D6, D8, D10, D12, D20**, and **D100** percentile dice (tens + ones). Switching dice automatically preserves each die's last resting pose and recent 8-roll history.
- **Instant Head-Motion Rolling**: Powered by the glasses gyroscope (IMU) and pre-armed on launch or die switch so you can roll immediately without waiting still first. Includes guided head-direction calibration, independent horizontal/vertical axis inversion, and 3 sensitivity presets.
- **Unified Glasses Carousel Menu**: Tap the temple while stopped in any dice mode to open a centered horizontal carousel focused on your current die, with backpressure-throttled smooth transitions.
- **Lightweight 3D Vector Rendering & Lock-Screen Optimization**: Projects visible faces with 3-tier depth shading once on the phone Host into compact flat arrays shared by both screens. Automatically skips hidden phone renders when locked and uses 50Hz IMU ticks to keep glasses animation smooth even when background timers are throttled.
- **Refined Champagne Gold Phone UI**: Matte obsidian & Champagne Silk Gold (`#E6C98F`) companion interface with bespoke 3D-rendered dice picker icons, clean 1–4 / 1–6 count pills, and a dedicated top-right Settings modal.
- **Fair Cryptographic Draws**: Uses the RayNeo SDK `crypto.randomInt` once per die at launch; continuing to shake extends the tumble animation without altering the drawn face.

## Supported Dice

| Die | Geometry | Readout | Count | Range |
| :--- | :--- | :--- | :---: | :---: |
| **Classic D6** | Cube | Standard front-facing pips | 1–4 (up to 6 in Settings) | 1–6 (summed) |
| **D4** | Tetrahedron | Center numeral on front triangle | 1 | 1–4 |
| **D6** | Cube (wireframe) | Center numeral on front square | 1 | 1–6 |
| **D8** | Octahedron | Center numeral on front triangle | 1 | 1–8 |
| **D10** | Pentagonal trapezohedron | Center numeral on kite face | 1 | 1–10 |
| **D12** | Dodecahedron | Center numeral on pentagon face | 1 | 1–12 |
| **D20** | Icosahedron | Center numeral on triangle face | 1 | 1–20 |
| **D100** | Twin D10 (tens + ones) | `00`–`90` + `0`–`9` (`00` + `0` = `100`) | 2 | 1–100 |

## Controls

### Glasses Temple
- **Swipe forward / backward**: Roll immediately from the main view.
- **Tap (Carousel Menu)**: Open the horizontal carousel centered on your active die:
  - Centered at **Classic D6 × 1**;
  - **Swipe left**: `2 → 3 → 4` dice (up to `5 → 6` when *More Dice* is enabled in Settings);
  - **Swipe right**: `D4 → D6 → D8 → D10 → D12 → D20 → D100`;
  - Tap again to confirm.

### Phone Companion & Settings
- **Main Screen**: Live Champagne Gold 3D dice stage, result & recent history, 2×4 graphical dice selector, dice count pills, and primary Roll button.
- **Top-Right Settings Modal** (auto-persisted):
  - **Full Glyphs**: *On Braking* (default, smoother) or *Always*;
  - **Multi-Face Numerals**: *All Visible Faces* (default) or *Front Face Only (Faster)*;
  - **More Dice**: *Off (max 4)* by default, or *On (max 6)*;
  - **Head Motion**: Guided direction calibration, horizontal/vertical flip, launch angle thresholds (`10°/6°`, `15°/10°`, `22°/15°`), and glasses reconnect.

## Development & Build

### Prerequisites
- Node.js `22.18+` (22.x) or `24.11+`
- npm with access to `@rayneo/rapp-pack`

### Commands

```sh
npm ci
npm run check     # TypeScript, resource & manifest validation
npx rapp lint     # Permission & package linting
npm test          # Build & run 61 physics, RNG & simulated host tests
npm run build     # Package build/rayneo-dice.rpk
```

### Live Device Debugging (RayNeo iO)

```sh
npm run dev -- --network --no-simulator --open
```

Scan the pairing QR code in RayNeo DevTool ("Hot Reload"), grant sensor permissions, and test directly on the glasses (`npx rapp devices`, `npx rapp logs`, `npx rapp push build/rayneo-dice.rpk`).

## Further Reading

- Original v0.1 implementation & QA notes (Chinese): [docs/dev-notes-v0.1.md](docs/dev-notes-v0.1.md)
