/**
 * Decorative archival desk-mat wallpaper for the landing stage.
 * Layers the 22px study dot-grid with mathematically aligned 110px fiducial
 * intersections, folio press-sheet crop marks, and fine copperplate-style
 * geometric engravings around the periphery.
 */
export function DeskWallpaper() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-0 overflow-hidden"
    >
      {/* Warm desk-lamp illumination & subtle edge depth */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: [
            'radial-gradient(ellipse 62% 54% at 24% 28%, hsl(var(--primary) / 0.08), transparent 70%)',
            'radial-gradient(ellipse 52% 48% at 84% 76%, hsl(var(--accent) / 0.06), transparent 72%)',
            'radial-gradient(ellipse 95% 88% at 50% 48%, transparent 55%, hsl(var(--foreground) / 0.04) 100%)',
          ].join(', '),
        }}
      />

      {/* Base 22px dotted study-desk matrix */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: 'radial-gradient(hsl(var(--border) / 0.72) 1px, transparent 1px)',
          backgroundSize: '22px 22px',
        }}
      />

      {/* 110px (5x5 dot) fiducial crosshairs aligned exactly on dot centers (11px, 11px) */}
      <svg className="absolute inset-0 w-full h-full text-primary/[0.22] dark:text-primary/[0.26]">
        <defs>
          <pattern id="noesis-desk-fiducials" width="110" height="110" patternUnits="userSpaceOnUse">
            <path
              d="M11 7.5V14.5M7.5 11H14.5"
              stroke="currentColor"
              strokeWidth="0.9"
              strokeLinecap="round"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#noesis-desk-fiducials)" />
      </svg>

      {/* Engraved peripheral geometry (Archival compass & Carnot/folio construction lines) */}
      <svg
        className="hidden lg:block absolute -left-24 -bottom-28 w-[520px] h-[520px] text-primary/[0.11] dark:text-primary/[0.16]"
        viewBox="0 0 520 520"
        fill="none"
      >
        <circle cx="240" cy="280" r="196" stroke="currentColor" strokeWidth="1" />
        <circle
          cx="240"
          cy="280"
          r="152"
          stroke="currentColor"
          strokeWidth="0.9"
          strokeDasharray="4 6"
        />
        <circle cx="240" cy="280" r="96" stroke="currentColor" strokeWidth="0.85" />
        <line x1="20" y1="280" x2="468" y2="280" stroke="currentColor" strokeWidth="0.8" />
        <line x1="240" y1="52" x2="240" y2="500" stroke="currentColor" strokeWidth="0.8" />
        <line
          x1="88"
          y1="432"
          x2="412"
          y2="108"
          stroke="currentColor"
          strokeWidth="0.8"
          strokeDasharray="3 5"
        />
        <path
          d="M240 84 A196 196 0 0 1 436 280"
          stroke="hsl(var(--accent))"
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />
        <circle cx="378.6" cy="141.4" r="3.5" fill="hsl(var(--accent))" fillOpacity="0.45" />
        <circle cx="240" cy="280" r="2.5" fill="currentColor" />
      </svg>

      <svg
        className="hidden lg:block absolute -right-20 -top-24 w-[440px] h-[440px] text-primary/[0.1] dark:text-primary/[0.15]"
        viewBox="0 0 440 440"
        fill="none"
      >
        <circle
          cx="236"
          cy="204"
          r="172"
          stroke="currentColor"
          strokeWidth="0.95"
          strokeDasharray="5 5"
        />
        <circle cx="236" cy="204" r="118" stroke="currentColor" strokeWidth="0.85" />
        <polygon
          points="236,52 368,280 104,280"
          stroke="currentColor"
          strokeWidth="0.8"
          strokeOpacity="0.7"
        />
        <line x1="48" y1="204" x2="420" y2="204" stroke="currentColor" strokeWidth="0.75" />
        <circle cx="236" cy="52" r="3" fill="hsl(var(--accent))" fillOpacity="0.4" />
      </svg>

      {/* Subtle archival press-sheet margin lines & corner registration ticks on wide screens above footer */}
      <div className="hidden xl:block absolute inset-x-4 top-4 bottom-14 rounded-sm border border-border/35">
        <span className="absolute -top-px -left-px w-3.5 h-3.5 border-t border-l border-primary/45" />
        <span className="absolute -top-px -right-px w-3.5 h-3.5 border-t border-r border-primary/45" />
        <span className="absolute -bottom-px -left-px w-3.5 h-3.5 border-b border-l border-primary/45" />
        <span className="absolute -bottom-px -right-px w-3.5 h-3.5 border-b border-r border-primary/45" />
      </div>
    </div>
  );
}
