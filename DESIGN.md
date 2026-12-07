---
name: "Noesis"
description: "Knowledge, understood. An Oxblood & Limestone archival workspace pairing honed stone surfaces, oxblood bookcloth accents, and spine-hinged paper transitions with grounded AI synthesis."
colors:
  primary: "#7a2e2e"
  primary-foreground: "#fcfbf8"
  accent: "#913b3b"
  accent-foreground: "#fcfbf8"
  honed-limestone: "#f3f0ea"
  gallery-vellum: "#fcfbf8"
  stone-rail: "#f3efe9"
  folder-tab-inactive: "#eae4da"
  carbon-ink: "#1c1917"
  warm-slate-text: "#5e5852"
  limestone-border: "#d6d0c6"
  input-boundary: "#beb6aa"
  oxblood-wash: "#f6ecec"
  crimson-danger: "#c72020"
  sage-status: "#22774f"
  obsidian-desk: "#141210"
  obsidian-card: "#1d1a17"
  obsidian-ivory: "#f2ede4"
  burnished-brass: "#c7864d"
typography:
  display:
    fontFamily: "'EB Garamond', 'EB Garamond Fallback', Georgia, serif"
    fontSize: "2.875rem"
    fontWeight: 600
    lineHeight: 1.08
    letterSpacing: "-0.028em"
  headline:
    fontFamily: "'EB Garamond', 'EB Garamond Fallback', Georgia, serif"
    fontSize: "1.625rem"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  title:
    fontFamily: "'Inter', 'Inter Fallback', system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "-0.015em"
  body:
    fontFamily: "'Inter', 'Inter Fallback', system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.65
    letterSpacing: "0em"
  prose:
    fontFamily: "'EB Garamond', 'EB Garamond Fallback', Georgia, serif"
    fontSize: "1.1875rem"
    fontWeight: 400
    lineHeight: 1.65
    letterSpacing: "0em"
  label:
    fontFamily: "'Inter', 'Inter Fallback', system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.33
    letterSpacing: "0.02em"
  mono:
    fontFamily: "'IBM Plex Mono', 'SF Mono', Consolas, monospace"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
rounded:
  sm: "3px"
  md: "5px"
  lg: "6px"
  xl: "8px"
  stage: "10px"
  card: "12px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  2xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
    height: "39px"
  button-secondary:
    backgroundColor: "{colors.folder-tab-inactive}"
    textColor: "{colors.carbon-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
    height: "36px"
  button-outline:
    backgroundColor: "{colors.gallery-vellum}"
    textColor: "{colors.carbon-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
    height: "39px"
  button-destructive:
    backgroundColor: "{colors.crimson-danger}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
    height: "36px"
  card-folio:
    backgroundColor: "{colors.gallery-vellum}"
    textColor: "{colors.carbon-ink}"
    rounded: "{rounded.xl}"
    padding: "24px"
  input-field:
    backgroundColor: "{colors.gallery-vellum}"
    textColor: "{colors.carbon-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "4px 12px"
    height: "38px"
  chip-citation:
    backgroundColor: "{colors.oxblood-wash}"
    textColor: "{colors.primary}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "4px 12px"
    height: "32px"
  nav-folder-tabs:
    backgroundColor: "{colors.folder-tab-inactive}"
    textColor: "{colors.carbon-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "12px 0"
---

# Design System: Noesis

## Overview

**Creative North Star: "The Oxblood Folio"**

Noesis is an architectural study gallery translated to the screen—honed mineral limestone grounds, bright vellum reading sheets, and deep oxblood bookcloth accents paired with crisp literary typography. Instead of generic warm-beige SaaS cards, dot-grid wallpapers, or skeuomorphic browser chrome, Noesis stages reading, writing, and grounded questioning as one unified folio surface bounded by hairline stone borders.

In daylight, cool-neutral limestone (`#f3f0ea`) and deeper stone side rails (`#f3efe9`) create quiet tonal separation without visual noise; at night, the system shifts into warm obsidian (`#141210`) lit by burnished brass (`#c7864d`) to prevent halation during extended reading. Motion behaves like physical paper bound along a left spine: switching pages or auth tabs turns cleanly forward along the crease while surrounding trust and metadata anchors remain completely still.

**Key Characteristics:**
- Honed limestone and bright vellum surfaces anchored by deep oxblood bookcloth (`#7a2e2e`) in light mode and burnished brass (`#c7864d`) in dark mode
- Dual-register typography pairing `EB Garamond` editorial display and long-form prose with `Inter` controls and `IBM Plex Mono` metadata
- Folder-tabbed navigation (`2.5px` top oxblood indicator) and unified multi-pane architectural framing with crisp `1px` hairline borders
- Plain, human-centered product language free of developer jargon on entry and onboarding surfaces

## Colors

The palette contrasts calm architectural limestone neutrals against authoritative oxblood ink by day, transitioning to warm obsidian and burnished brass at night.

### Primary
- **Oxblood Bookcloth** (`#7a2e2e` in light mode) / **Burnished Amber-Brass** (`#c7864d` in dark mode): Primary action buttons, folder-tab top rules, citation pill text, active focus rings, caret color, and highlighted source markers.

### Secondary
- **Crimson-Oxblood Seal** (`#913b3b` light / `#cc6a5c` dark): Secondary ink emphasis, active mark accents, and subtle highlight contrast.
- **Sage Status** (`#22774f`): Calm positive confirmation states including saved note indicators and verified keys.
- **Crimson Danger** (`#c72020`): Destructive actions, inline error banners, and validation feedback—kept brighter and distinct from calm primary oxblood.

### Neutral
- **Honed Limestone** (`#f3f0ea` / dark `#141210`): Primary application canvas behind the landing stage, dashboard library, and workspace shells.
- **Gallery Vellum** (`#fcfbf8` / dark `#1d1a17`): Elevated reading surface for notebook sheets, dialog panels, active editor panes, and resting cards.
- **Stone Rail** (`#f3efe9` / dark `#161311`): Recessed side rail differentiating note lists, Notebook Assistant sidebars, and auth columns from central reading sheets.
- **Folder Tab Inactive** (`#eae4da` / dark `#231f1b`): Unselected folder-tab strip and secondary parchment button surfaces.
- **Carbon Ink** (`#1c1917` / dark `#f2ede4`): High-contrast primary headings, body prose, and label foreground text.
- **Warm Slate Text** (`#5e5852` / dark `#aba296`): Secondary descriptions, timestamps, citation metadata, and footer captions.
- **Limestone Border & Input Boundary** (`#d6d0c6` / `#beb6aa`): Structural `1px` dividers and >=3:1 WCAG-compliant field strokes.
- **Oxblood Citation Wash** (`#f6ecec` / dark `#2a2119`): Subtle tinted background for grounded `[source: "..."]` citation chips and active passage highlights.

### Named Rules
**The Gallery Stone Rule.** Oxblood (`#7a2e2e`) is reserved strictly for primary actions, folder-tab indicators, citation chips, and active passage underlines—never large background floods—so limestone and vellum neutrals hold 90%+ of every viewport.
**The Nocturnal Brass Rule.** Dark mode shifts primary ink from dark oxblood to burnished amber-brass (`#c7864d`) over warm obsidian (`#141210` and `#1d1a17`) so dark-mode CTAs and highlights achieve strong WCAG AA contrast without neon glare.

## Typography

**Display Font:** `EB Garamond` (with metric-adjusted `EB Garamond Fallback` / `Georgia` fallback)
**Body Font:** `Inter` (with metric-adjusted `Inter Fallback` / `Segoe UI` / `Arial` / `system-ui` fallback and OpenType `cv02`, `cv03`, `cv04`, `cv11`)
**Label/Mono Font:** `IBM Plex Mono` (with `SF Mono`, `Monaco`, `Consolas` fallback)

**Character:** Architectural editorial clarity—generous Renaissance serif proportions establish authority on landing theses, note headings, and prose drafts, while crisp neutral sans-serif keeps folder tabs, controls, and assistant threads effortless to scan.

### Hierarchy
- **Display** (`600`, `2rem–2.875rem` / `32–46px`, `1.08` line-height, `-0.028em` tracking): Landing thesis headline, dashboard heading, and top-level editor `h1` (`text-wrap: balance`).
- **Headline** (`600`, `1.5rem–1.625rem` / `24–26px`, `1.15` line-height): Auth panel headings, note `h2` dividers, and dialog headers.
- **Title** (`600`, `1.125rem` / `18px`, `1.35` line-height): Dashboard card titles and workspace panel headers.
- **Prose Body** (`400`, `1.1875rem` / `19px` in `EB Garamond` or `1rem` / `16px` in `Inter`/`Mono`, `1.65` line-height, `68ch` max measure): Long-form TipTap editor prose and showcase manuscript excerpts.
- **UI Body** (`400`, `0.875rem` / `14px`, `1.65` line-height): Assistant messages, settings descriptions, and form copy (`text-wrap: pretty`).
- **Label** (`500`, `0.75rem` / `12px`, `0.02em` tracking): Folder tabs, citation pills, status indicators, and input labels.

### Named Rules
**The Editorial Measure Rule.** Long-form note prose caps at `68ch` (`max-w-[68ch]`) and descriptions cap at `65ch`, preserving comfortable eye tracking at all viewport widths.
**The Dark-Mode Breathing Rule.** In dark mode, body copy widens slightly (`0.008em` global tracking; `0.012em` tracking and `1.7` line-height in `.ProseMirror`) to counteract light-on-dark stroke bloom.
**The Plain-Voice Rule.** Landing, onboarding, and transactional email copy uses everyday human language—no developer acronyms or infrastructure jargon on user-facing entry surfaces.

## Layout

Noesis structures every route around calm architectural framing (`min-h-[100dvh]`) with zero dot-grid clutter:

- **Landing & Auth (`/` and `/login`):** Single-line `58px` top bar, centered display thesis, and a warm limestone gallery stage (`10px` radius) framing one unified folio (`8px` radius): the interactive 3-pane workspace showcase (`Notes & PDFs` | `Folio Editor` | `Notebook Assistant`) on the left and the folder-tabbed `Sign in | Create account` rail on the right. On mobile (`< 1024px`), the auth rail stacks cleanly above the interactive showcase.
- **Dashboard (`/dashboard`):** Sticky top header (`max-w-7xl`), soft gallery top light without dot-grid wallpaper, a featured recently-active folio card outlined with a subtle oxblood hairline (`border-primary/30`), and a responsive 1/2/3-column grid.
- **Notebook Workspace (`/notebook/:notebookId`):** Full-viewport three-pane resizable desktop layout (`react-resizable-panels`) separating the left `Notes & PDFs` stone rail, central TipTap vellum sheet, and right `Notebook Assistant` sidebar, collapsing to accessible `Sheet` drawers below `1024px`.
- **Settings (`/settings`):** Tabbed single-rail header (`max-w-5xl`) with vellum active tab triggers (`bg-card` on `#eae4da` track), asymmetric two-column desktop layout (`1.35fr / 0.65fr`), and sticky unsaved-changes guard bar.
- **Auth Emails (`email-templates/`):** Single-column `560px` Gallery Vellum folio sheet on Honed Limestone canvas with pure table/CSS open-book seal and dark-mode `@media (prefers-color-scheme: dark)` obsidian/brass adaptation.

## Elevation & Depth

Noesis uses **Gallery Framing & Hairline Layering**: subtle tonal stepping between limestone, stone rails, and bright vellum sheets carries primary hierarchy, supported by crisp `1px` borders and soft directional ambient shadows on elevated stages.

### Shadow Vocabulary
- **Subtle Sheet Rest (`--shadow-2xs`)** (`0px 1px 2px 0px rgba(0, 0, 0, 0.05)`): Active inputs, segmented tab thumbs, and resting folio sheets.
- **Restrained Interactive (`--shadow-xs`)** (`0px 1px 3px 0px rgba(0, 0, 0, 0.08)`): Outlined buttons and secondary controls.
- **Paper Card (`--shadow`)** (`0px 4px 6px -1px rgba(0, 0, 0, 0.08), 0px 2px 4px -1px rgba(0, 0, 0, 0.04)`): Dashboard notebook cards and dialogs.
- **Gallery Stage Frame** (`0 22px 48px rgba(28, 25, 23, 0.11)`): Grounds the unified landing folio inside the limestone gallery stage.

### Named Rules
**The Quiet Surface Lift Rule.** Interactive dashboard cards translate gently upward (`-2px` over `200ms cubic-bezier(0.16, 1, 0.3, 1)`) only on `@media (hover: hover)` and only on an inner `.card-surface` wrapper so pointer hit targets never jitter.
**The Spine-Hinged Continuity Rule.** Turning between sample notebook pages or auth tabs (`Sign in` ↔ `Create account`) animates strictly forward along a left spine hinge (`160ms` exit `-14deg`, `300ms` unfold `+12deg → 0deg` with a localized crease shadow), confined above static ledger rows and collapsing to a `120ms` opacity fade under `prefers-reduced-motion: reduce`.

## Shapes

Corner geometry pairs crisp architectural rectangles (`6px–8px` on buttons, inputs, tabs, and the unified folio frame; `10px` on gallery stage framing; `12px` on dashboard cards and dialogs) with full pills (`9999px`) reserved strictly for `[source: "..."]` citation chips and status tags. Folder tabs sit flush against top container edges (`0px` bottom corners) with a continuous `2.5px` top oxblood rule.

## Components

Every primitive pairs crisp `1px` limestone boundaries with calm hover washes and `2px` oxblood/brass `focus-visible` rings.

### Buttons
- **Shape:** Clean functional corners (`6px`).
- **Primary:** Oxblood (`#7a2e2e` / dark `#c7864d`) background with `#fcfbf8` (dark `#141210`) text, `1px` matching border, `39px` desktop height (`44px` compact touch targets), `px-4 py-2`, `14px` medium weight.
- **Hover / Focus:** Subtle darkened oxblood (`#662525`) hover state and `2px` focus ring.
- **Secondary / Outline / Ghost / Destructive:** Secondary uses warm stone (`#eae4da`); Outline uses Gallery Vellum (`#fcfbf8`) with `#beb6aa` boundary; Destructive pairs Crimson Danger (`#c72020`) with `#fcfbf8`.

### Chips
- **Style:** Citation chips use Oxblood Wash (`#f6ecec` / dark `#2a2119`), `1px` rose-tinted hairline (`#dfc2c2` / dark `#684b30`), oxblood foreground (`#7a2e2e` / dark `#e2ac79`), and `9999px` pill geometry (`32px` min-height on desktop).
- **State:** Hovering or focusing a citation chip illuminates its border to solid oxblood and highlights the linked source sentence inside the active folio sheet.

### Cards / Containers
- **Corner Style:** Crisp folio sheet rounding (`8px` on unified showcase stages, `12px` on dashboard cards/dialogs).
- **Background:** Gallery Vellum (`#fcfbf8` / dark `#1d1a17`).
- **Border:** `1px solid` limestone hairline (`#d6d0c6` / dark `#352f29`), shifting to a tinted oxblood hairline (`border-primary/30`) on featured folios.

### Inputs / Fields
- **Style:** Gallery Vellum surface (`#fcfbf8`) over stone rails, `1px solid` accessible boundary (`#beb6aa`), `6px` corners (`38px` height on desktop, `40–44px` on mobile).
- **Focus:** `2px` oxblood ring (`--ring`) with matching border highlight.
- **Error / Disabled:** `50%` opacity disabled state; Crimson Danger messaging below field with `aria-invalid`.

### Navigation
- **Folder Tabs:** Flush two-column or multi-tab header strip on `#eae4da` with an animated `2.5px` top oxblood bar (`200ms cubic-bezier(0.16, 1, 0.3, 1)`), `role="tablist"` roving arrow-key navigation, and seamless background continuity (`#f8f6f1` / `#fcfbf8`) into the active panel below.
- **Workspace Mode Switch:** Segmented 2-tab pill track (`Notebook` vs `Web & General`) with an animated sliding vellum thumb.

### Signature Component: Unified Folio Stage & Grounded Assistant
- **Unified Folio Stage:** A single hairline-framed architectural container uniting the 3-pane workspace (`Notes & PDFs`, turning `Folio Editor`, `Notebook Assistant`) beside the folder-tabbed `Sign in | Create account` rail over a honed limestone gallery backdrop.
- **Notebook Assistant:** Assistant replies render on Gallery Vellum with `From your notebook` provenance, quiet engine attribution, and clickable oxblood `[source: "..."]` citation pills that jump straight to or illuminate the source passage.

## Do's and Don'ts

### Do:
- **Do** keep primary reading and writing surfaces on Honed Limestone (`#f3f0ea`) and Gallery Vellum (`#fcfbf8`) with `68ch` max prose measure.
- **Do** reserve Oxblood (`#7a2e2e`) and dark Burnished Brass (`#c7864d`) for actions, active folder-tab bars, focus rings, and citation markers.
- **Do** confine spine-hinged page-turn transitions inside the active sheet container so surrounding trust rows and navigation stay steady, and provide `prefers-reduced-motion` opacity fallbacks.
- **Do** write landing and onboarding copy in plain, non-technical language that any reader or student immediately understands.

### Don't:
- **Don't** reintroduce CSS dot-grid/crosshair wallpapers, fake browser chrome (traffic lights or mock URL bars), or warm-sepia/brown default AI palettes.
- **Don't** place uppercase eyebrow/kicker labels above headings, use emoji icons, or add one-sided decorative accent bars inside rounded cards.
- **Don't** animate card wrappers directly on hover (lift inner `.card-surface` only) or ship developer jargon (`AES-256`, `RLS`, `BYOK`, `embeddings`) on landing-page value props.
- **Don't** use harsh opaque highlighter colors without dark-mode translucency; always keep `<mark>` foreground text `inherit` for WCAG AA legibility.
