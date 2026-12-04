# StudyTogether — DESIGN.md

## 1. Creative Direction (5-Line North Star)
StudyTogether feels like an **open, sunlit desk with shared lecture notes and a crisp mechanical pen**—never a dark, neon SaaS dashboard.  
The interface stays quiet and paper-neutral so student ink, PDF diagrams, and anchored questions carry all visual weight.  
Every control earns its pixels: one persistent student action bar (`Ask`, `My Notes`, `Follow / Live`, `Download`) and one collapsible side drawer.  
No generic multi-stop gradients, no glowing cards, no emoji clutter, and no fake metrics.  
Motion is restrained (200–320 ms cubic-bezier), purposeful, and respects `prefers-reduced-motion`.

## 2. Color Tokens (`oklch()` + Hex Fallbacks)
* **Surface Canvas (Warm Paper):** `#F8F7F4` (`oklch(0.975 0.005 85)`)
* **Surface Elevated (Card / Sheet):** `#FFFFFF`
* **Surface Muted (Toolbar / Rail):** `#F1EFEA`
* **Border Hairline:** `#E2DFD7`
* **Ink Primary:** `#18181B` (Zinc 900)
* **Ink Secondary:** `#52525B` (Zinc 600)
* **Accent Primary (Studio Cobalt):** `#2563EB` (hover `#1D4ED8`, soft tint `#EFF6FF`)
* **Semantic States:**
  * `Admitted / Saved / Understood`: `#15803D` (tint `#F0FDF4`)
  * `Needs Help / Warning / Reconnecting`: `#B45309` (tint `#FFFBEB`)
  * `Revoked / Error / End`: `#B91C1C` (tint `#FEF2F2`)
  * `Anonymous Badge`: `#4338CA` (tint `#EEF2FF`)
* **Drawing Ink Palette:** `#18181B` (Charcoal), `#2563EB` (Cobalt), `#DC2626` (Crimson), `#16A34A` (Forest), `#D97706` (Amber)

## 3. Typography & Spacing Scale
* **Display / Headings:** `'Plus Jakarta Sans', system-ui, sans-serif` (weights 600, 700; tight `-0.02em` tracking)
* **Body / UI:** `'Inter', system-ui, sans-serif` (weights 400, 500, 600; `14px` UI base, `16px` reading)
* **Passcode / Timestamps / Code:** `'JetBrains Mono', ui-monospace, monospace`
* **Spacing Scale:** `4px` base unit (`4, 8, 12, 16, 24, 32, 48, 64, 96`)
* **Radii:** `6px` (buttons/inputs), `10px` (cards/panels), `9999px` (floating pill bar & badges)

## 4. Classroom Layout Rules
* **Canvas-First Viewport:** Top slim header (`48px`), main workspace (`flex-1`), optional right drawer (`340px` desktop / bottom sheet mobile), floating bottom pill bar.
* **Touch Targets:** Minimum `40px × 40px` on desktop, `44px × 44px` on mobile.
* **Canvas Hot Path:** `touch-action: none` on all drawing surfaces; never trigger React re-renders during pointer movement.
