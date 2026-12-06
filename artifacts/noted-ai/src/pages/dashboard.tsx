import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import {
  useListNotebooks,
  getListNotebooksQueryKey,
  useCreateNotebook,
  useDeleteNotebook,
  useUpdateNotebook,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { applyThemePreference, getThemePreference } from '@/lib/preferences';
import { formatCount, formatRelativeTimeSafe, normalizeSearchText } from '@/lib/resilience';
import { NoesisMark } from '@/components/landing/landing-primitives';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Card, CardHeader, CardDescription, CardContent } from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/empty-state';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  FileText,
  LayoutGrid,
  List,
  Loader2,
  LogOut,
  Moon,
  MoreHorizontal,
  PencilLine,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

type ViewMode = 'grid' | 'list';
const VIEW_MODE_STORAGE_KEY = 'noesis_dashboard_view';

function getStoredViewMode(): ViewMode {
  if (typeof window === 'undefined') return 'grid';
  return window.localStorage.getItem(VIEW_MODE_STORAGE_KEY) === 'list' ? 'list' : 'grid';
}

function resolveIsDark(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

export default function Dashboard() {
  const queryClient = useQueryClient();
  const { data: notebooks, isLoading, isError, error, refetch } = useListNotebooks();
  const createNotebook = useCreateNotebook();
  const deleteNotebook = useDeleteNotebook();
  const updateNotebook = useUpdateNotebook();

  const [user, setUser] = useState<{ email?: string } | null>(null);
  const [isDark, setIsDark] = useState<boolean>(() => resolveIsDark());
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [notebookToDelete, setNotebookToDelete] = useState<string | null>(null);
  const [notebookToEdit, setNotebookToEdit] = useState<{
    id: string;
    title: string;
    description?: string | null;
  } | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'updated' | 'title'>('updated');
  const [viewMode, setViewMode] = useState<ViewMode>(() => getStoredViewMode());
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    setIsDark(resolveIsDark());
    const observer = new MutationObserver(() => setIsDark(resolveIsDark()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => setUser(user));
  }, []);

  const handleToggleTheme = () => {
    const currentPref = getThemePreference();
    const currentlyDark =
      currentPref === 'dark' || (currentPref === 'system' && resolveIsDark());
    const next = currentlyDark ? 'light' : 'dark';
    applyThemePreference(next);
    setIsDark(next === 'dark');
  };

  const handleSetViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
    }
  };

  const totalNoteCount = useMemo(() => {
    return (notebooks ?? []).reduce((sum, nb) => sum + (nb.note_count ?? 0), 0);
  }, [notebooks]);

  const filteredNotebooks = useMemo(() => {
    const list = [...(notebooks ?? [])];
    const normalized = normalizeSearchText(searchQuery);
    const filtered = normalized
      ? list.filter(
          (nb) =>
            normalizeSearchText(nb.title).includes(normalized) ||
            normalizeSearchText(nb.description ?? '').includes(normalized),
        )
      : list;

    filtered.sort((a, b) => {
      if (sortBy === 'title') {
        return a.title.localeCompare(b.title);
      }
      return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
    });
    return filtered;
  }, [notebooks, searchQuery, sortBy]);

  const showFeaturedFolio =
    searchQuery.trim().length === 0 &&
    sortBy === 'updated' &&
    viewMode === 'grid' &&
    filteredNotebooks.length >= 2;

  const featuredNotebook = showFeaturedFolio ? filteredNotebooks[0] : null;
  const gridNotebooks = showFeaturedFolio ? filteredNotebooks.slice(1) : filteredNotebooks;

  const prefetchNotebook = () => {
    void import('@/pages/notebook');
  };

  const openEditDialogFor = (notebook: {
    id: string;
    title: string;
    description?: string | null;
  }) => {
    setNotebookToEdit(notebook);
    setEditTitle(notebook.title);
    setEditDescription(notebook.description ?? '');
    setShowEditDialog(true);
  };

  const openDeleteDialogFor = (id: string) => {
    setNotebookToDelete(id);
    setShowDeleteDialog(true);
  };

  const handleCreateNotebook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (createNotebook.isPending) return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      toast.error('Please enter a notebook title.');
      return;
    }

    createNotebook.mutate(
      { data: { title: trimmedTitle, description: description.trim() || undefined } },
      {
        onSuccess: () => {
          toast.success('Notebook created');
          queryClient.invalidateQueries({ queryKey: getListNotebooksQueryKey() });
          setShowCreateDialog(false);
          setTitle('');
          setDescription('');
        },
        onError: (err) => {
          toast.error(err.message || 'Failed to create notebook');
        },
      },
    );
  };

  const handleDeleteNotebook = () => {
    if (!notebookToDelete || deleteNotebook.isPending) return;

    deleteNotebook.mutate(
      { notebookId: notebookToDelete },
      {
        onSuccess: () => {
          toast.success('Notebook deleted');
          queryClient.invalidateQueries({ queryKey: getListNotebooksQueryKey() });
          setShowDeleteDialog(false);
          setNotebookToDelete(null);
        },
        onError: (err) => {
          toast.error(err.message || 'Failed to delete notebook');
        },
      },
    );
  };

  const handleEditNotebook = (e: React.FormEvent) => {
    e.preventDefault();
    if (!notebookToEdit || updateNotebook.isPending) return;
    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle) {
      toast.error('Notebook title cannot be empty.');
      return;
    }

    updateNotebook.mutate(
      {
        notebookId: notebookToEdit.id,
        data: {
          title: trimmedTitle,
          description: editDescription.trim() ? editDescription.trim() : null,
        },
      },
      {
        onSuccess: () => {
          toast.success('Notebook updated');
          queryClient.invalidateQueries({ queryKey: getListNotebooksQueryKey() });
          setShowEditDialog(false);
          setNotebookToEdit(null);
        },
        onError: (err) => {
          toast.error(err.message || 'Failed to update notebook');
        },
      },
    );
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    window.location.href = '/login';
  };

  if (isLoading) {
    return (
      <div
        role="status"
        aria-label="Loading notebooks"
        className="h-[100dvh] flex flex-col bg-background"
      >
        <header className="border-b border-border/80 bg-card/90 backdrop-blur-sm">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between">
            <Skeleton className="h-7 w-28" />
            <div className="flex items-center gap-2.5">
              <Skeleton className="h-9 w-9 rounded-md" />
              <Skeleton className="h-9 w-9 rounded-md" />
              <Skeleton className="h-9 w-9 rounded-full" />
            </div>
          </div>
        </header>
        <main className="flex-1 px-4 sm:px-6 py-8">
          <div className="max-w-7xl mx-auto space-y-7">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-2">
                <Skeleton className="h-9 w-52" />
                <Skeleton className="h-4 w-72" />
              </div>
              <Skeleton className="h-10 w-36 rounded-md" />
            </div>
            <Skeleton className="h-40 rounded-xl" />
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              <Skeleton className="h-48 rounded-xl" />
              <Skeleton className="h-48 rounded-xl" />
              <Skeleton className="h-48 rounded-xl" />
            </div>
          </div>
        </main>
        <span className="sr-only">Loading notebooks...</span>
      </div>
    );
  }

  if (isError) {
    const errMsg =
      error instanceof Error ? error.message : 'Unable to reach your notebooks right now.';
    return (
      <main className="min-h-[100dvh] flex items-center justify-center bg-background px-6">
        <Card className="w-full max-w-md border-border shadow-sm">
          <CardHeader>
            <h1 className="font-serif text-2xl font-semibold leading-none tracking-tight">
              Could not load notebooks
            </h1>
            <CardDescription>{errMsg}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button type="button" onClick={() => void refetch()} className="gap-1.5">
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Retry
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  const notebookPendingDeletion = notebookToDelete
    ? notebooks?.find((n) => n.id === notebookToDelete) ?? null
    : null;

  return (
    <div className="h-[100dvh] max-h-[100dvh] overflow-hidden flex flex-col bg-background">
      {/* Header */}
      <header className="border-b border-border/80 bg-card/90 backdrop-blur-sm shrink-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="group inline-flex items-center gap-2.5 rounded-md py-1 pe-2 font-serif text-xl font-semibold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary transition-colors group-hover:bg-primary/15">
                <NoesisMark className="w-5 h-5" />
              </span>
              <span>Noesis</span>
            </Link>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleToggleTheme}
              className="h-11 w-11 sm:h-9 sm:w-9 text-muted-foreground hover:text-foreground"
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              {isDark ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </Button>

            <Button
              variant="ghost"
              size="icon"
              asChild
              className="h-11 w-11 sm:h-9 sm:w-9 text-muted-foreground hover:text-foreground"
              aria-label="Workspace settings"
              title="Settings"
              data-testid="button-settings"
            >
              <Link href="/settings">
                <Settings className="w-[18px] h-[18px]" aria-hidden="true" />
              </Link>
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={user?.email ? `Account menu for ${user.email}` : 'Account menu'}
                  data-testid="button-account-menu"
                  className="inline-flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Avatar className="h-8 w-8 sm:h-9 sm:w-9 border border-border shadow-2xs">
                    <AvatarFallback className="bg-primary text-primary-foreground font-medium text-sm">
                      {user?.email?.charAt(0).toUpperCase() || 'U'}
                    </AvatarFallback>
                  </Avatar>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {user?.email && (
                  <>
                    <div className="px-2.5 py-2 text-xs text-muted-foreground truncate">
                      {user.email}
                    </div>
                    <DropdownMenuSeparator />
                  </>
                )}
                <DropdownMenuItem asChild>
                  <Link href="/settings">
                    <Settings className="w-4 h-4 mr-2" aria-hidden="true" />
                    Workspace settings
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => void handleSignOut()}
                  data-testid="button-signout"
                >
                  <LogOut className="w-4 h-4 mr-2" aria-hidden="true" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {/* Main study desk canvas */}
      <main className="relative flex-1 overflow-y-auto px-4 sm:px-6 py-7 sm:py-9">
        {/* Quiet archival paper ambiance */}
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 top-14 overflow-hidden">
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: [
                'radial-gradient(ellipse 68% 44% at 14% 0%, hsl(var(--primary) / 0.065), transparent 72%)',
                'radial-gradient(ellipse 52% 40% at 88% 8%, hsl(var(--accent) / 0.045), transparent 72%)',
              ].join(', '),
            }}
          />
          <div
            className="absolute inset-0 opacity-60 dark:opacity-45"
            style={{
              backgroundImage: 'radial-gradient(hsl(var(--border) / 0.52) 1px, transparent 1px)',
              backgroundSize: '24px 24px',
            }}
          />
        </div>

        <div className="relative max-w-7xl mx-auto">
          {/* Library heading & primary CTA */}
          <div className="flex flex-wrap items-end justify-between gap-4 pb-6 mb-6 border-b border-border/70">
            <div>
              <h1 className="text-3xl sm:text-[2.2rem] font-serif font-semibold tracking-tight leading-tight mb-1.5 text-balance">
                Your Notebooks
              </h1>
              <p className="text-sm sm:text-base text-muted-foreground text-pretty">
                Organize your thoughts, research, and ideas
                {notebooks && notebooks.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 ms-2.5 ps-2.5 border-s border-border/80 text-xs sm:text-sm tabular-nums text-muted-foreground/90">
                    <span>
                      {formatCount(notebooks.length)}{' '}
                      {notebooks.length === 1 ? 'notebook' : 'notebooks'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {formatCount(totalNoteCount)} {totalNoteCount === 1 ? 'note' : 'notes'}
                    </span>
                  </span>
                )}
              </p>
            </div>

            <Dialog
              open={showCreateDialog}
              onOpenChange={(open) => {
                setShowCreateDialog(open);
                if (!open) {
                  setTitle('');
                  setDescription('');
                }
              }}
            >
              <DialogTrigger asChild>
                <Button className="min-h-11 sm:min-h-9 shadow-xs" data-testid="button-create-notebook">
                  <Plus className="w-4 h-4 mr-2" aria-hidden="true" />
                  New Notebook
                </Button>
              </DialogTrigger>
              <DialogContent>
                <form onSubmit={handleCreateNotebook}>
                  <DialogHeader>
                    <DialogTitle>Create Notebook</DialogTitle>
                    <DialogDescription>
                      Start a new collection of notes and ideas
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <div className="space-y-2">
                      <Label htmlFor="title">Title</Label>
                      <Input
                        id="title"
                        placeholder="My Research Notes"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        maxLength={120}
                        required
                        data-testid="input-notebook-title"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="description">Description (optional)</Label>
                      <Textarea
                        id="description"
                        placeholder="A collection of research notes and references..."
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        maxLength={500}
                        rows={3}
                        data-testid="input-notebook-description"
                      />
                    </div>
                  </div>
                  <DialogFooter className="gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowCreateDialog(false)}
                      disabled={createNotebook.isPending}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      disabled={createNotebook.isPending}
                      data-testid="button-submit-notebook"
                    >
                      {createNotebook.isPending ? 'Creating...' : 'Create Notebook'}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          </div>

          {/* Search, sort & view toolbar */}
          {notebooks && notebooks.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 mb-8 pb-1">
              <div className="flex items-center gap-3 w-full sm:w-auto sm:flex-1 max-w-md">
                <div className="relative w-full">
                  <Search
                    className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    ref={searchInputRef}
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search notebooks..."
                    aria-label="Search notebooks"
                    className="ps-9 pe-10 bg-card/95 shadow-2xs min-h-11 sm:min-h-9"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear notebook search"
                      className="absolute end-1 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {searchQuery.trim().length > 0 && filteredNotebooks.length > 0 && (
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {formatCount(filteredNotebooks.length)}{' '}
                    {filteredNotebooks.length === 1 ? 'match' : 'matches'}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {notebooks.length > 1 && (
                  <div
                    role="group"
                    aria-label="Sort notebooks"
                    className="inline-flex items-center rounded-lg border border-border bg-card/95 p-0.5 text-xs shadow-2xs"
                  >
                    <button
                      type="button"
                      onClick={() => setSortBy('updated')}
                      aria-pressed={sortBy === 'updated'}
                      className={`min-h-9 sm:min-h-8 rounded-md px-2.5 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        sortBy === 'updated'
                          ? 'bg-secondary text-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Recent
                    </button>
                    <button
                      type="button"
                      onClick={() => setSortBy('title')}
                      aria-pressed={sortBy === 'title'}
                      className={`min-h-9 sm:min-h-8 rounded-md px-2.5 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        sortBy === 'title'
                          ? 'bg-secondary text-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      A–Z
                    </button>
                  </div>
                )}

                <div
                  role="group"
                  aria-label="View layout"
                  className="inline-flex items-center rounded-lg border border-border bg-card/95 p-0.5 text-xs shadow-2xs"
                >
                  <button
                    type="button"
                    onClick={() => handleSetViewMode('grid')}
                    aria-pressed={viewMode === 'grid'}
                    aria-label="Grid view"
                    title="Grid view"
                    className={`inline-flex min-h-9 min-w-9 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      viewMode === 'grid'
                        ? 'bg-secondary text-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetViewMode('list')}
                    aria-pressed={viewMode === 'list'}
                    aria-label="List view"
                    title="List view"
                    className={`inline-flex min-h-9 min-w-9 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      viewMode === 'list'
                        ? 'bg-secondary text-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <List className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Notebook states */}
          {notebooks && notebooks.length === 0 ? (
            <div className="max-w-xl mx-auto mt-6 rounded-xl border border-border bg-card shadow-sm">
              <EmptyState
                icon={BookOpen}
                title="No notebooks yet"
                description="Create your first notebook to start organizing your notes, PDFs, and grounded AI synthesis"
                actionLabel="Create Notebook"
                onAction={() => setShowCreateDialog(true)}
              />
            </div>
          ) : filteredNotebooks.length === 0 ? (
            <div className="max-w-xl mx-auto mt-6 rounded-xl border border-border bg-card shadow-sm">
              <EmptyState
                icon={Search}
                title="No matching notebooks"
                description={`No notebooks matched "${searchQuery}".`}
                actionLabel="Clear search"
                onAction={() => setSearchQuery('')}
              />
            </div>
          ) : (
            <div className="space-y-8 mt-2">
              {/* Featured active folio card */}
              {featuredNotebook && (
                <section aria-label="Recently active notebook">
                  <Card
                    className="stagger-item card-hover-lift transition-[border-color,box-shadow] duration-200 border-primary/30 hover:border-primary/50 shadow hover:shadow-md relative group overflow-hidden"
                    data-testid={`card-notebook-${featuredNotebook.id}`}
                  >
                    <Link
                      href={`/notebook/${featuredNotebook.id}`}
                      onMouseEnter={prefetchNotebook}
                      onFocus={prefetchNotebook}
                      className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <div className="card-surface flex flex-col">
                        <div className="flex items-center justify-between gap-3 border-b border-border/60 bg-secondary/35 dark:bg-muted/35 px-5 sm:px-6 py-2.5 pe-14">
                          <div className="inline-flex items-center gap-2 text-xs font-medium text-foreground/85">
                            <NoesisMark className="w-4 h-4 text-primary shrink-0" />
                            <span>Recently active folio</span>
                          </div>
                          {formatRelativeTimeSafe(featuredNotebook.updated_at) && (
                            <span className="text-xs tabular-nums text-muted-foreground">
                              {formatRelativeTimeSafe(featuredNotebook.updated_at)}
                            </span>
                          )}
                        </div>

                        <div className="px-5 sm:px-6 py-5 sm:py-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <h2
                              dir="auto"
                              className="font-serif text-2xl sm:text-[1.75rem] font-semibold leading-snug tracking-tight line-clamp-2 break-words text-balance"
                            >
                              {featuredNotebook.title}
                            </h2>
                            <p
                              dir="auto"
                              className={`text-sm sm:text-[0.95rem] max-w-[65ch] line-clamp-2 break-words text-pretty ${
                                featuredNotebook.description
                                  ? 'text-muted-foreground'
                                  : 'italic text-muted-foreground/75'
                              }`}
                            >
                              {featuredNotebook.description ||
                                'Open this folio to draft notes, extract PDFs, and query your notebook Copilot.'}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 shrink-0">
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background/80 px-3 py-1 text-xs font-medium tabular-nums text-muted-foreground">
                              <FileText className="w-3.5 h-3.5 text-primary/85" aria-hidden="true" />
                              {formatCount(featuredNotebook.note_count)}{' '}
                              {featuredNotebook.note_count === 1 ? 'note' : 'notes'}
                            </span>
                            <span className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3.5 py-2 text-xs sm:text-sm font-medium text-primary-foreground shadow-2xs transition-colors group-hover:bg-primary/90">
                              <span>Continue writing</span>
                              <ArrowRight
                                className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5"
                                aria-hidden="true"
                              />
                            </span>
                          </div>
                        </div>
                      </div>
                    </Link>

                    <NotebookActionsMenu
                      notebook={featuredNotebook}
                      isDeletePending={deleteNotebook.isPending}
                      onEdit={() => openEditDialogFor(featuredNotebook)}
                      onDelete={() => openDeleteDialogFor(featuredNotebook.id)}
                      triggerClassName="right-2.5 top-1.5"
                    />
                  </Card>
                </section>
              )}

              {/* Remaining grid or full list */}
              {viewMode === 'grid' ? (
                <section aria-label={showFeaturedFolio ? 'All other notebooks' : 'Notebooks'}>
                  {showFeaturedFolio && gridNotebooks.length > 0 && (
                    <div className="flex items-center justify-between gap-2 mb-4">
                      <h2 className="font-serif text-lg font-semibold tracking-tight text-foreground/90">
                        Library Shelf
                      </h2>
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {formatCount(gridNotebooks.length)}{' '}
                        {gridNotebooks.length === 1 ? 'folio' : 'folios'}
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
                    {gridNotebooks.map((notebook, index) => {
                      const updatedLabel = formatRelativeTimeSafe(notebook.updated_at);
                      const shouldStagger = searchQuery.trim().length === 0;
                      return (
                        <Card
                          key={notebook.id}
                          className={`${shouldStagger ? 'stagger-item ' : ''}card-hover-lift transition-[border-color,box-shadow] duration-200 hover:border-primary/45 shadow-sm hover:shadow-md relative group overflow-hidden [content-visibility:auto] [contain-intrinsic-size:auto_190px]`}
                          style={
                            shouldStagger
                              ? { animationDelay: `${Math.min(index + 1, 7) * 28}ms` }
                              : undefined
                          }
                          data-testid={`card-notebook-${notebook.id}`}
                        >
                          <Link
                            href={`/notebook/${notebook.id}`}
                            onMouseEnter={prefetchNotebook}
                            onFocus={prefetchNotebook}
                            className="block h-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <div className="card-surface h-full flex flex-col">
                              {/* Tactile paper cover band */}
                              <div className="border-b border-border/55 bg-secondary/28 dark:bg-muted/30 px-5 pt-4 pb-3.5 pe-12">
                                <div className="flex items-start gap-3">
                                  <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border/80 bg-card text-primary shadow-2xs transition-colors group-hover:border-primary/35">
                                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                                  </span>
                                  <h3
                                    dir="auto"
                                    className="font-serif text-xl font-semibold leading-snug line-clamp-2 break-words text-balance"
                                  >
                                    {notebook.title}
                                  </h3>
                                </div>
                              </div>

                              {/* Cream sheet body & metadata footer */}
                              <div className="flex-1 px-5 py-4 flex flex-col justify-between gap-4">
                                <p
                                  dir="auto"
                                  className={`text-sm line-clamp-2 break-words text-pretty leading-relaxed ${
                                    notebook.description
                                      ? 'text-muted-foreground'
                                      : 'italic text-muted-foreground/70'
                                  }`}
                                >
                                  {notebook.description || 'No description added'}
                                </p>

                                <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-3 text-xs tabular-nums text-muted-foreground">
                                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/55 px-2.5 py-0.5 font-medium text-foreground/85">
                                    <FileText
                                      className="w-3 h-3 text-primary/85"
                                      aria-hidden="true"
                                    />
                                    <span>
                                      {formatCount(notebook.note_count)}{' '}
                                      {notebook.note_count === 1 ? 'note' : 'notes'}
                                    </span>
                                  </span>

                                  <span className="inline-flex items-center gap-1.5">
                                    {updatedLabel && <span>{updatedLabel}</span>}
                                    <ArrowUpRight
                                      className="h-3.5 w-3.5 text-primary/60 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary"
                                      aria-hidden="true"
                                    />
                                  </span>
                                </div>
                              </div>
                            </div>
                          </Link>

                          <NotebookActionsMenu
                            notebook={notebook}
                            isDeletePending={deleteNotebook.isPending}
                            onEdit={() => openEditDialogFor(notebook)}
                            onDelete={() => openDeleteDialogFor(notebook.id)}
                            triggerClassName="right-2 top-2.5"
                          />
                        </Card>
                      );
                    })}
                  </div>
                </section>
              ) : (
                <section aria-label="Notebooks list">
                  <div className="rounded-xl border border-border bg-card shadow-sm divide-y divide-border/60 overflow-hidden">
                    {filteredNotebooks.map((notebook) => {
                      const updatedLabel = formatRelativeTimeSafe(notebook.updated_at);
                      return (
                        <div
                          key={notebook.id}
                          className="relative group transition-colors hover:bg-secondary/25 dark:hover:bg-muted/25"
                          data-testid={`card-notebook-${notebook.id}`}
                        >
                          <Link
                            href={`/notebook/${notebook.id}`}
                            onMouseEnter={prefetchNotebook}
                            onFocus={prefetchNotebook}
                            className="flex items-center justify-between gap-4 px-4 sm:px-5 py-3.5 pe-14 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                          >
                            <div className="flex items-center gap-3.5 min-w-0 flex-1">
                              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border/80 bg-background text-primary shadow-2xs">
                                <BookOpen className="h-4 w-4" aria-hidden="true" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <h3
                                  dir="auto"
                                  className="font-serif text-lg font-semibold leading-snug truncate"
                                >
                                  {notebook.title}
                                </h3>
                                {notebook.description && (
                                  <p
                                    dir="auto"
                                    className="text-xs text-muted-foreground truncate mt-0.5"
                                  >
                                    {notebook.description}
                                  </p>
                                )}
                                <div className="mt-1 flex items-center gap-2 text-xs tabular-nums text-muted-foreground sm:hidden">
                                  <span>
                                    {formatCount(notebook.note_count)}{' '}
                                    {notebook.note_count === 1 ? 'note' : 'notes'}
                                  </span>
                                  {updatedLabel && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>{updatedLabel}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="hidden sm:flex items-center gap-4 shrink-0 text-xs tabular-nums text-muted-foreground">
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/55 px-2.5 py-0.5 font-medium text-foreground/85">
                                <FileText className="w-3 h-3 text-primary/85" aria-hidden="true" />
                                {formatCount(notebook.note_count)}{' '}
                                {notebook.note_count === 1 ? 'note' : 'notes'}
                              </span>
                              {updatedLabel && (
                                <span className="min-w-[4.5rem] text-right">{updatedLabel}</span>
                              )}
                              <ArrowRight
                                className="h-3.5 w-3.5 text-primary/60 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-primary"
                                aria-hidden="true"
                              />
                            </div>
                          </Link>

                          <NotebookActionsMenu
                            notebook={notebook}
                            isDeletePending={deleteNotebook.isPending}
                            onEdit={() => openEditDialogFor(notebook)}
                            onDelete={() => openDeleteDialogFor(notebook.id)}
                            triggerClassName="right-2 top-1/2 -translate-y-1/2"
                          />
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Delete confirmation */}
      <AlertDialog
        open={showDeleteDialog}
        onOpenChange={(open) => {
          if (!open && deleteNotebook.isPending) return;
          setShowDeleteDialog(open);
          if (!open) setNotebookToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete notebook</AlertDialogTitle>
            <AlertDialogDescription>
              Permanently delete{' '}
              <span className="break-words font-medium text-foreground">
                &ldquo;{notebookPendingDeletion?.title.trim() || 'this notebook'}&rdquo;
              </span>{' '}
              and all its notes? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={deleteNotebook.isPending}
              className="min-h-10 sm:min-h-9"
              data-testid="button-cancel-delete"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={(e) => {
                e.preventDefault();
                handleDeleteNotebook();
              }}
              disabled={deleteNotebook.isPending}
              aria-busy={deleteNotebook.isPending}
              className="min-h-10 gap-1.5 sm:min-h-9"
              data-testid="button-confirm-delete"
            >
              {deleteNotebook.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {deleteNotebook.isPending ? 'Deleting...' : 'Delete notebook'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Edit notebook */}
      <Dialog
        open={showEditDialog}
        onOpenChange={(open) => {
          setShowEditDialog(open);
          if (!open) {
            setNotebookToEdit(null);
            setEditTitle('');
            setEditDescription('');
          }
        }}
      >
        <DialogContent>
          <form onSubmit={handleEditNotebook}>
            <DialogHeader>
              <DialogTitle>Edit Notebook</DialogTitle>
              <DialogDescription>
                Update the notebook title and description.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="edit-title">Title</Label>
                <Input
                  id="edit-title"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  maxLength={120}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-description">Description</Label>
                <Textarea
                  id="edit-description"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  maxLength={500}
                  rows={3}
                />
              </div>
            </div>
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowEditDialog(false)}
                disabled={updateNotebook.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={updateNotebook.isPending}>
                {updateNotebook.isPending ? 'Saving...' : 'Save changes'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

interface NotebookActionsMenuProps {
  notebook: { id: string; title: string };
  isDeletePending: boolean;
  onEdit: () => void;
  onDelete: () => void;
  triggerClassName: string;
}

function NotebookActionsMenu({
  notebook,
  isDeletePending,
  onEdit,
  onDelete,
  triggerClassName,
}: NotebookActionsMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Actions for ${notebook.title}`}
          title="Notebook actions"
          className={`absolute ${triggerClassName} h-11 w-11 sm:h-9 sm:w-9 text-muted-foreground opacity-85 hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100`}
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuItem
          onClick={onEdit}
          data-testid={`button-edit-notebook-${notebook.id}`}
        >
          <PencilLine className="w-4 h-4 mr-2" aria-hidden="true" />
          Edit
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={isDeletePending}
          className="text-destructive focus:bg-destructive/10 focus:text-destructive"
          onClick={onDelete}
          data-testid={`button-delete-notebook-${notebook.id}`}
        >
          <Trash2 className="w-4 h-4 mr-2" aria-hidden="true" />
          Delete notebook
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
