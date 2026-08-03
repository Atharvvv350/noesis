import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { useListNotebooks, getListNotebooksQueryKey, useCreateNotebook, useDeleteNotebook, useUpdateNotebook } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/card';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { EmptyState } from '@/components/empty-state';
import { BookOpen, Plus, Settings, Trash2, FileText, LogOut, PencilLine } from 'lucide-react';
import { toast } from 'sonner';
import { formatDistanceToNow } from 'date-fns';

export default function Dashboard() {
  const queryClient = useQueryClient();
  const { data: notebooks, isLoading } = useListNotebooks();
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

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => setUser(user));
  }, []);

  const handleCreateNotebook = async (e: React.FormEvent) => {
    e.preventDefault();
    
    createNotebook.mutate(
      { data: { title, description } },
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
    if (!notebookToDelete) return;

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
    if (!notebookToEdit) return;

    updateNotebook.mutate(
      {
        notebookId: notebookToEdit.id,
        data: {
          title: editTitle,
          description: editDescription.trim() ? editDescription : null,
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
      <div className="min-h-[100dvh] w-full flex items-center justify-center bg-background">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-muted-foreground">Loading notebooks...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen max-h-screen overflow-hidden flex flex-col bg-background">
      {/* Header */}
      <header className="border-b bg-card">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2 font-serif text-xl font-semibold">
              <BookOpen className="w-6 h-6 text-primary" />
              <span>Noesis</span>
            </Link>
          </div>

          <div className="flex items-center gap-4">
            <Link href="/settings">
              <Button variant="ghost" size="icon" data-testid="button-settings">
                <Settings className="w-5 h-5" />
              </Button>
            </Link>
            <Button variant="ghost" size="icon" onClick={handleSignOut} data-testid="button-signout">
              <LogOut className="w-5 h-5" />
            </Button>
            <Avatar>
              <AvatarFallback className="bg-primary text-primary-foreground">
                {user?.email?.charAt(0).toUpperCase() || 'U'}
              </AvatarFallback>
            </Avatar>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="flex-1 overflow-y-auto px-6 py-8">
        <div className="max-w-7xl mx-auto">
          <div className="flex items-center justify-between mb-8">
          <div>
            <h2 className="text-3xl font-serif font-semibold mb-2">Your Notebooks</h2>
            <p className="text-muted-foreground">
              Organize your thoughts, research, and ideas
            </p>
          </div>

          <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
            <DialogTrigger asChild>
              <Button data-testid="button-create-notebook">
                <Plus className="w-4 h-4 mr-2" />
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
                      rows={3}
                      data-testid="input-notebook-description"
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button type="submit" disabled={createNotebook.isPending} data-testid="button-submit-notebook">
                    {createNotebook.isPending ? 'Creating...' : 'Create Notebook'}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        {notebooks && notebooks.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title="No notebooks yet"
            description="Create your first notebook to start organizing your notes and ideas"
            actionLabel="Create Notebook"
            onAction={() => setShowCreateDialog(true)}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {notebooks?.map((notebook, index) => (
              <Card key={notebook.id} className="stagger-item hover-elevate cursor-pointer transition-shadow" style={{ animationDelay: `${index * 0.05}s` }} data-testid={`card-notebook-${notebook.id}`}>
                <Link href={`/notebook/${notebook.id}`}>
                  <CardHeader>
                    <CardTitle className="font-serif line-clamp-1">{notebook.title}</CardTitle>
                    {notebook.description && (
                      <CardDescription className="line-clamp-2">{notebook.description}</CardDescription>
                    )}
                  </CardHeader>
                  <CardContent>
                    <div className="flex items-center gap-4 text-sm text-muted-foreground">
                      <div className="flex items-center gap-1.5">
                        <FileText className="w-4 h-4" />
                        <span>{notebook.note_count} {notebook.note_count === 1 ? 'note' : 'notes'}</span>
                      </div>
                      <span>•</span>
                      <span>
                        {formatDistanceToNow(new Date(notebook.updated_at), { addSuffix: true })}
                      </span>
                    </div>
                  </CardContent>
                </Link>
                <CardFooter className="pt-0">
                  <div className="flex w-full items-center justify-between gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={(e) => {
                        e.preventDefault();
                        setNotebookToEdit(notebook);
                        setEditTitle(notebook.title);
                        setEditDescription(notebook.description ?? '');
                        setShowEditDialog(true);
                      }}
                      data-testid={`button-edit-notebook-${notebook.id}`}
                    >
                      <PencilLine className="w-4 h-4 mr-2" />
                      Edit
                    </Button>

                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive hover:bg-destructive/10"
                      onClick={(e) => {
                        e.preventDefault();
                        setNotebookToDelete(notebook.id);
                        setShowDeleteDialog(true);
                      }}
                      data-testid={`button-delete-notebook-${notebook.id}`}
                    >
                      <Trash2 className="w-4 h-4 mr-2" />
                      Delete
                    </Button>
                  </div>
                </CardFooter>
              </Card>
            ))}
          </div>
        )}
        </div>
      </main>

      {/* Delete confirmation */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Notebook</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete the notebook and all its notes. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteNotebook}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-confirm-delete"
            >
              {deleteNotebook.isPending ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={showEditDialog} onOpenChange={setShowEditDialog}>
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
                <Input id="edit-title" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-description">Description</Label>
                <Textarea id="edit-description" value={editDescription} onChange={(e) => setEditDescription(e.target.value)} rows={3} />
              </div>
            </div>
            <DialogFooter>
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
