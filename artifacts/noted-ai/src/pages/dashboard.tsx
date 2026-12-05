import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { useListNotebooks, getListNotebooksQueryKey, useCreateNotebook, useDeleteNotebook, useUpdateNotebook } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { formatCount, formatRelativeTimeSafe, normalizeSearchText } from '@/lib/resilience';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/empty-state';
import { BookOpen, Loader2, Plus, Settings, Trash2, FileText, LogOut, MoreHorizontal, PencilLine, RotateCcw, Search, X } from 'lucide-react';
import { toast } from 'sonner';

export default function Dashboard() {
  const queryClient = useQueryClient();
  const { data: notebooks, isLoading, isError, error, refetch } = useListNotebooks();
  const createNotebook = useCreateNotebook();
  const deleteNotebook = useDeleteNotebook();
  const updateNotebook = useUpdateNotebook();

  const [user, setUser] = useState<{ email?: string } | null>(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [notebookToDelete, setNotebookToDelete] = useState<string | null>(null);
  const [notebookToEdit, setNotebookToEdit] = useState<{ id: string; title: string; description?: string | null } | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'updated' | 'title'>('updated');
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

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => setUser(user));
  }, []);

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
        onError: (error) => {
          toast.error(error.message || 'Failed to create notebook');
        },
      }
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
        onError: (error) => {
          toast.error(error.message || 'Failed to delete notebook');
        },
      }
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
        onError: (error) => {
          toast.error(error.message || 'Failed to update notebook');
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
        <header className="border-b bg-card">
          <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
            <Skeleton className="h-7 w-28" />
            <div className="flex items-center gap-3">
              <Skeleton className="h-9 w-9 rounded-md" />
              <Skeleton className="h-9 w-9 rounded-md" />
              <Skeleton className="h-9 w-9 rounded-full" />
            </div>
          </div>
        </header>
        <main className="flex-1 px-6 py-8">
          <div className="max-w-7xl mx-auto space-y-8">
            <div className="flex items-center justify-between">
              <div className="space-y-2">
                <Skeleton className="h-9 w-48" />
                <Skeleton className="h-4 w-64" />
              </div>
              <Skeleton className="h-9 w-36" />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              <Skeleton className="h-44 rounded-xl" />
              <Skeleton className="h-44 rounded-xl" />
              <Skeleton className="h-44 rounded-xl" />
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
      <header className="border-b bg-card shrink-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex items-center gap-2 rounded-md font-serif text-xl font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <BookOpen className="w-6 h-6 text-primary" aria-hidden="true" />
              <span>Noesis</span>
            </Link>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <Button
              variant="ghost"
              size="icon"
              asChild
              className="h-11 w-11 sm:h-9 sm:w-9"
              aria-label="Workspace settings"
              title="Settings"
              data-testid="button-settings"
            >
              <Link href="/settings">
                <Settings className="w-5 h-5" aria-hidden="true" />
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
                  <Avatar className="h-9 w-9 border border-border">
                    <AvatarFallback className="bg-primary text-primary-foreground font-medium">
                      {user?.email?.charAt(0).toUpperCase() || 'U'}
                    </AvatarFallback>
                  </Avatar>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {user?.email && (
                  <>
                    <div className="px-2 py-1.5 text-xs text-muted-foreground truncate">
                      {user.email}
                    </div>
                    <DropdownMenuSeparator />
                  </>
                )}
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

      {/* Main content */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-8">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-3xl font-serif font-semibold tracking-tight mb-1.5 text-balance">Your Notebooks</h1>
            <p className="text-sm sm:text-base text-muted-foreground text-pretty">
              Organize your thoughts, research, and ideas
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
              <Button className="min-h-11 sm:min-h-9" data-testid="button-create-notebook">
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
                  <Button type="submit" disabled={createNotebook.isPending} data-testid="button-submit-notebook">
                    {createNotebook.isPending ? 'Creating...' : 'Create Notebook'}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        {notebooks && notebooks.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
            <div className="relative w-full max-w-sm">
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
                className="ps-9 pe-10 bg-card min-h-11 sm:min-h-9"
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

            {notebooks.length > 1 && (
              <div
                role="group"
                aria-label="Sort notebooks"
                className="inline-flex items-center rounded-lg border border-border bg-card p-0.5 text-xs"
              >
                <button
                  type="button"
                  onClick={() => setSortBy('updated')}
                  aria-pressed={sortBy === 'updated'}
                  className={`min-h-9 sm:min-h-7 rounded-md px-2.5 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    sortBy === 'updated'
                      ? 'bg-muted text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Recent
                </button>
                <button
                  type="button"
                  onClick={() => setSortBy('title')}
                  aria-pressed={sortBy === 'title'}
                  className={`min-h-9 sm:min-h-7 rounded-md px-2.5 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    sortBy === 'title'
                      ? 'bg-muted text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  A–Z
                </button>
              </div>
            )}
          </div>
        )}

        {notebooks && notebooks.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title="No notebooks yet"
            description="Create your first notebook to start organizing your notes and ideas"
            actionLabel="Create Notebook"
            onAction={() => setShowCreateDialog(true)}
          />
        ) : filteredNotebooks.length === 0 ? (
          <EmptyState
            icon={Search}
            title="No matching notebooks"
            description={`No notebooks matched "${searchQuery}".`}
            actionLabel="Clear search"
            onAction={() => setSearchQuery('')}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredNotebooks.map((notebook, index) => {
              const updatedLabel = formatRelativeTimeSafe(notebook.updated_at);
              const shouldStagger = searchQuery.trim().length === 0;
              return (
              <Card
                key={notebook.id}
                className={`${shouldStagger ? 'stagger-item ' : ''}card-hover-lift transition-[border-color,box-shadow] duration-200 hover:border-primary/40 hover:shadow-md relative group [content-visibility:auto] [contain-intrinsic-size:auto_140px]`}
                style={shouldStagger ? { animationDelay: `${Math.min(index, 6) * 28}ms` } : undefined}
                data-testid={`card-notebook-${notebook.id}`}
              >
                <Link
                  href={`/notebook/${notebook.id}`}
                  onMouseEnter={() => void import('@/pages/notebook')}
                  onFocus={() => void import('@/pages/notebook')}
                  className="block h-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="card-surface h-full flex flex-col justify-between">
                    <CardHeader className="pe-12">
                      <CardTitle dir="auto" className="font-serif text-xl font-semibold leading-snug line-clamp-2 break-words text-balance">
                        {notebook.title}
                      </CardTitle>
                      {notebook.description && (
                        <CardDescription dir="auto" className="line-clamp-2 break-words text-pretty">
                          {notebook.description}
                        </CardDescription>
                      )}
                    </CardHeader>
                    <CardContent className="pt-0">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-3 text-xs tabular-nums text-muted-foreground">
                        <div className="flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-primary/80" aria-hidden="true" />
                          <span>{formatCount(notebook.note_count)} {notebook.note_count === 1 ? 'note' : 'notes'}</span>
                        </div>
                        {updatedLabel && (
                          <span>{updatedLabel}</span>
                        )}
                      </div>
                    </CardContent>
                  </div>
                </Link>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Actions for ${notebook.title}`}
                      title="Notebook actions"
                      className="absolute right-2 top-2 h-11 w-11 sm:h-9 sm:w-9 text-muted-foreground opacity-85 hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-40">
                    <DropdownMenuItem
                      onClick={() => {
                        setNotebookToEdit(notebook);
                        setEditTitle(notebook.title);
                        setEditDescription(notebook.description ?? '');
                        setShowEditDialog(true);
                      }}
                      data-testid={`button-edit-notebook-${notebook.id}`}
                    >
                      <PencilLine className="w-4 h-4 mr-2" aria-hidden="true" />
                      Edit
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      disabled={deleteNotebook.isPending}
                      className="text-destructive focus:bg-destructive/10 focus:text-destructive"
                      onClick={() => {
                        setNotebookToDelete(notebook.id);
                        setShowDeleteDialog(true);
                      }}
                      data-testid={`button-delete-notebook-${notebook.id}`}
                    >
                      <Trash2 className="w-4 h-4 mr-2" aria-hidden="true" />
                      Delete notebook
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </Card>
              );
            })}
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
                <Input id="edit-title" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} maxLength={120} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-description">Description</Label>
                <Textarea id="edit-description" value={editDescription} onChange={(e) => setEditDescription(e.target.value)} maxLength={500} rows={3} />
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
