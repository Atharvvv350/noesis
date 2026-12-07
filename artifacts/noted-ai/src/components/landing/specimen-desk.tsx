import { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { handleTabKeyDown } from '@/components/landing/landing-primitives';

type NoteSpecimenId = 'field' | 'thermo' | 'material' | 'excerpts';

interface NoteSpecimen {
  id: NoteSpecimenId;
  listLabel: string;
  title: string;
  before: string;
  highlight: string;
  after: string;
  marginNote: string;
  question: string;
  replyLead: string;
  replyEmphasis: string;
  replyTail: string;
  sourceLabel: string;
}

const SPECIMEN_IDS: readonly NoteSpecimenId[] = ['field', 'thermo', 'material', 'excerpts'];

const SPECIMENS: readonly NoteSpecimen[] = [
  {
    id: 'field',
    listLabel: 'Field Readings.pdf',
    title: 'On Memory & Materiality',
    before: 'Across 18 summer transects, ',
    highlight: 'unshaded asphalt corridors retained 4.2°C higher nocturnal warmth than tree-canopied streets',
    after: ' even four hours after sunset.',
    marginNote: 'Margin note: double-check sensor readings in Appendix B before wrapping up the summary.',
    question: 'How much warmer did unshaded asphalt stay after sunset?',
    replyLead: 'Your notes record a ',
    replyEmphasis: '4.2°C',
    replyTail: ' temperature difference on unshaded asphalt four hours past sunset.',
    sourceLabel: 'source: "Field Readings.pdf"',
  },
  {
    id: 'thermo',
    listLabel: 'Lecture 04 Notes.pdf',
    title: 'Thermal Bounds — Lecture 04',
    before: 'For any closed cycle between two reservoirs, ',
    highlight: 'maximum efficiency depends strictly on the reservoir temperatures, never on the working fluid',
    after: ' inside the engine.',
    marginNote: 'Margin note: compare this ideal bound against real piston losses on page 7.',
    question: 'Does the working fluid change the maximum efficiency bound?',
    replyLead: 'No—your lecture notes state that maximum efficiency depends ',
    replyEmphasis: 'only on the reservoir temperatures',
    replyTail: '.',
    sourceLabel: 'source: "Lecture 04 Notes.pdf"',
  },
  {
    id: 'material',
    listLabel: 'Material Study Notes',
    title: 'Material Study Notes',
    before: 'When comparing paper stocks for long reading sessions, ',
    highlight: 'warm matte surfaces cut overhead glare without dulling dark ink contrast',
    after: ' across desk lighting.',
    marginNote: 'Margin note: keep line length comfortable so eyes track cleanly from line to line.',
    question: 'Why choose matte paper over glossy stock?',
    replyLead: 'Your study notes highlight that warm matte surfaces ',
    replyEmphasis: 'cut glare while preserving ink contrast',
    replyTail: '.',
    sourceLabel: 'source: "Material Study Notes"',
  },
  {
    id: 'excerpts',
    listLabel: 'Highlighted Excerpts',
    title: 'Highlighted Excerpts',
    before: 'Before finishing a draft, ',
    highlight: 'every factual claim should trace back to an exact page or saved excerpt',
    after: ' rather than memory alone.',
    marginNote: 'Margin note: verify page numbers on both imported PDFs.',
    question: 'What is the rule for factual claims in drafts?',
    replyLead: 'Your excerpts require every factual claim to ',
    replyEmphasis: 'trace back to a saved page or excerpt',
    replyTail: '.',
    sourceLabel: 'source: "Highlighted Excerpts"',
  },
];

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
  const [activeId, setActiveId] = useState<NoteSpecimenId>('field');
  const [turnPhase, setTurnPhase] = useState<'idle' | 'out' | 'in'>('idle');
  const [citationLit, setCitationLit] = useState(false);
  const [sweepKey, setSweepKey] = useState(0);
  const timersRef = useRef<number[]>([]);

  const clearTurnTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  useEffect(() => () => clearTurnTimers(), []);

  const selectNote = (nextId: NoteSpecimenId) => {
    if (nextId === activeId) return;
    clearTurnTimers();
    setCitationLit(false);

    if (prefersReducedMotion) {
      setActiveId(nextId);
      setSweepKey((k) => k + 1);
      return;
    }

    setTurnPhase('out');
    const outTimer = window.setTimeout(() => {
      setActiveId(nextId);
      setSweepKey((k) => k + 1);
      setTurnPhase('in');
      const inTimer = window.setTimeout(() => {
        setTurnPhase('idle');
      }, 310);
      timersRef.current.push(inTimer);
    }, 150);
    timersRef.current.push(outTimer);
  };

  const handleTurnNext = () => {
    const idx = SPECIMEN_IDS.indexOf(activeId);
    const nextId = SPECIMEN_IDS[(idx + 1) % SPECIMEN_IDS.length];
    selectNote(nextId);
  };

  const current = SPECIMENS.find((item) => item.id === activeId) ?? SPECIMENS[0];
  const isTurning = turnPhase !== 'idle';

  return (
    <div className="grid grid-cols-1 md:grid-cols-[178px_minmax(0,1fr)_228px] xl:grid-cols-[194px_minmax(0,1fr)_248px] h-full bg-[var(--l-card)] text-[var(--l-ink)]">
      {/* Left column: Notes & PDFs */}
      <div className="bg-[var(--l-sidebar)] border-b md:border-b-0 md:border-r border-[var(--l-inner-border)] px-3.5 py-4 flex flex-col gap-3">
        <div className="flex items-center justify-between px-1 text-[11px] font-semibold text-[var(--l-muted)]">
          <span>Notes &amp; PDFs</span>
          <span className="font-mono text-[10px] tabular-nums">4 items</span>
        </div>

        <div
          role="tablist"
          aria-label="Sample notebook pages"
          className="grid grid-cols-2 md:grid-cols-1 gap-1"
        >
          {SPECIMENS.map((item) => {
            const isActive = item.id === activeId;
            return (
              <button
                key={item.id}
                id={`specimen-note-tab-${item.id}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls="specimen-editor-panel"
                tabIndex={isActive ? 0 : -1}
                onKeyDown={(e) =>
                  handleTabKeyDown(e, SPECIMEN_IDS, activeId, selectNote, 'specimen-note')
                }
                onClick={() => selectNote(item.id)}
                className={`group w-full text-left rounded-[5px] px-2.5 py-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--l-accent)] ${
                  isActive
                    ? 'bg-[var(--l-active-item)] text-[var(--l-ink)] font-medium'
                    : 'text-[var(--l-muted)] hover:bg-[var(--l-active-item)]/60 hover:text-[var(--l-ink)]'
                }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0 transition-transform duration-150 ease-out group-hover:translate-x-0.5 motion-reduce:transform-none">
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors ${
                      isActive ? 'bg-[var(--l-accent)]' : 'bg-transparent'
                    }`}
                  />
                  <span className="truncate">{item.listLabel}</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="hidden md:block mt-auto rounded-[5px] border border-dashed border-[var(--l-border)] px-2.5 py-2.5 text-center text-[11px] leading-snug text-[var(--l-muted)]">
          Drop a PDF or photo to turn it into notes
        </div>
      </div>

      {/* Center column: Turning Folio Editor */}
      <div
        className={`relative bg-[var(--l-card)] px-5 sm:px-7 py-4 sm:py-5 flex flex-col gap-3 overflow-hidden folio-page-stage ${
          isTurning ? 'folio-turning' : ''
        }`}
      >
        <div className="folio-crease-shadow" aria-hidden="true" />

        <div className="flex items-center justify-between border-b border-[var(--l-inner-border)] pb-2.5 text-[11.5px] text-[var(--l-muted)]">
          <div className="flex items-center gap-3.5 font-medium select-none" aria-hidden="true">
            <span>B</span>
            <span className="italic">I</span>
            <span className="underline">U</span>
            <span>H1</span>
            <span>Quote</span>
          </div>
          <span className="font-mono text-[10.5px] text-[var(--l-accent)]">Saved</span>
        </div>

        <div
          id="specimen-editor-panel"
          role="tabpanel"
          aria-labelledby={`specimen-note-tab-${activeId}`}
          className={`flex-1 flex flex-col folio-page-leaf ${
            turnPhase === 'out'
              ? 'folio-page-turning-out'
              : turnPhase === 'in'
                ? 'folio-page-turning-in'
                : ''
          }`}
        >
          <h3 className="mt-1.5 mb-2 font-serif text-[23px] sm:text-[25px] font-semibold leading-tight tracking-[-0.015em] text-[var(--l-ink)]">
            {current.title}
          </h3>
          <p className="font-serif text-[16px] sm:text-[16.5px] leading-[1.68] text-[var(--l-ink)]/95">
            {current.before}
            <span
              key={`hl-${activeId}-${sweepKey}`}
              className={`inline px-1 py-0.5 rounded-[3px] transition-colors duration-150 folio-cite-sweep ${
                citationLit ? 'is-lit' : ''
              }`}
            >
              {current.highlight}
            </span>
            {current.after}
          </p>
          <p className="mt-2.5 font-serif text-[15.5px] sm:text-[16px] leading-[1.66] text-[var(--l-muted)]">
            {current.marginNote}
          </p>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="button"
            onClick={handleTurnNext}
            className="inline-flex min-h-9 sm:min-h-8 items-center gap-1.5 rounded-[5px] border border-[var(--l-inner-border)] bg-[var(--l-rail)] px-2.5 py-1 text-[11px] font-medium text-[var(--l-muted)] transition-colors hover:border-[var(--l-accent)] hover:bg-[var(--l-cite-bg)] hover:text-[var(--l-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--l-accent)]"
          >
            <span>Turn to next page</span>
            <ArrowRight className="w-3 h-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Right column: Notebook Assistant */}
      <div className="bg-[var(--l-sidebar)] border-t md:border-t-0 md:border-l border-[var(--l-inner-border)] px-3.5 sm:px-4 py-4 flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[var(--l-ink)]">Notebook Assistant</span>
          <span className="rounded-full border border-[var(--l-inner-border)] bg-[var(--l-card)] px-2 py-0.5 text-[10px] text-[var(--l-muted)]">
            Your notes
          </span>
        </div>

        <div
          className={`flex flex-col gap-2.5 flex-1 transition-opacity duration-150 ${
            turnPhase === 'out' ? 'opacity-25' : 'opacity-100'
          }`}
        >
          <div className="self-end max-w-[92%] rounded-[6px] bg-[var(--l-active-item)] px-2.5 py-2 text-xs leading-[1.45] text-[var(--l-ink)]">
            {current.question}
          </div>

          <div className="rounded-[6px] border border-[var(--l-inner-border)] bg-[var(--l-card)] p-2.5 sm:p-3 flex flex-col gap-2 text-xs leading-[1.5] text-[var(--l-ink)]">
            <span className="text-[10.5px] font-semibold text-[var(--l-muted)]">
              From your notebook
            </span>
            <p>
              {current.replyLead}
              <strong className="font-semibold">{current.replyEmphasis}</strong>
              {current.replyTail}
            </p>
            <button
              type="button"
              onMouseEnter={() => setCitationLit(true)}
              onMouseLeave={() => setCitationLit(false)}
              onFocus={() => setCitationLit(true)}
              onBlur={() => setCitationLit(false)}
              onClick={() => setCitationLit((prev) => !prev)}
              aria-pressed={citationLit}
              className={`inline-flex w-fit items-center rounded-full border px-2.5 py-1 text-[10.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--l-accent)] ${
                citationLit
                  ? 'border-[var(--l-accent)] bg-[var(--l-cite-bg)] text-[var(--l-cite-text)]'
                  : 'border-[var(--l-cite-border)] bg-[var(--l-cite-bg)] text-[var(--l-cite-text)] hover:border-[var(--l-accent)]'
              }`}
            >
              {current.sourceLabel}
            </button>
          </div>
        </div>

        <div
          aria-hidden="true"
          className="mt-auto rounded-[6px] border border-[var(--l-inner-border)] bg-[var(--l-card)] px-2.5 py-2 text-[11.5px] text-[var(--l-muted)] flex items-center justify-between"
        >
          <span>Ask your notes...</span>
          <span className="font-semibold text-[var(--l-accent)]">&rarr;</span>
        </div>
      </div>
    </div>
  );
}
