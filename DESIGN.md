# DESIGN.md — Unified Visual & Interaction Contract

> Single source of truth shared by **Google Stitch** (Part A) and **Emil Kowalski Design Engineering Skills** (Parts B & C).

---

## Part A: Visual System (AntiAlgorithm / Stitch & Tailwind)

### 1. Atmosphere & Product Intent
- **Product:** **Velix** — *Local-first PDF reading & extraction workbench that turns dense papers into millisecond-searchable, deep-linked Markdown.*
- **Visual Mode:** Creative (`antialgorithm` Phase 0) — **Andean Overcast Architectural Tile**
- **Density:** Balanced (reading canvas ~92% open; metadata and telemetry compressed into stacked hairline-seamed tiles)
- **Aesthetic Direction:**
  - **Light primary (Andean Overcast 07:10):** Matte Mist Slate stage (`#E6E9EE`) with crisp Glazed Tile overlays (`#F4F6F8`), pure Proof Sheet paper (`#FFFFFF`), and exact `1px` grout hairlines (`#C7CFD9`). Zero drop-shadowed SaaS cards.
  - **Dark Day-1 (Andean Rain Dusk 18:30):** Indigo Basalt stage (`#131720`) with Acoustic Tile surfaces (`#1B212E`), Optical Tint paper mode (`#1F2532`), and `rgba(226,232,240,0.12)` grout hairlines.
- **Default Rejected & Why *(Creative Mode)*:** Rejected the standard PDF/research SaaS shell — **no full-width gray toolbar, no fixed left thumbnail sidebar, no dark-gray dead gutter floating a drop-shadowed paper sheet, no fixed right annotation card sidebar, no KPI stat cards, and no electric-blue accent**. Dense academic papers deserve an uncluttered architectural reading plane where the page itself occupies ~92% of the viewport and only active telemetry, cross-page pins, and box-select extractions appear as flush, hairline-seamed tiles.

### 2. Color Palette

#### Light Primary — Andean Overcast (07:10)
| Token | Descriptive Name | Hex | Functional Role |
| --- | --- | --- | --- |
| `--bg-canvas` | Mist Slate | `#E6E9EE` | Primary reading stage background (~92% viewport) |
| `--bg-surface` | Glazed Tile | `#F4F6F8` | Flush dock tiles, command overlay, inspector panels |
| `--bg-paper` | Proof Sheet | `#FFFFFF` | Rendered PDF page surface |
| `--border-grout` | Grout Hairline | `#C7CFD9` | Exact `1px` structural seams and tile dividers |
| `--text-primary` | Ink | `#141923` | Primary copy & headings (never `#000000`) |
| `--text-secondary` | Telemetry Slate | `#4F5B6E` | Stacked counters, metadata, route labels |
| `--accent-primary` | Andean Indigo | `#1E2D4C` | Active mode, focused row, primary actions |
| `--accent-extract` | Kiln Terracotta | `#C84B31` | Box-select extraction marquee & Extract tile seam |
| `--accent-pin` | Broadcast Cue Ochre | `#B87D14` | Cross-page pin seam & inline reference highlights |
| `--accent-verified` | Eucalyptus Verified | `#2E6F5E` | Clean native route, verified index, ready status |

#### Dark Day-1 — Andean Rain Dusk (18:30)
| Token | Descriptive Name | Hex | Functional Role |
| --- | --- | --- | --- |
| `--bg-canvas` | Indigo Basalt | `#131720` | Primary reading stage background |
| `--bg-surface` | Acoustic Tile | `#1B212E` | Flush dock tiles, command overlay, inspector panels |
| `--bg-paper` | Optical Tint | `#1F2532` | Low-glare dark-mode PDF paper tint |
| `--border-grout` | Dusk Grout | `rgba(226,232,240,0.12)` | Exact `1px` structural seams |
| `--text-primary` | Frost Ink | `#E8ECF2` | Primary copy & headings |
| `--text-secondary` | Dusk Slate | `#8E9AAF` | Stacked counters, metadata, route labels |
| `--accent-primary` | High-Altitude Blue | `#7A9CE0` | Active mode, focused row, primary actions |
| `--accent-extract` | Ember Terracotta | `#E05D44` | Box-select extraction marquee & Extract tile seam |
| `--accent-pin` | Signal Ochre | `#E5A93B` | Cross-page pin seam & inline reference highlights |
| `--accent-verified` | Night Eucalyptus | `#46A088` | Clean native route, verified index, ready status |

### 3. Typography
- **Display / Telemetry / Counters:** `Barlow Condensed` (weights `600`, `700`), `font-variant-numeric: tabular-nums`. Used for stacked folio counters (`07 / 15`), zoom percentages (`135%`), latencies (`14 ms`, `380 ms`), and vault counts (`1,482`).
- **UI / Prose:** `IBM Plex Sans` (weights `400`, `500`, `600`) with CJK fallback `Noto Sans CJK SC`. Crisp legibility for both English and Chinese paper titles, snippets, and controls.
- **Monospace / Code / Links:** `IBM Plex Mono` (weights `400`, `500`). Used for LaTeX formulas, GFM Markdown previews, Tantivy queries, BLAKE3 short hashes (`b3:7d4c19`), DOIs, and `velix://` deep links.
- **Scale & Rules:** Tight tracking on condensed telemetry; `tabular-nums` on every counter, column, and timing badge; max `65ch` line length for prose inside inspector panels.

### 4. Signature Spatial Grammar & Screen Specifications
- **Diagonal Reading Flow:** Top-left stacked folio telemetry (`VELIX`, page/zoom/route, mode toggles) paired diagonally with the bottom-right flush tile dock (45°-notched `PINNED` ochre-seamed crop and `EXTRACT` terracotta-seamed live LaTeX/Markdown output).
- **Screen 1 — Main Reading & Extraction Workbench:**
  - 92% `#E6E9EE` canvas, zero sidebars or shadow cards.
  - Top-left stacked telemetry: `VELIX | Reader · Vault (1,482) | ⌘K Search`, `07 / 15 · 135% · Auto-crop · 2-Col · Native XY-Cut++ · 60 fps`, `Outline · Notes (6) · Box → MD (X)`.
  - Center `#FFFFFF` dual-column page 7 of `FlashAttention-2: Faster Attention with Better Parallelism and Work Partitioning` (`Tri Dao · 2023 · b3:7d4c19`) with ochre highlight referencing `Figure 2` and kiln-terracotta 45°-notched box-select marquee over a matrix equation (`214 × 68 pt · Eq`).
  - Bottom-right flush tile dock: Ochre-seamed `PINNED · p.04 · Fig. 2` crop (`Jump p.04`, `Unpin`) and Terracotta-seamed `EXTRACT · 380 ms · Native / PaddleOCR-VL-1.8` live LaTeX formula + `velix://open?doc=b3:7d4c19&page=7&rect=312,418,214,68` + `Copy Markdown (⌘C)` / `Save to Notes` / `Copy PNG`.
- **Screen 2 — Global Knowledge Radar (`⌘K`):**
  - Crisp `2px`-radius split overlay over dimmed reader.
  - Search input `flash attention SRAM 显存分块` with `All` / `Notes only` / `author:` / `year:` filters and right telemetry `14 ms · 23 hits / 1,482 docs`.
  - Left hit list mixing EN & CJK papers (`FlashAttention-2`, `大模型推理显存优化与 KV Cache 量化综述 — 陈明远, 林致远 · 2025 · p.12`, `Ring Attention · NOTE`, `PagedAttention / vLLM`).
  - Right instant context preview with `Jump to p.07 (↵)` and `Copy velix:// link (⇧↵)`.
  - Bottom shortcut strip: `↵ Jump · ⇧↵ Copy deep link · Tab Notes only · Esc Close`.
- **Screen 3 — Local Vault & Obsidian Markdown Export:**
  - Flush `1px`-seamed specimen ledger (zero stat cards, zero book-cover cards).
  - Top bar: `VAULT / 1,482 PDFs · 3 watched folders · Tantivy ready` + `~/Papers (890)` · `~/Zotero/storage (544 · read-only)` · `~/Reports (48)` · `+ Watch Folder`.
  - Left 68% ledger table: `TITLE & AUTHORS`, `YEAR`, `PAGES`, `NOTES`, `HASH`, `ROUTE / INDEX` showing `Clean Native` and `2p Bad CMap → Visual`.
  - Right 32% inspector: DOI `10.48550/arXiv.2307.08691`, BibTeX, Loro CRDT count (`6 highlights · 2 formulas · 1 pin`), live Obsidian YAML + `velix://` Markdown export preview.
  - Footer: `Native XY-Cut++ active · Optional PaddleOCR-VL-1.8 (0.9B · Apache-2.0) not installed — Download or BYOK`.

### 5. Layout & Visual Anti-Patterns (Never Do)
- No full-width gray toolbars, no fixed left thumbnail sidebars, no fixed right annotation sidebars.
- No drop-shadowed floating cards, no KPI stat cards, no book-cover grid cards.
- No electric-blue accent, no AI purple/neon glow gradients, no pure `#000000` backgrounds, no emojis as UI icons.
- No fake placeholder metrics or cliché AI copy ("Elevate", "Seamless", "Unleash").
- Use `min-h-[100dvh]` instead of `h-screen`; collapse multi-column grids cleanly below `768px`; minimum `44px` touch targets where touch-facing.

---

## Part B: Interaction & Motion System (Emil Design Engineering)

> **Precedence:** This section overrides any generic or perpetual-motion rules from visual generators.

### 1. UI Primitives Policy (`pick-ui-library`)
- Never hand-roll complex overlays, focus traps, or dismissal physics.
- Prefer battle-tested accessible primitives:
  - Dialogs / Popovers / Menus / Tooltips: `Radix UI`
  - Toasts: `Sonner`

### 2. Frequency Gate (Should It Animate?)
| Interaction Frequency | Rule |
| --- | --- |
| 100+ times/day (`⌘K`, page jump, tab switch, box-select toggle) | **0ms — zero animation.** Instant state change. |
| Tens of times/day (hover, list focus, inline toggles) | Instant or near-imperceptible (`<= 120ms`). |
| Occasional (modals, drawers, popovers, toasts) | Standard fast `ease-out` (`180–240ms`). |
| Rare (onboarding, empty-to-populated, completion) | Subtle, purposeful choreography allowed. |

### 3. Motion Tokens & Hard Rules
- **Curves:**
  - `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` (entrances, popovers, drawers)
  - `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)` (on-screen layout/position shifts)
- **Durations:** Micro-feedback `<= 120ms`, overlays `180–240ms`, never exceed `300ms` for standard UI.
- **Composited Properties Only:** Animate `transform` and `opacity` (and `clip-path` when appropriate). Never `transition: all`, `width`, `height`, `top`, or `left`.
- **No Perpetual Loops:** Do **not** add infinite pulse, float, bounce, or shimmer loops to idle/active UI components.
- **Tactile & Spatial Rules:**
  - Primary buttons: `transform: scale(0.97)` on `:active`.
  - Popovers/menus: scale from `0.95` (never `0`) with `transform-origin` anchored to the trigger.
  - Modals: stay centered, subtle `scale(0.96) -> 1` + `opacity`.
  - Gate `:hover` styles with `@media (hover: hover) and (pointer: fine)`.
  - Always respect `@media (prefers-reduced-motion: reduce)`.

---

## Part C: Learned Taste Log (Maintained by `learn-taste`)

> Within-project convergence rules live here (`- **[Component/Class]:** [Strict rule]. *Why:* [Reason].`). Cross-project visual deduplication lives in `antialgorithm`'s global `moves.py`, not here.

- *(Empty — run `learn-taste` after UI review sessions to capture project-specific taste.)*
