---
name: "Noesis"
description: "Knowledge, understood. A quiet, tactile second-brain workspace pairing aged-vellum surfaces with editorial serif reading and grounded AI synthesis."
colors:
  primary: "#8d5e35"
  primary-foreground: "#fcfbf8"
  accent: "#ad542e"
  accent-foreground: "#fcfbf8"
  aged-vellum: "#f8f6f1"
  warm-cream-card: "#fcfbf8"
  folio-sidebar: "#eeebe7"
  espresso-ink: "#30261d"
  muted-sepia-text: "#685645"
  secondary-parchment: "#e8e2d9"
  muted-beige: "#efece7"
  warm-hairline-border: "#d2cabc"
  input-boundary: "#a59378"
  crimson-ink: "#bc2424"
  sage-status: "#22774f"
  dark-charcoal: "#171412"
  dark-card: "#1f1c19"
  dark-ivory: "#f0ece6"
  dark-burnt-umber: "#c7864d"
typography:
  display:
    fontFamily: "'EB Garamond', 'EB Garamond Fallback', Georgia, serif"
    fontSize: "1.875rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "'EB Garamond', 'EB Garamond Fallback', Georgia, serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.25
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
  sm: "2px"
  md: "4px"
  lg: "6px"
  xl: "10px"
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
    height: "36px"
  button-secondary:
    backgroundColor: "{colors.secondary-parchment}"
    textColor: "{colors.espresso-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
    height: "36px"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.espresso-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
    height: "36px"
  button-destructive:
    backgroundColor: "{colors.crimson-ink}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
    height: "36px"
  card-folio:
    backgroundColor: "{colors.warm-cream-card}"
    textColor: "{colors.espresso-ink}"
    rounded: "{rounded.card}"
    padding: "24px"
  input-field:
    backgroundColor: "transparent"
    textColor: "{colors.espresso-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "4px 12px"
    height: "36px"
  chip-citation:
    backgroundColor: "{colors.warm-cream-card}"
    textColor: "{colors.muted-sepia-text}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "4px 12px"
    height: "32px"
  nav-mode-toggle:
    backgroundColor: "{colors.muted-beige}"
    textColor: "{colors.espresso-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    padding: "4px"
---

# Design System: Noesis

## Overview

**Creative North Star: "The Scholar's Folio"**

Noesis is an archival study room translated to the screen—tactile warm paper surfaces, burnt-umber ink accents, and generous literary typography designed for long, unhurried sessions of reading, annotating, and grounded AI synthesis. Every surface keeps interface chrome restrained so source notes, citations, and drafting take primary visual authority.

Rather than cold SaaS greys, neon telemetry gradients, or crowded floating widgets, Noesis relies on warm tonal paper stepping: slightly deeper parchment sidebars anchor navigation and Copilot panels, while elevated warm-cream sheets carry the active notebook draft. Transitions remain calm and brief, behaving like paper settling onto a desk rather than theatrical UI choreography.

**Key Characteristics:**
- Warm sepia and aged-vellum surfaces balanced against deep espresso ink typography
- Dual-register voice pairing `EB Garamond` for editorial titles and prose with `Inter` for crisp controls
- Tactile paper layering using warm hairline borders (`1px`) and whisper-soft ambient shadows
- Refined, restrained component density with desktop multi-pane precision and 44px mobile touch accommodations

## Colors

The palette draws from aged vellum paper and burnt-umber ink, paired with a warm charcoal dark mode tuned for low-glare reading.

### Primary
- **Burnt Umber Ink** (`#8d5e35` in light mode; `#c7864d` in dark mode): Primary action buttons, active links, focus rings, caret color, and citation icons. Used deliberately to highlight actions and source traceability without overwhelming reading surfaces.

### Secondary
- **Terracotta Accent** (`#ad542e`): Warm terracotta emphasis for selected active highlights and subtle tonal contrast alongside Burnt Umber.
- **Sage Status** (`#22774f`): Calm positive confirmation states such as saved note indicators and verified API keys.
- **Crimson Ink** (`#bc2424`): Destructive actions, inline error cards, and validation feedback.

### Neutral
- **Aged Vellum** (`#f8f6f1` / dark `#171412`): Primary application canvas behind dashboard grids and workspace shells.
- **Warm Cream Card** (`#fcfbf8` / dark `#1f1c19`): Elevated paper surface for notebook cards, dialog sheets, popovers, and the central note sheet.
- **Folio Sidebar** (`#eeebe7`): Slightly deeper warm parchment differentiating left note lists and right AI Copilot panels from the central writing sheet.
- **Espresso Ink** (`#30261d` / dark `#f0ece6`): High-contrast primary body, heading, and label foreground text.
- **Muted Sepia Text** (`#685645`): Secondary metadata, timestamps, citations count, and helper descriptions.
- **Warm Hairline Border & Input Boundary** (`#d2cabc` / `#a59378`): Structural dividers (`border`) and >=3:1 WCAG-compliant field strokes (`input`).
- **Translucent Highlighter Inks**: Warm pastel paper washes (canary yellow, sage mint, soft sky, lilac, coral blush) rendered over `<mark>` spans with `inherit` foreground text so light and dark themes stay legible.

### Named Rules
**The Paper-First Ink Rule.** Burnt Umber (`#8d5e35`) is reserved for primary actions, active focus cues, and source markers—never large background washes—so paper neutrals carry 90%+ of every viewport.
**The Optical Dark Compensation Rule.** Dark surfaces preserve the warm 28° hue undertone (`#171412` and `#1f1c19`) rather than pure `#000000` or cold blue-slate, preventing halation during extended reading.

## Typography

**Display Font:** `EB Garamond` (with metric-adjusted `EB Garamond Fallback` / `Georgia` fallback via `@font-face` size-adjust)
**Body Font:** `Inter` (with metric-adjusted `Inter Fallback` / `Segoe UI` / `Arial` / `system-ui` fallback and OpenType `cv02`, `cv03`, `cv04`, `cv11`)
**Label/Mono Font:** `IBM Plex Mono` (with `SF Mono`, `Monaco`, `Consolas` fallback)

**Character:** Literary warmth meets crisp utility—classical Renaissance serif proportions elevate notebook titles and long-form drafts, while neutral geometric sans-serif keeps toolbars, Copilot threads, and settings immediately scannable.

### Hierarchy
- **Display** (`600`, `1.875rem` / `30px` on h1 and dashboard page headings, `1.2` line-height, `-0.025em` tracking): Notebook page headers, login brand title, and top-level editor `h1` headings (`text-wrap: balance`).
- **Headline** (`600`, `1.375rem–1.5rem` / `22–24px`, `1.25` line-height): Section headings and note `h2` dividers (`EB Garamond` in prose; `Inter` inside settings cards).
- **Title** (`600`, `1.125rem` / `18px`, `1.35` line-height): Card titles, dialog headers, and notebook sidebar headers.
- **Prose Body** (`400`, `1.1875rem` / `19px` in `EB Garamond` or `1rem` / `16px` in `Inter`/`Mono`, `1.65` line-height, `68ch` max measure): Note body copy inside the TipTap editor, optically enlarged for `EB Garamond`'s compact x-height.
- **UI Body** (`400`, `0.875rem` / `14px`, `1.65` line-height): Copilot messages, settings descriptions, and dropdown items (`text-wrap: pretty`).
- **Label** (`500`, `0.75rem` / `12px`, `0.02em` subtle tracking): Toolbar captions, citation pills, AI preview headers, and form hints.

### Named Rules
**The Editorial Measure Rule.** Long-form note prose caps at `68ch` (`max-w-[68ch]`) and descriptions cap at `65ch`, preserving comfortable eye tracking regardless of monitor width.
**The Dark-Mode Breathing Rule.** In dark mode, body copy widens slightly (`0.008em` global tracking; `0.012em` tracking and `1.7` line-height in `.ProseMirror`) to counteract light-on-dark stroke bloom.

## Layout

Noesis is a desktop-primary application (`min-h-[100dvh]`) organized around calm, predictable spatial zones:

- **Dashboard (`/dashboard`):** Sticky top header (`px-4 sm:px-6`, `max-w-7xl` centered container) over a responsive 1/2/3-column notebook card grid (`grid-cols-1 md:grid-cols-2 lg:grid-cols-3`, `gap-4`/`gap-6`).
- **Notebook Workspace (`/notebook/:notebookId`):** Full-viewport three-pane resizable desktop layout (`react-resizable-panels`) separating the left Notes & OCR Sources sidebar (`Folio Sidebar`), central TipTap paper workspace (`max-w-3xl` sheet centered on `Aged Vellum` with sticky formatting bar), and right AI Copilot sidebar. Below `1024px`, left and right sidebars collapse into accessible slide-over `Sheet` drawers paired with a sticky mobile bottom workspace bar.
- **Settings (`/settings`):** Tabbed single-rail header (`max-w-5xl` container) with asymmetric two-column desktop content (`1.35fr / 0.65fr`) for configuration forms alongside contextual privacy/status summaries, plus a sticky bottom unsaved-changes guard bar.

## Elevation & Depth

Noesis uses **Tactile Paper Layering**: surfaces establish hierarchy primarily through subtle warm tonal shifts and `1px` hairline borders, reinforced by whisper-soft shadows on elevated paper sheets and interactive overlays.

### Shadow Vocabulary
- **Subtle Sheet Rest (`--shadow-2xs`)** (`0px 1px 2px 0px rgba(0, 0, 0, 0.05)`): Grounds the active note writing sheet on the vellum canvas.
- **Restrained Interactive (`--shadow-xs`)** (`0px 1px 3px 0px rgba(0, 0, 0, 0.08)`): Outlined buttons and secondary controls.
- **Paper Card (`--shadow`)** (`0px 4px 6px -1px rgba(0, 0, 0, 0.08), 0px 2px 4px -1px rgba(0, 0, 0, 0.04)`): Dashboard notebook cards and elevated dialogs/popovers.
- **Elevated Popover / Modal (`--shadow-md` / `--shadow-lg`)** (`0px 6px 8px -2px rgba(0, 0, 0, 0.1), 0px 4px 6px -2px rgba(0, 0, 0, 0.05)`): Floating menus, dropdowns, and sticky unsaved-changes bars.

### Named Rules
**The Quiet Surface Lift Rule.** Interactive dashboard cards translate gently upward (`-2px` over `200ms cubic-bezier(0.16, 1, 0.3, 1)`) only on `@media (hover: hover)` and only on an inner `.card-surface` wrapper so pointer hit targets never jitter.
**The Restrained Motion Rule.** Transitions (`sheet-settle` 180ms, `preview-enter` 200ms, `message-enter` 180ms) use tight deceleration curves and collapse to simple opacity fades under `prefers-reduced-motion: reduce`.

## Shapes

Corner geometry pairs crisp functional controls (`6px` radius derived from `--radius: 0.375rem`) with softer paper containers (`12px` radius on cards, dialogs, and the central note sheet) and full pills (`9999px`) reserved strictly for citation chips, status tags, and highlighter ink bars. Highlighter `<mark>` spans keep tight `4px` (`0.25rem`) pill corners with `box-decoration-break: clone` so multi-line highlights break cleanly across lines.

## Components

Every primitive is refined and restrained—crisp `1px` boundaries, calm hover wash overlays (`--elevate-1` / `--elevate-2`), and accessible `focus-visible` outlines.

### Buttons
- **Shape:** Gently rounded functional corners (`6px`).
- **Primary:** Burnt Umber (`#8d5e35`) background with `#fcfbf8` text, `1px` matching border, `min-h-9` (`36px`) desktop height (`44px` on compact mobile touch targets), `px-4 py-2`, `14px` medium weight.
- **Hover / Focus:** Subtle translucent ink wash overlay (`hover-elevate`) and `1px` Burnt Umber focus ring (`--ring`).
- **Secondary / Outline / Ghost / Destructive:** Secondary uses warm parchment (`#e8e2d9`); Outline inherits container canvas with `--button-outline` border and `shadow-xs`; Ghost uses transparent borders for dense toolbar controls; Destructive pairs Crimson Ink (`#bc2424`) with `#fcfbf8` text.

### Badges & Chips
- **Style:** Citation chips use `Warm Cream Card` background (`#fcfbf8`), `1px` warm border (`#d2cabc`), `Muted Sepia` text (`#685645`), and `9999px` pill geometry (`32px` min-height on desktop). Badges use compact `6px` rounded rectangles (`px-2.5 py-0.5`, `12px` semibold).
- **State:** Citation pills highlight border and foreground ink to Burnt Umber on hover, jumping straight to the cited note with a `Back to <note>` return pill.

### Cards / Containers
- **Corner Style:** Soft paper sheet rounding (`12px` / `rounded-xl`).
- **Background:** `Warm Cream Card` (`#fcfbf8` / dark `#1f1c19`).
- **Shadow Strategy:** Quiet `--shadow` on resting dashboard cards with `2px` inner surface hover lift; `--shadow-2xs` on the central note paper sheet.
- **Border:** `1px solid` warm hairline (`#d2cabc` / dark `#423c38`).
- **Internal Padding:** `24px` (`p-6`) on standard cards; `20px–40px` (`px-5 py-6 sm:px-10 sm:py-8`) on the folio note sheet.

### Inputs / Fields
- **Style:** Transparent field surface over host container, `1px solid` accessible boundary (`#a59378`), `6px` corners (`36px` height on desktop, `40–44px` on mobile).
- **Focus:** `1px` Burnt Umber ring (`--ring`) without jarring layout shift.
- **Error / Disabled:** `50%` opacity disabled state; Crimson Ink error messaging below field with `aria-invalid`.

### Navigation
- Centered single-line sticky headers (`h-14` / `py-3.5`) with subtle translucent backdrop blur (`bg-card/95 backdrop-blur`).
- Copilot mode switching uses a segmented 2-tab pill track (`Notebook` vs `Web & General`) with an animated sliding `Warm Cream Card` thumb (`200ms cubic-bezier(0.16, 1, 0.3, 1)`).

### Signature Component: Folio Note Sheet & Grounded Copilot
- **Folio Note Sheet:** Centered `max-w-3xl` cream paper canvas inside the workspace, pairing an auto-growing borderless `EB Garamond` title textarea (`1.5rem–1.875rem`) with a seamless TipTap rich-text body (`420px` min-height), subtle inline AI preview slip (`border-primary/30 bg-primary/5`) with collapsible original comparison, and compact `5`-color paper-wash highlighter control.
- **Grounded Copilot Thread:** Assistant bubbles sit on `Warm Cream Card` with a directional header (`From your notebook` / `Web & General`) paired with quiet right-aligned engine attribution (`via Gemini`, `via Ollama · <model>`, `via WebLLM · <model>`), clickable `[source: "Note Title"]` pills beneath, and a single-line auto-sizing `Ask AI` composer.

## Do's and Don'ts

### Do:
- **Do** keep note prose and reading surfaces on `Aged Vellum` (`#f8f6f1`) and `Warm Cream Card` (`#fcfbf8`) with `68ch` max line measure.
- **Do** preserve semantic `1px` warm borders and >=3:1 input contrast across both light and warm-charcoal dark themes.
- **Do** reserve `EB Garamond` for editorial titles, headings, and note prose, keeping `Inter` on UI controls, forms, and AI chat messages.
- **Do** maintain full keyboard operability (roving `tabIndex` toolbars, `radiogroup` arrow navigation, clear `focus-visible` rings) and >=44px touch targets on mobile.

### Don't:
- **Don't** introduce neon gradients, pure `#000000` dark backgrounds, cold blue-slate SaaS palettes, or decorative glassmorphic bloat.
- **Don't** clutter composers, toolbars, or search fields with visible keyboard-shortcut hints (`⌘K`, `⌘B`, etc.).
- **Don't** animate card wrappers directly on hover (lift inner `.card-surface` only) or omit `prefers-reduced-motion` fallbacks.
- **Don't** use harsh opaque highlighter colors without dark-mode translucency; always keep `<mark>` foreground text `inherit` for WCAG AA legibility.
