import { memo, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { Note } from '@workspace/api-client-react';
import type { OcrCapability } from '@/lib/ocr-capability';
import { normalizeSearchText } from '@/lib/resilience';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  ImageIcon,
  ImageOff,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

export interface UploadedOcrFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  previewUrl?: string;
  status: 'extracting' | 'success' | 'error';
  noteId?: string | null;
  errorMessage?: string;
  canRetry?: boolean;
}

interface NotesSidebarProps {
  notes: Note[];
  selectedNoteId: string | null;
  isCreatingNote: boolean;
  isDeletingNote: boolean;
  isProcessingUpload: boolean;
  uploadProgress?: { current: number; total: number } | null;
  isMobileSheet?: boolean;
  ocrCapability?: OcrCapability;
  uploadedOcrFiles: UploadedOcrFile[];
  searchInputRef?: RefObject<HTMLInputElement | null>;
  onCreateNote: () => void;
  onSelectNote: (noteId: string) => void;
  onDeleteNote: (noteId: string) => void;
  onUploadFiles: (files: FileList | null) => void;
  onRetryOcrFile: (fileId: string) => void;
  onRemoveOcrFile: (fileId: string) => void;
  onClearOcrFiles: () => void;
  onSwitchToAutoEngine?: () => void;
  onOpenSettings?: () => void;
}

function stripHtml(text: string) {
  return text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export const NotesSidebar = memo(function NotesSidebar({
  notes,
  selectedNoteId,
  isCreatingNote,
  isDeletingNote,
  isProcessingUpload,
  uploadProgress,
  isMobileSheet = false,
  ocrCapability,
  uploadedOcrFiles,
  searchInputRef,
  onCreateNote,
  onSelectNote,
  onDeleteNote,
  onUploadFiles,
  onRetryOcrFile,
  onRemoveOcrFile,
  onClearOcrFiles,
  onSwitchToAutoEngine,
  onOpenSettings,
}: NotesSidebarProps) {
  const ocrSupported = ocrCapability?.supported ?? true;
  const ocrSupportsPdf = ocrCapability?.supportsPdf ?? true;
  const [isDragging, setIsDragging] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sourcesExpanded, setSourcesExpanded] = useState(false);
  const [confirmClearOcr, setConfirmClearOcr] = useState(false);
  const prevUploadCountRef = useRef(uploadedOcrFiles.length);

  const existingNoteIds = useMemo(() => new Set(notes.map((n) => n.id)), [notes]);
  const ocrNoteIds = useMemo(
    () =>
      new Set(
        uploadedOcrFiles
          .filter((item) => item.status === 'success' && item.noteId)
          .map((item) => item.noteId!),
      ),
    [uploadedOcrFiles],
  );

  // Auto-open OCR Imports once when a new upload begins or errors, while still allowing collapse anytime
  useEffect(() => {
    if (uploadedOcrFiles.length > prevUploadCountRef.current || isProcessingUpload) {
      setSourcesExpanded(true);
    }
    prevUploadCountRef.current = uploadedOcrFiles.length;
  }, [uploadedOcrFiles.length, isProcessingUpload]);

  // Clear dragging highlight if window loses focus or drop finishes outside
  useEffect(() => {
    const clearDragging = () => setIsDragging(false);
    window.addEventListener('blur', clearDragging);
    window.addEventListener('drop', clearDragging);
    return () => {
      window.removeEventListener('blur', clearDragging);
      window.removeEventListener('drop', clearDragging);
    };
  }, []);

  const noteSnippets = useMemo(() => {
    const map = new Map<string, string>();
    for (const note of notes) {
      map.set(note.id, stripHtml(note.content || note.plain_text || 'Empty note'));
    }
    return map;
  }, [notes]);

  const filteredNotes = useMemo(() => {
    const query = normalizeSearchText(searchQuery);
    if (!query) return notes;
    return notes.filter((note) => {
      const titleMatch = normalizeSearchText(note.title).includes(query);
      const snippet = noteSnippets.get(note.id) ?? '';
      const bodyMatch = normalizeSearchText(snippet).includes(query);
      return titleMatch || bodyMatch;
    });
  }, [notes, noteSnippets, searchQuery]);

  return (
    <aside
      aria-label="Notes and sources"
      className="flex h-full min-h-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground"
    >
      <div className="border-b border-sidebar-border p-3.5 space-y-2.5">
        <div className={`flex items-center justify-between gap-2 ${isMobileSheet ? 'pr-12' : ''}`}>
          <h2 className="text-sm font-semibold tracking-tight">Notes &amp; Sources</h2>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={onCreateNote}
            disabled={isCreatingNote}
            aria-label="Create new note"
            title="Create new note"
            className="h-11 w-11 lg:h-9 lg:w-9"
          >
            {isCreatingNote ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Plus className="h-4 w-4" aria-hidden="true" />
            )}
          </Button>
        </div>

        {/* Search notes */}
        <div className="relative">
          <Search
            className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search notes..."
            aria-label="Search notes"
            className="h-10 md:h-9 ps-8 pe-9 text-base md:text-sm bg-background"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear note search"
              className="absolute end-1 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 md:h-7 md:w-7 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Compact keyboard-accessible OCR drop bar (disabled when local model lacks vision) */}
        {!ocrSupported ? (
          <div
            role="status"
            aria-disabled="true"
            title={ocrCapability?.disabledReason ?? undefined}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => e.preventDefault()}
            className="rounded-lg border border-dashed border-border/75 bg-muted/45 px-3 py-2.5 text-xs text-muted-foreground space-y-1.5"
          >
            <div className="flex items-start gap-2">
              <ImageOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-medium leading-snug text-foreground/85 break-words">
                  Document/image upload not supported by the model
                </p>
                {ocrCapability?.shortReason && (
                  <p className="text-[11px] leading-snug text-muted-foreground break-words">
                    {ocrCapability.shortReason}
                  </p>
                )}
                {(onSwitchToAutoEngine || onOpenSettings) && (
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5">
                    {onSwitchToAutoEngine && (
                      <button
                        type="button"
                        onClick={onSwitchToAutoEngine}
                        className="-ms-1 inline-flex min-h-7 items-center rounded px-1 text-[11px] font-medium text-primary underline hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Switch to Auto
                      </button>
                    )}
                    {onOpenSettings && (
                      <button
                        type="button"
                        onClick={onOpenSettings}
                        className="inline-flex min-h-7 items-center rounded px-1 text-[11px] font-medium text-muted-foreground underline hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Model settings
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setIsDragging(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (!isProcessingUpload && e.dataTransfer.files?.length) {
                onUploadFiles(e.dataTransfer.files);
              }
            }}
            className={`flex items-center justify-between gap-2 rounded-lg border border-dashed px-3 transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 ${
              isProcessingUpload ? 'cursor-not-allowed opacity-60 py-2' : 'cursor-pointer'
            } ${
              isDragging
                ? 'border-primary bg-primary/10 py-5 text-foreground'
                : 'border-input/80 bg-background/60 py-2 text-muted-foreground hover:bg-background hover:text-foreground'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0 text-xs font-medium text-foreground">
              {isProcessingUpload ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" aria-hidden="true" />
              ) : (
                <Upload className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
              )}
              <span className="truncate">
                {isProcessingUpload
                  ? uploadProgress && uploadProgress.total > 1
                    ? `Extracting ${uploadProgress.current} of ${uploadProgress.total}...`
                    : 'Extracting text...'
                  : isDragging
                    ? ocrSupportsPdf
                      ? 'Drop PDF or image to extract'
                      : 'Drop image to extract'
                    : ocrSupportsPdf
                      ? 'Import PDF / Image'
                      : 'Import Image'}
              </span>
            </span>
            <span id="ocr-upload-hint" className="sr-only">
              {ocrSupportsPdf
                ? 'Supports PDF, PNG, JPG, or WEBP up to 10 MB'
                : 'Supports PNG, JPG, or WEBP images up to 10 MB'}
            </span>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">≤10 MB</span>
            <input
              type="file"
              multiple
              accept={
                ocrSupportsPdf
                  ? 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp,.pdf,application/pdf'
                  : 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp'
              }
              className="sr-only"
              aria-label={
                ocrSupportsPdf
                  ? 'Import PDF or Image for OCR extraction'
                  : 'Import Image for OCR extraction'
              }
              aria-describedby="ocr-upload-hint"
              onChange={(event) => {
                onUploadFiles(event.target.files);
                event.currentTarget.value = '';
              }}
              disabled={isProcessingUpload}
            />
          </label>
        )}

        {/* Collapsible OCR queue (freely collapsible even if errors exist) */}
        {uploadedOcrFiles.length > 0 && (
          <div className="pt-0.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={sourcesExpanded}
                aria-controls="ocr-imports-list"
                onClick={() => setSourcesExpanded((prev) => !prev)}
                className="inline-flex min-h-8 items-center gap-1 rounded px-1 text-xs font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {sourcesExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span className="tabular-nums">OCR Imports ({uploadedOcrFiles.length})</span>
              </button>

              {confirmClearOcr ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isProcessingUpload}
                    onClick={() => {
                      setConfirmClearOcr(false);
                      onClearOcrFiles();
                    }}
                    className="min-h-8 rounded px-2 text-xs font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Confirm clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearOcr(false)}
                    className="min-h-8 rounded px-1.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isProcessingUpload}
                  onClick={() => setConfirmClearOcr(true)}
                  className="min-h-8 rounded px-1.5 text-xs text-muted-foreground hover:text-foreground underline disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Clear all
                </button>
              )}
            </div>

            {sourcesExpanded && (
              <div id="ocr-imports-list" className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {uploadedOcrFiles.map((item) => {
                  const isPdf =
                    item.mimeType === 'application/pdf' || item.name.toLowerCase().endsWith('.pdf');
                  const noteExists = !!item.noteId && existingNoteIds.has(item.noteId);

                  return (
                    <div
                      key={item.id}
                      className="rounded-lg border border-border bg-background p-2 text-xs shadow-2xs space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {item.previewUrl && !isPdf ? (
                            <img
                              src={item.previewUrl}
                              alt={item.name}
                              loading="lazy"
                              decoding="async"
                              className="h-8 w-8 shrink-0 rounded object-cover border"
                            />
                          ) : (
                            <div className="h-8 w-8 shrink-0 rounded border bg-muted/50 flex items-center justify-center text-muted-foreground">
                              {isPdf ? (
                                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium text-foreground">{item.name}</p>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              {item.status === 'extracting' && (
                                <span className="flex items-center gap-1 text-primary">
                                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                  Extracting...
                                </span>
                              )}
                              {item.status === 'success' && (
                                <span className="flex items-center gap-1 text-[hsl(var(--status-success))]">
                                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                  Extracted
                                </span>
                              )}
                              {item.status === 'error' && (
                                <span className="flex items-center gap-1 text-destructive">
                                  <AlertCircle className="h-3 w-3" aria-hidden="true" />
                                  Failed
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                          onClick={() => onRemoveOcrFile(item.id)}
                          aria-label={`Remove ${item.name} from import list`}
                          title="Remove from list"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>

                      {item.status === 'success' && item.noteId && (
                        <div className="flex items-center justify-end">
                          {noteExists ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              className="h-7 px-2.5 text-xs"
                              onClick={() => onSelectNote(item.noteId!)}
                            >
                              Open extracted note
                            </Button>
                          ) : (
                            <span className="rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                              Note deleted
                            </span>
                          )}
                        </div>
                      )}

                      {item.status === 'error' && (
                        <div className="space-y-1">
                          {item.errorMessage && (
                            <p className="text-xs leading-snug text-destructive break-words">
                              {item.errorMessage}
                            </p>
                          )}
                          {item.canRetry ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-xs gap-1"
                              onClick={() => onRetryOcrFile(item.id)}
                              disabled={isProcessingUpload || !ocrSupported}
                              title={!ocrSupported ? ocrCapability?.disabledReason ?? undefined : undefined}
                            >
                              <RotateCcw className="h-3 w-3" aria-hidden="true" />
                              Retry
                            </Button>
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              Re-drop file above to retry.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <ScrollArea className="flex-1 min-h-0">
        <div className="p-3">
          {notes.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
              No notes yet. Create one or import a PDF/image above.
            </div>
          ) : filteredNotes.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground space-y-2">
              <p>No notes match &ldquo;{searchQuery}&rdquo;.</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSearchQuery('')}
              >
                Clear filter
              </Button>
            </div>
          ) : (
            <ul className="space-y-1" aria-label="Notebook notes">
              {filteredNotes.map((note) => {
                const active = note.id === selectedNoteId;
                const isOcrNote = ocrNoteIds.has(note.id);
                return (
                  <li
                    key={note.id}
                    className={`group flex items-start gap-1 rounded-lg border transition [content-visibility:auto] [contain-intrinsic-size:auto_68px] ${
                      active
                        ? 'border-border bg-background shadow-2xs'
                        : 'border-transparent hover:bg-background/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectNote(note.id)}
                      aria-current={active ? 'true' : undefined}
                      className="min-w-0 flex-1 rounded-l-lg px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p dir="auto" className="truncate text-sm font-medium text-foreground">
                          {note.title.trim() || 'Untitled Note'}
                        </p>
                        {isOcrNote && (
                          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                            OCR
                          </span>
                        )}
                        {!note.is_embedded && (note.plain_text ?? '').trim().length > 0 && (
                          <span
                            title="Not yet synced for Copilot citations"
                            aria-label="Not synced with Copilot"
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                          />
                        )}
                      </div>
                      <p dir="auto" className="mt-1 line-clamp-2 break-words text-xs text-muted-foreground">
                        {noteSnippets.get(note.id) ?? 'Empty note'}
                      </p>
                    </button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      disabled={isDeletingNote}
                      aria-label={`Delete ${note.title.trim() || 'Untitled Note'}`}
                      title={`Delete ${note.title.trim() || 'Untitled Note'}`}
                      className="mt-1.5 mr-1.5 h-11 w-11 lg:h-8 lg:w-8 shrink-0 text-muted-foreground opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 lg:focus-visible:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity duration-150 hover:bg-destructive/10 hover:text-destructive focus-visible:bg-destructive/10 focus-visible:text-destructive"
                      onClick={() => onDeleteNote(note.id)}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </ScrollArea>
    </aside>
  );
});
