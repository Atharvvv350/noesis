import { useEffect, useState } from 'react';
import { CheckCircle2, FileText, Sparkles, BookOpen, Globe, Pause, Play } from 'lucide-react';
import { handleTabKeyDown } from '@/components/landing/landing-primitives';

type SpecimenStageId = 'ocr' | 'editor' | 'copilot';
type CopilotMode = 'notebook' | 'web';

interface SpecimenStage {
  id: SpecimenStageId;
  label: string;
  sourceName: string;
  meta: string;
}

const STAGES: readonly SpecimenStage[] = [
  { id: 'ocr', label: 'PDF & Scan OCR', sourceName: 'Lecture_04_Thermo.pdf', meta: '3p indexed' },
  { id: 'editor', label: 'Folio Sheet', sourceName: 'Carnot Cycles', meta: 'Saved · Indexed' },
  { id: 'copilot', label: 'Cited Copilot', sourceName: 'Notebook Search', meta: 'Strict citations' },
];

const STAGE_IDS: readonly SpecimenStageId[] = ['ocr', 'editor', 'copilot'];
const COPILOT_MODES: readonly CopilotMode[] = ['notebook', 'web'];

function useReducedMotionPreference(): boolean {
  const [reduced, setReduced] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
      : false,
  );

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  return reduced;
}

export function SpecimenDesk() {
  const prefersReducedMotion = useReducedMotionPreference();
  const [activeStage, setActiveStage] = useState<SpecimenStageId>('ocr');
  const [isManuallyPaused, setIsManuallyPaused] = useState(false);
  const [isHoveredOrFocused, setIsHoveredOrFocused] = useState(false);
  const [isDocumentHidden, setIsDocumentHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hidden : false,
  );
  const [showAiPreview, setShowAiPreview] = useState(true);
  const [citationHighlighted, setCitationHighlighted] = useState(false);
  const [copilotMode, setCopilotMode] = useState<CopilotMode>('notebook');

  useEffect(() => {
    const handleVisibility = () => setIsDocumentHidden(document.hidden);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  const autoPlayPaused =
    isManuallyPaused || isHoveredOrFocused || isDocumentHidden || prefersReducedMotion;

  useEffect(() => {
    if (autoPlayPaused) return;
    const timer = window.setInterval(() => {
      setActiveStage((prev) => {
        if (prev === 'ocr') return 'editor';
        if (prev === 'editor') return 'copilot';
        return 'ocr';
      });
    }, 5200);
    return () => window.clearInterval(timer);
  }, [autoPlayPaused]);

  const handleSelectStage = (id: SpecimenStageId) => {
    setActiveStage(id);
    if (id !== 'copilot') {
      setCitationHighlighted(false);
    }
  };

  const handleSelectStageManual = (id: SpecimenStageId) => {
    setIsManuallyPaused(true);
    handleSelectStage(id);
  };

  const currentStage = STAGES.find((s) => s.id === activeStage) ?? STAGES[0];
  const activeTabId = `specimen-stage-tab-${activeStage}`;
  const activePanelId = `specimen-stage-panel-${activeStage}`;

  return (
    <div
      className="flex flex-col rounded-xl border border-border bg-card shadow overflow-hidden"
      onMouseEnter={() => setIsHoveredOrFocused(true)}
      onMouseLeave={() => setIsHoveredOrFocused(false)}
      onFocusCapture={() => setIsHoveredOrFocused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsHoveredOrFocused(false);
        }
      }}
    >
      {/* Top interactive stage bar */}
      <div className="flex items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2 border-b border-border bg-muted/40">
        <div
          role="tablist"
          aria-label="Explore how Noesis works"
          className="inline-flex min-w-0 max-w-full overflow-x-auto items-center gap-0.5 rounded-lg bg-muted p-1 border border-border/60"
        >
          {STAGES.map((stage) => {
            const isActive = stage.id === activeStage;
            return (
              <button
                key={stage.id}
                id={`specimen-stage-tab-${stage.id}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={`specimen-stage-panel-${stage.id}`}
                tabIndex={isActive ? 0 : -1}
                onKeyDown={(e) =>
                  handleTabKeyDown(e, STAGE_IDS, activeStage, handleSelectStageManual, 'specimen-stage')
                }
                onClick={() => handleSelectStageManual(stage.id)}
                className={`relative min-h-10 sm:min-h-8 px-2 sm:px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  isActive
                    ? 'bg-card text-foreground border border-border/70 shadow-2xs'
                    : 'border border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                <span>{stage.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground tabular-nums ml-auto">
          <div className="hidden xl:flex items-center gap-1.5 whitespace-nowrap">
            <span className="font-mono text-xs truncate max-w-[165px]">{currentStage.sourceName}</span>
            <span aria-hidden="true">·</span>
            <span>{currentStage.meta}</span>
          </div>

          {!prefersReducedMotion && (
            <button
              type="button"
              onClick={() => setIsManuallyPaused((prev) => !prev)}
              aria-pressed={isManuallyPaused}
              aria-label={isManuallyPaused ? 'Resume preview cycle' : 'Pause preview cycle'}
              title={isManuallyPaused ? 'Resume preview' : 'Pause preview'}
              className="inline-flex min-h-10 sm:min-h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {isManuallyPaused ? (
                <>
                  <Play className="w-3 h-3" aria-hidden="true" />
                  <span className="hidden sm:inline">Play</span>
                </>
              ) : (
                <>
                  <Pause className="w-3 h-3" aria-hidden="true" />
                  <span className="hidden sm:inline">Pause</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Specimen stage body — layout/style contained, expandable under 200% font zoom */}
      <div className="relative p-4 sm:min-h-[372px] flex flex-col justify-between overflow-visible [contain:layout_style]">
        {activeStage === 'ocr' && (
          <div
            key="ocr"
            id={activePanelId}
            role="tabpanel"
            aria-labelledby={activeTabId}
            className="flex-1 flex flex-col justify-between gap-3 sheet-settle"
          >
            <div className="grid grid-cols-1 sm:grid-cols-[0.92fr_1.08fr] gap-3 items-stretch flex-1 min-h-0">
              {/* Scanned source page specimen */}
              <div className="relative min-w-0 rounded-lg bg-muted/45 p-3 flex flex-col gap-2 overflow-hidden">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <FileText className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                    Page 2 · Scanned PDF
                  </span>
                  <span className="text-xs font-mono text-muted-foreground tabular-nums">2.4 MB</span>
                </div>

                {/* Pure-CSS GPU-composited OCR scan sweep constrained over the excerpt */}
                {!prefersReducedMotion && !isManuallyPaused && !isDocumentHidden && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none z-10 absolute inset-x-3 top-10 bottom-10 overflow-hidden"
                  >
                    <div className="h-full w-full specimen-ocr-sweep">
                      <div className="h-px w-full bg-primary/60 shadow-[0_0_8px_hsl(var(--primary)/0.45)]" />
                    </div>
                  </div>
                )}

                {/* Flat inset paper excerpt without a 3rd nested card border */}
                <div className="rounded-md bg-card/75 px-3 py-2 space-y-1.5">
                  <p className="font-serif text-xs italic text-muted-foreground">
                    § 4.2 Motive Power of Heat
                  </p>
                  <p className="font-serif text-sm leading-relaxed text-foreground/85">
                    For any reversible cycle between reservoirs at T<sub>h</sub> and T<sub>c</sub>:
                  </p>
                  <p className="font-mono text-xs text-primary bg-primary/10 rounded px-2 py-1 w-fit tabular-nums">
                    η<sub>max</sub> = 1 − T<sub>c</sub> / T<sub>h</sub>
                  </p>
                  <p className="text-xs text-muted-foreground italic">
                    Margin note: compare Clausius (1850) on irreversible loss.
                  </p>
                </div>

                <div className="mt-auto flex items-center justify-between text-xs text-muted-foreground pt-2 border-t border-border/70">
                  <span>OCR extracted</span>
                  <span className="font-medium text-primary">Ready in notes</span>
                </div>
              </div>

              {/* Extracted editable note */}
              <div className="min-w-0 rounded-lg bg-background/70 p-3 flex flex-col gap-2">
                <div className="space-y-1.5">
                  <p className="font-serif text-lg font-semibold leading-snug text-foreground">
                    Carnot Cycles &amp; Thermal Bounds
                  </p>
                  <p className="font-serif text-sm sm:text-base leading-relaxed text-foreground/90">
                    No heat engine operating between two reservoirs can exceed{' '}
                    <mark
                      data-highlight-color="yellow"
                      className="folio-highlight rounded px-1 py-0.5 text-inherit"
                    >
                      the reversible efficiency bound fixed solely by reservoir temperatures
                    </mark>
                    —regardless of working fluid.
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Key takeaway: raising T<sub>h</sub> or lowering sink temperature T<sub>c</sub> increases theoretical yield; friction keeps real engines below η<sub>max</sub>.
                  </p>
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs text-muted-foreground max-w-full">
                    <CheckCircle2 className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                    <span className="truncate">Source: Lecture_04_Thermo.pdf · p. 2</span>
                  </div>
                </div>

                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/70 text-xs text-muted-foreground">
                  <span>Auto-indexed for cited search</span>
                  <span className="font-mono text-foreground/80 tabular-nums">14 passages</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>Supports PDF, PNG, JPG &amp; WEBP up to 10 MB</span>
              <button
                type="button"
                onClick={() => handleSelectStageManual('editor')}
                className="inline-flex min-h-10 sm:min-h-7 items-center text-primary font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded px-1.5"
              >
                Next: Edit prose →
              </button>
            </div>
          </div>
        )}

        {activeStage === 'editor' && (
          <div
            key="editor"
            id={activePanelId}
            role="tabpanel"
            aria-labelledby={activeTabId}
            className="flex-1 flex flex-col justify-between gap-3 sheet-settle"
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-serif text-xl font-semibold text-foreground">
                  Entropy &amp; Irreversible Mixing
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setIsManuallyPaused(true);
                    setShowAiPreview((prev) => !prev);
                  }}
                  className="inline-flex min-h-10 sm:min-h-8 items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground hover:bg-secondary/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Sparkles className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                  {showAiPreview ? 'Hide AI edit slip' : 'Try inline summarize'}
                </button>
              </div>

              <p className="font-serif text-lg leading-relaxed text-foreground/90 max-w-[62ch]">
                When a partition separating two ideal gases is removed,{' '}
                <mark
                  data-highlight-color="mint"
                  className="folio-highlight rounded px-1 py-0.5 text-inherit"
                >
                  accessible microstates expand multiplicatively while total energy stays fixed
                </mark>
                , making spontaneous unmixing statistically impossible.
              </p>

              {showAiPreview && (
                <div className="rounded-lg border border-primary/35 bg-primary/5 p-3 space-y-1.5 preview-enter">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-primary inline-flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      Inline AI suggestion · Keep or discard
                    </span>
                    <span className="shrink-0 text-xs font-mono text-muted-foreground">Saved · Indexed</span>
                  </div>
                  <p className="text-xs text-foreground/90 leading-relaxed">
                    Summary: Removing the barrier multiplies microstates at constant energy, driving irreversible mixing.
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground pt-2 border-t border-border/70">
              <span>Serif, sans &amp; mono modes · 5 paper highlighters</span>
              <button
                type="button"
                onClick={() => handleSelectStageManual('copilot')}
                className="inline-flex min-h-10 sm:min-h-7 items-center text-primary font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded px-1.5"
              >
                Next: Ask Copilot →
              </button>
            </div>
          </div>
        )}

        {activeStage === 'copilot' && (
          <div
            key="copilot"
            id={activePanelId}
            role="tabpanel"
            aria-labelledby={activeTabId}
            className="flex-1 flex flex-col justify-between gap-3 sheet-settle"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Choose Copilot answer mode"
                className="inline-flex items-center gap-1 rounded-lg bg-muted p-0.5 border border-border/60"
              >
                <button
                  id="copilot-mode-tab-notebook"
                  type="button"
                  role="tab"
                  aria-selected={copilotMode === 'notebook'}
                  aria-controls="copilot-mode-panel"
                  tabIndex={copilotMode === 'notebook' ? 0 : -1}
                  onKeyDown={(e) =>
                    handleTabKeyDown(
                      e,
                      COPILOT_MODES,
                      copilotMode,
                      (mode) => {
                        setIsManuallyPaused(true);
                        setCopilotMode(mode);
                      },
                      'copilot-mode',
                    )
                  }
                  onClick={() => {
                    setIsManuallyPaused(true);
                    setCopilotMode('notebook');
                  }}
                  className={`inline-flex min-h-10 sm:min-h-7 items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    copilotMode === 'notebook'
                      ? 'bg-card text-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <BookOpen className="w-3 h-3 text-primary" aria-hidden="true" />
                  Notebook
                </button>
                <button
                  id="copilot-mode-tab-web"
                  type="button"
                  role="tab"
                  aria-selected={copilotMode === 'web'}
                  aria-controls="copilot-mode-panel"
                  tabIndex={copilotMode === 'web' ? 0 : -1}
                  onKeyDown={(e) =>
                    handleTabKeyDown(
                      e,
                      COPILOT_MODES,
                      copilotMode,
                      (mode) => {
                        setIsManuallyPaused(true);
                        setCopilotMode(mode);
                      },
                      'copilot-mode',
                    )
                  }
                  onClick={() => {
                    setIsManuallyPaused(true);
                    setCopilotMode('web');
                  }}
                  className={`inline-flex min-h-10 sm:min-h-7 items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    copilotMode === 'web'
                      ? 'bg-card text-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Globe className="w-3 h-3" aria-hidden="true" />
                  Web &amp; General
                </button>
              </div>

              <span className="text-xs font-mono text-muted-foreground">
                {copilotMode === 'notebook' ? 'Private · Local or own key' : 'General AI · Web context'}
              </span>
            </div>

            <div
              id="copilot-mode-panel"
              role="tabpanel"
              aria-labelledby={`copilot-mode-tab-${copilotMode}`}
              className="space-y-2.5 flex-1 flex flex-col justify-center"
            >
              <div className="self-end rounded-lg border border-border bg-muted/60 px-3 py-1.5 text-xs text-foreground">
                What limits a heat engine&apos;s maximum efficiency?
              </div>

              <div className="rounded-lg bg-muted/45 p-3 space-y-2">
                <p className="text-xs leading-relaxed text-foreground/90">
                  {copilotMode === 'notebook' ? (
                    'Per your lecture notes, efficiency cannot surpass the Carnot bound determined strictly by hot and cold reservoir temperatures—never the working fluid.'
                  ) : (
                    <>
                      In classical thermodynamics, Carnot efficiency η = 1 − T<sub>c</sub> / T<sub>h</sub> sets the
                      theoretical ceiling for any reversible engine operating between two heat reservoirs.
                    </>
                  )}
                </p>

                {copilotMode === 'notebook' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsManuallyPaused(true);
                        setCitationHighlighted((prev) => !prev);
                      }}
                      aria-expanded={citationHighlighted}
                      className={`inline-flex min-h-10 sm:min-h-7 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        citationHighlighted
                          ? 'border-primary bg-primary/15 text-primary'
                          : 'border-border bg-card text-muted-foreground hover:border-primary hover:text-foreground'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                      source: &ldquo;Carnot Cycles &amp; Thermal Bounds&rdquo;
                    </button>
                    <span className="text-xs text-muted-foreground">Click chip to inspect source</span>
                  </div>
                )}
              </div>

              {citationHighlighted && copilotMode === 'notebook' && (
                <div className="rounded-md border border-primary/40 bg-primary/10 px-3 py-2 font-serif text-xs text-foreground preview-enter">
                  Matched passage: &ldquo;…the reversible efficiency bound fixed solely by reservoir temperatures.&rdquo;
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground pt-2 border-t border-border/70">
              <span>Strictly grounded in Notebook mode</span>
              <button
                type="button"
                onClick={() => handleSelectStageManual('ocr')}
                className="inline-flex min-h-10 sm:min-h-7 items-center text-primary font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded px-1.5"
              >
                Replay flow →
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
