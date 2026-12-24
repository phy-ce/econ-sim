# Art used by the game

The old web client and its art moved out of this repository on 2026-12-25 (last commit with it: `e99a167`, `packages/client`). This file covers only what the game in `packages/atlas` uses.

| File | Source |
|---|---|
| `art/icons/*.webp`, `art/icons/manifest.json` | Generated for this project, see below. `tools/icons.mjs` packs them into `game/icons.webp` and `game/icons.json` |
| `tools/art/` (28 newer icons, read by `tools/icons.mjs`) | Generated for this project on 2026-12-24: `terrain-facilities.png` and `economy.png`. Prompts are in `tools/art/README.md` |
| `game/fonts/` | Nanum Gothic, SIL Open Font License (`game/fonts/OFL.txt`) |
| `game/landscape.webp`, `game/regions.png` | No source record found |

Before public release the user still has to confirm the usage terms of the generated images (no record of confirmation).

## Icons, 2026-10-24

Created with the built-in OpenAI image-generation tool in a Codex conversation. The user supplied the cartoon prop reference and explicitly requested generation and game integration.

- Seven sheets with twelve equal 480×480 cells each (`manifest.json` lists them). Every cell includes at least 48px transparent padding. No good, building or population class aliases another icon.
- The 13 original sheets (`assets-src/icons/raw/`), their subject list (`assets-src/icons.json`) and the packing script (`scripts/icons/pack.py`) are in the old web client, at `e99a167`.
- Initial icons were generated October 22. On October 24 the incorrectly arranged four-item sheet and five sheets whose artwork touched cell edges were regenerated, and missing event, weather and new-system icons were generated.

### Generation prompts

Icon generation template (subject lists recorded in manifest; actual artwork inspected before packing):

> Create a game icon spritesheet in EXACT same chunky cartoon painted style as attached, strong dark outlines, bold distinct saturated colors, simple silhouette readable at 24px. Transparent background. Exact canvas1536x1024. Invisible STRICT 3 COLUMNS x 2 ROWS of equal 512x512 cells. Position centers row1 (256,256),(768,256),(1280,256); row2 (256,768),(768,768),(1280,768). Each object fits entirely within CENTRAL 350x350 of its cell, at least81px transparent padding each side. Never combine all objects in one row. No labels, frames, grid, shadows outside object, background. Slots in left-to-right row-major order: [subjects]. Retain empty cells as full 512px transparent spaces.

Layout repair template (five original sheets attached individually):

> Fix this spritesheet layout ONLY, keep the same six subjects and same art style. All icons MUST be smaller with generous transparent space. EXACT canvas1536x1024. Divide into STRICT3columns x2rows equal512pixel cells, centers (256,256),(768,256),(1280,256),(256,768),(768,768),(1280,768). SHRINK each icon to maximum320px wide and320px tall. Place precisely at its own cell center. At least96px completely transparent padding on all four sides within every cell. No object may touch or cross a cell edge. No frames, labels, grid, backdrop. Subjects row-major: [subjects]. Empty slots remain completely transparent. Preserve dark contour, bold distinct colors and simplified cartoon painted style.
