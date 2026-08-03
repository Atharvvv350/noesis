import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import {
  useCreateNote,
  useDeleteNote,
  useEmbedNote,
  useGetNotebook,
  useGetNotebookStats,
  useListNotes,
  useOcrImage,
  useUpdateNote,
  getListNotesQueryKey,
  getGetNotebookQueryKey,
  getGetNotebookStatsQueryKey,
} from '@workspace/api-client-react';
import { supabase } from '@/lib/supabase';
import { useDebounce } from '@/hooks/use-debounce';
import { useIsMobile } from '@/hooks/use-mobile';
import { SaveIndicator } from '@/components/save-indicator';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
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
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from '@/components/ui/resizable';
import { toast } from 'sonner';
import {
  AlertCircle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  Loader2,
  MessageSquare,
  MoreVertical,
  Plus,
  Save,
  Send,
  Sparkles,
  Trash2,
  PanelLeft,
  X,
} from 'lucide-react';

export interface UploadedOcrFile {
  id: string;
  name: string;
  size: number;
  previewUrl: string;
  status: 'extracting' | 'success' | 'error';
  noteId?: string;
  errorMessage?: string;
}

type ChatRole = 'user' | 'assistant';

type ChatMessage = {
  role: ChatRole;
  content: string;
  citations?: Array<{ note_id: string; title: string; similarity: number }>;
};

function getNotebookIdFromPath(pathname: string) {
  const match = pathname.match(/^\/notebook\/([^/]+)/);
  return match?.[1] ?? null;
}

function stripHtml(text: string) {
  return text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export default function NotebookWorkspace() {
  const [location, setLocation] = useLocation();
  const notebookId = getNotebookIdFromPath(location);
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const isHydratingRef = useRef(false);
  const createdInitialNoteRef = useRef<string | null>(null);
  const lastSavedRef = useRef<{ noteId: string; title: string; content: string; plainText: string } | null>(null);

  const notebookQuery = useGetNotebook(notebookId ?? '', {
    query: { enabled: !!notebookId, queryKey: getGetNotebookQueryKey(notebookId ?? '') },
  });
  const statsQuery = useGetNotebookStats(notebookId ?? '', {
    query: { enabled: !!notebookId, queryKey: getGetNotebookStatsQueryKey(notebookId ?? '') },
  });
  const notesQuery = useListNotes(notebookId ?? '', {
    query: { enabled: !!notebookId, queryKey: getListNotesQueryKey(notebookId ?? '') },
  });
  const createNote = useCreateNote();
  const deleteNote = useDeleteNote();
  const embedNote = useEmbedNote();
  const ocrImage = useOcrImage();
  const updateNote = useUpdateNote();

  const notes = notesQuery.data ?? [];
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const selectedNote = useMemo(
    () => notes.find((note) => note.id === selectedNoteId) ?? notes[0] ?? null,
    [notes, selectedNoteId],
  );

  const [titleDraft, setTitleDraft] = useState('');
  const [contentDraft, setContentDraft] = useState('');
  const [plainTextDraft, setPlainTextDraft] = useState('');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [noteToDelete, setNoteToDelete] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      content: 'Ask me anything about the notes in this notebook. I will answer from the notebook content only.',
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isNotesOpen, setIsNotesOpen] = useState(false);
  const [isChatSending, setIsChatSending] = useState(false);
  const [isProcessingUpload, setIsProcessingUpload] = useState(false);
  const [uploadedOcrFiles, setUploadedOcrFiles] = useState<UploadedOcrFile[]>([]);

  const chatScrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const editor = useEditor({
    extensions: [
      StarterKit,
      Placeholder.configure({
        placeholder: 'Start writing your note... Markdown shortcuts are supported.',
      }),
    ],
    content: selectedNote?.content ?? '',
    editorProps: {
      attributes: {
        class:
          'min-h-[360px] w-full rounded-2xl bg-background p-6 text-sm focus:outline-none prose prose-sm max-w-none dark:prose-invert',
      },
    },
    onUpdate: ({ editor }) => {
      if (isHydratingRef.current) return;
      setContentDraft(editor.getHTML());
      setPlainTextDraft(editor.getText({ blockSeparator: '\n' }));
      setSaveStatus('saving');
    },
  });

  const debouncedDraft = useDebounce(
    { noteId: selectedNote?.id ?? null, title: titleDraft, content: contentDraft, plainText: plainTextDraft },
    1000,
  );

  useEffect(() => {
    if (!notes.length) {
      setSelectedNoteId(null);
      return;
    }

    if (!selectedNoteId || !notes.some((note) => note.id === selectedNoteId)) {
      setSelectedNoteId(notes[0].id);
    }
  }, [notes, selectedNoteId]);

  useEffect(() => {
    if (notes.length > 0) {
      createdInitialNoteRef.current = null;
      return;
    }

    if (
      notesQuery.isSuccess &&
      notes.length === 0 &&
      !createNote.isPending &&
      notebookId &&
      createdInitialNoteRef.current !== notebookId
    ) {
      createdInitialNoteRef.current = notebookId;
      createNote.mutate(
        {
          notebookId,
          data: { title: 'Untitled Note', content: '<p></p>', plain_text: '' },
        },
        {
          onSuccess: (note) => {
            setSelectedNoteId(note.id);
            queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(notebookId) });
          },
          onError: () => {
            createdInitialNoteRef.current = null;
          },
        },
      );
    }
  }, [notesQuery.isSuccess, notes.length, createNote.isPending, notebookId]);

  useEffect(() => {
    if (!selectedNote) {
      setTitleDraft('');
      setContentDraft('');
      setPlainTextDraft('');
      setSaveStatus('idle');
      if (editor) {
        isHydratingRef.current = true;
        editor.commands.setContent('');
        window.setTimeout(() => {
          isHydratingRef.current = false;
        }, 0);
      }
      return;
    }

    setTitleDraft(selectedNote.title);
    setContentDraft(selectedNote.content ?? '');
    setPlainTextDraft(selectedNote.plain_text ?? '');
    setSaveStatus('saved');

    if (editor) {
      isHydratingRef.current = true;
      editor.commands.setContent(selectedNote.content ?? '');
      window.setTimeout(() => {
        isHydratingRef.current = false;
      }, 0);
    }
  }, [editor, selectedNote?.id]);

  useEffect(() => {
    if (!notebookId) return;

    if (!selectedNote && (debouncedDraft.title.trim() || debouncedDraft.plainText.trim())) {
      if (createNote.isPending || createdInitialNoteRef.current === notebookId) return;
      createdInitialNoteRef.current = notebookId;
      createNote.mutate(
        {
          notebookId,
          data: {
            title: debouncedDraft.title.trim() || 'Untitled Note',
            content: debouncedDraft.content || '<p></p>',
            plain_text: debouncedDraft.plainText || '',
          },
        },
        {
          onSuccess: (note) => {
            setSelectedNoteId(note.id);
            setSaveStatus('saved');
            queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(notebookId) });
            queryClient.invalidateQueries({ queryKey: getGetNotebookStatsQueryKey(notebookId) });
          },
          onError: () => {
            createdInitialNoteRef.current = null;
          },
        },
      );
      return;
    }

    if (!selectedNote) return;
    if (debouncedDraft.noteId !== selectedNote.id) return;

    const nextTitle = debouncedDraft.title.trim() || 'Untitled Note';
    const nextContent = (debouncedDraft.content || '').trim();
    const nextPlainText = (debouncedDraft.plainText || '').trim();

    const savedTitle = (selectedNote.title || '').trim();
    const savedContent = (selectedNote.content || '').trim();
    const savedPlainText = (selectedNote.plain_text || '').trim();

    const isSameAsDB =
      nextTitle === savedTitle &&
      (nextContent === savedContent || (nextContent === '<p></p>' && !savedContent) || (!nextContent && savedContent === '<p></p>')) &&
      nextPlainText === savedPlainText;

    const isSameAsLastSaved =
      lastSavedRef.current?.noteId === selectedNote.id &&
      lastSavedRef.current?.title === nextTitle &&
      lastSavedRef.current?.content === nextContent &&
      lastSavedRef.current?.plainText === nextPlainText;

    if (isSameAsDB || isSameAsLastSaved) {
      return;
    }

    lastSavedRef.current = {
      noteId: selectedNote.id,
      title: nextTitle,
      content: nextContent,
      plainText: nextPlainText,
    };

    updateNote.mutate(
      {
        noteId: selectedNote.id,
        data: {
          title: nextTitle,
          content: debouncedDraft.content,
          plain_text: debouncedDraft.plainText,
        },
      },
      {
        onSuccess: () => {
          setSaveStatus('saved');
          queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(notebookId) });
          queryClient.invalidateQueries({ queryKey: getGetNotebookQueryKey(notebookId) });
          queryClient.invalidateQueries({ queryKey: getGetNotebookStatsQueryKey(notebookId) });
        },
        onError: () => {
          setSaveStatus('idle');
          toast.error('Could not save note changes');
        },
      },
    );
  }, [debouncedDraft, notebookId, queryClient, selectedNote, updateNote, createNote]);

  const handleManualSave = () => {
    if (!notebookId) return;

    if (!selectedNote) {
      createNote.mutate(
        {
          notebookId,
          data: {
            title: titleDraft.trim() || 'Untitled Note',
            content: contentDraft || '<p></p>',
            plain_text: plainTextDraft || '',
          },
        },
        {
          onSuccess: (note) => {
            setSelectedNoteId(note.id);
            setSaveStatus('saved');
            queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(notebookId) });
            queryClient.invalidateQueries({ queryKey: getGetNotebookStatsQueryKey(notebookId) });
            toast.success('Note created and saved!');
          },
          onError: (error) => toast.error(error.message || 'Failed to create note'),
        },
      );
      return;
    }

    setSaveStatus('saving');
    const nextTitle = titleDraft.trim() || 'Untitled Note';
    lastSavedRef.current = {
      noteId: selectedNote.id,
      title: nextTitle,
      content: (contentDraft || '').trim(),
      plainText: (plainTextDraft || '').trim(),
    };
    updateNote.mutate(
      {
        noteId: selectedNote.id,
        data: {
          title: nextTitle,
          content: contentDraft,
          plain_text: plainTextDraft,
        },
      },
      {
        onSuccess: () => {
          setSaveStatus('saved');
          queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(notebookId) });
          queryClient.invalidateQueries({ queryKey: getGetNotebookQueryKey(notebookId) });
          queryClient.invalidateQueries({ queryKey: getGetNotebookStatsQueryKey(notebookId) });
          toast.success('Note saved manually!');
        },
        onError: () => {
          setSaveStatus('idle');
          toast.error('Could not save note changes');
        },
      },
    );
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleManualSave();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  const notebookTitle = notebookQuery.data?.title ?? 'Notebook';

  const selectNote = (noteId: string) => {
    setSelectedNoteId(noteId);
    setIsNotesOpen(false);
  };

  const handleCreateNote = () => {
    if (!notebookId) return;

    createNote.mutate(
      {
        notebookId,
        data: { title: 'Untitled Note', content: '<p></p>', plain_text: '' },
      },
      {
        onSuccess: (note) => {
          setSelectedNoteId(note.id);
          queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(notebookId) });
          queryClient.invalidateQueries({ queryKey: getGetNotebookStatsQueryKey(notebookId) });
          toast.success('Note created');
        },
        onError: (error) => toast.error(error.message || 'Failed to create note'),
      },
    );
  };

  const handleDeleteNote = (noteId: string) => {
    setNoteToDelete(noteId);
  };

  const confirmDeleteNote = () => {
    const activeNotebookId = notebookId;
    if (!activeNotebookId || !noteToDelete) return;

    deleteNote.mutate(
      { noteId: noteToDelete },
      {
        onSuccess: () => {
          toast.success('Note deleted');
          if (selectedNoteId === noteToDelete) {
            setSelectedNoteId(notes.find((note) => note.id !== noteToDelete)?.id ?? null);
          }
          queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(activeNotebookId) });
          queryClient.invalidateQueries({ queryKey: getGetNotebookStatsQueryKey(activeNotebookId) });
          setNoteToDelete(null);
        },
        onError: (error) => {
          toast.error(error.message || 'Failed to delete note');
          setNoteToDelete(null);
        },
      },
    );
  };

  const handleReindexNote = (noteId: string) => {
    const activeNotebookId = notebookId;
    if (!activeNotebookId) return;

    embedNote.mutate(
      { noteId },
      {
        onSuccess: () => {
          toast.success('Note re-indexed');
          queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(activeNotebookId) });
          queryClient.invalidateQueries({ queryKey: getGetNotebookStatsQueryKey(activeNotebookId) });
        },
        onError: (error) => toast.error(error.message || 'Failed to re-index note'),
      },
    );
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files?.length || !notebookId) return;

    const fileArray = Array.from(files);
    setIsProcessingUpload(true);

    for (const file of fileArray) {
      const fileId = `${file.name}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      const previewUrl = URL.createObjectURL(file);

      setUploadedOcrFiles((prev) => [
        {
          id: fileId,
          name: file.name,
          size: file.size,
          previewUrl,
          status: 'extracting',
        },
        ...prev,
      ]);

      try {
        let mimeType = file.type || 'image/jpeg';
        if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'].includes(mimeType)) {
          const lowerName = file.name.toLowerCase();
          if (lowerName.endsWith('.pdf')) mimeType = 'application/pdf';
          else if (lowerName.endsWith('.png')) mimeType = 'image/png';
          else if (lowerName.endsWith('.webp')) mimeType = 'image/webp';
          else if (lowerName.endsWith('.gif')) mimeType = 'image/gif';
          else mimeType = 'image/jpeg';
        }

        const imageBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const value = String(reader.result ?? '');
            resolve(value.includes(',') ? value.split(',')[1] ?? '' : value);
          };
          reader.onerror = () => reject(new Error('Could not read file'));
          reader.readAsDataURL(file);
        });

        const result = await ocrImage.mutateAsync({
          data: {
            image_base64: imageBase64,
            mime_type: mimeType,
          },
        });

        if (!result.text.trim()) {
          throw new Error('Could not extract clear text from image. Please try uploading a higher resolution image.');
        }

        const noteTitle = file.name.replace(/\.[^.]+$/, '') || 'OCR Note';
        const newNote = await createNote.mutateAsync({
          notebookId,
          data: {
            title: noteTitle,
            content: `<p>${result.text.replace(/\n/g, '<br />')}</p>`,
            plain_text: result.text,
          },
        });

        setSelectedNoteId(newNote.id);
        queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(notebookId) });
        queryClient.invalidateQueries({ queryKey: getGetNotebookStatsQueryKey(notebookId) });
        toast.success(`Extracted text from "${file.name}" into note "${noteTitle}"`);

        setUploadedOcrFiles((prev) =>
          prev.map((item) =>
            item.id === fileId
              ? { ...item, status: 'success', noteId: newNote.id }
              : item
          )
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : 'OCR upload failed';
        toast.error(message);
        setUploadedOcrFiles((prev) =>
          prev.map((item) =>
            item.id === fileId
              ? { ...item, status: 'error', errorMessage: message }
              : item
          )
        );
      }
    }

    setIsProcessingUpload(false);
  };

  const sendChatMessage = async (prompt: string) => {
    if (!notebookId || !prompt.trim() || isChatSending) return;

    const userMessage = prompt.trim();
    setIsChatSending(true);
    setMessages((current) => [...current, { role: 'user', content: userMessage }, { role: 'assistant', content: '' }]);
    setChatInput('');

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({
          notebook_id: notebookId,
          message: userMessage,
          history: messages.slice(-6).map((message) => ({ role: message.role, content: message.content })),
        }),
      });

      if (!response.ok || !response.body) {
        const errorText = await response.text();
        throw new Error(errorText || 'Chat request failed');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let eventSeparatorIndex = buffer.indexOf('\n\n');
        while (eventSeparatorIndex !== -1) {
          const event = buffer.slice(0, eventSeparatorIndex).trim();
          buffer = buffer.slice(eventSeparatorIndex + 2);
          eventSeparatorIndex = buffer.indexOf('\n\n');

          const dataLine = event
            .split('\n')
            .find((line) => line.startsWith('data: '))
            ?.slice(6);

          if (!dataLine) continue;

          const payload = JSON.parse(dataLine) as
            | { type: 'citations'; citations: NonNullable<ChatMessage['citations']> }
            | { type: 'token'; content: string }
            | { type: 'error'; error: string }
            | { type: 'done' };

          if (payload.type === 'token') {
            setMessages((current) => {
              const next = [...current];
              const last = next[next.length - 1];
              if (last?.role === 'assistant') {
                last.content += payload.content;
              }
              return next;
            });
          }

          if (payload.type === 'citations') {
            setMessages((current) => {
              const next = [...current];
              const last = next[next.length - 1];
              if (last?.role === 'assistant') {
                last.citations = payload.citations;
              }
              return next;
            });
          }

          if (payload.type === 'error') {
            setMessages((current) => {
              const next = [...current];
              const last = next[next.length - 1];
              if (last?.role === 'assistant') {
                last.content = payload.error;
              }
              return next;
            });
          }
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Chat request failed';
      toast.error(message);
      setMessages((current) => {
        const next = [...current];
        const last = next[next.length - 1];
        if (last?.role === 'assistant' && !last.content) {
          last.content = message;
        }
        return next;
      });
    } finally {
      setIsChatSending(false);
    }
  };

  const quickPrompts = [
    'Summarize the key ideas in this notebook.',
    'Extract doubts and questions I should review.',
    'List concrete action items from the notes.',
  ];

  if (!notebookId) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-6">
        <Card className="w-full max-w-md border-border/70 shadow-sm">
          <CardHeader>
            <CardTitle>Notebook not found</CardTitle>
            <CardDescription>The route is missing a notebook id.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild>
              <Link href="/dashboard">Back to dashboard</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (notebookQuery.isLoading || notesQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  const noteSidebar = (
    <div className="flex h-full min-h-0 flex-col border-r bg-card/60">
      <div className="border-b p-4">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Notebook</p>
              <h2 className="text-lg font-semibold">{notebookTitle}</h2>
            </div>
            <Button size="icon" variant="ghost" onClick={handleCreateNote} disabled={createNote.isPending}>
              {createNote.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            </Button>
          </div>

          <label className="flex cursor-pointer flex-col gap-2 rounded-xl border border-dashed bg-muted/20 p-3 text-sm text-muted-foreground hover:bg-muted/40">
            <span className="font-medium text-foreground">OCR upload</span>
            <span>Drop an image or PDF here, or click to upload. Text is extracted into a new note.</span>
            <input
              type="file"
              multiple
              accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.pdf,application/pdf"
              className="hidden"
              onChange={(event) => {
                void handleUploadFiles(event.target.files);
                event.currentTarget.value = '';
              }}
              disabled={isProcessingUpload}
            />
          </label>

          {uploadedOcrFiles.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Uploaded OCR Files</span>
                <button
                  type="button"
                  onClick={() => setUploadedOcrFiles([])}
                  className="text-xs text-muted-foreground hover:text-foreground underline"
                >
                  Clear all
                </button>
              </div>
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {uploadedOcrFiles.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-lg border bg-background p-2 text-xs shadow-sm"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <img
                        src={item.previewUrl}
                        alt={item.name}
                        className="h-9 w-9 shrink-0 rounded object-cover border"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-foreground">{item.name}</p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          {item.status === 'extracting' && (
                            <span className="flex items-center gap-1 text-primary">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              Extracting...
                            </span>
                          )}
                          {item.status === 'success' && (
                            <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 className="h-3 w-3" />
                              Extracted
                            </span>
                          )}
                          {item.status === 'error' && (
                            <span className="flex items-center gap-1 text-destructive" title={item.errorMessage}>
                              <AlertCircle className="h-3 w-3" />
                              Failed
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.status === 'success' && item.noteId && (
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-7 px-2 text-[11px]"
                          onClick={() => selectNote(item.noteId!)}
                        >
                          View Note
                        </Button>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 text-muted-foreground hover:text-foreground"
                        onClick={() =>
                          setUploadedOcrFiles((prev) => prev.filter((f) => f.id !== item.id))
                        }
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <ScrollArea className="flex-1">
        <div className="space-y-2 p-3">
          {notes.length === 0 ? (
            <div className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
              Add a note to start writing.
            </div>
          ) : (
            notes.map((note) => {
              const active = note.id === selectedNote?.id;
              return (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => selectNote(note.id)}
                  className={`w-full rounded-xl border p-3 text-left transition ${active ? 'border-primary bg-primary/5 shadow-sm' : 'border-border/70 bg-background hover:bg-muted/60'}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{note.title}</p>
                      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                        {stripHtml(note.content || note.plain_text || 'No content yet.')}
                      </p>
                    </div>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="shrink-0 text-destructive hover:text-destructive"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleDeleteNote(note.id);
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="mt-3 flex items-center gap-2">
                    <Button size="sm" variant="outline" onClick={(event) => {
                      event.stopPropagation();
                      handleReindexNote(note.id);
                    }} disabled={embedNote.isPending}>
                      {embedNote.isPending ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : null}
                      Re-index
                    </Button>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </ScrollArea>
    </div>
  );

  const chatPanel = (
    <div className="flex h-full min-h-0 flex-col border-l bg-card/60">
      <div className="border-b p-4">
        <div className="flex items-center gap-2">
          <Bot className="h-5 w-5 text-primary" />
          <h3 className="font-semibold">AI copilot</h3>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">Grounded responses from this notebook only.</p>
      </div>

      <div className="border-b p-4">
        <div className="flex flex-wrap gap-2">
          {quickPrompts.map((prompt) => (
            <Button key={prompt} type="button" variant="secondary" size="sm" onClick={() => sendChatMessage(prompt)}>
              <Sparkles className="mr-2 h-3.5 w-3.5" />
              {prompt}
            </Button>
          ))}
        </div>
      </div>

      <ScrollArea className="flex-1">
        <div className="space-y-4 p-4">
          {messages.map((message, index) => (
            <div key={`${message.role}-${index}`} className={`space-y-2 ${message.role === 'user' ? 'ml-8' : 'mr-2'}`}>
              <div className={`rounded-2xl border px-4 py-3 text-sm leading-6 ${message.role === 'user' ? 'border-primary/20 bg-primary text-primary-foreground' : 'border-border/70 bg-background'}`}>
                {message.content || (message.role === 'assistant' ? 'Thinking...' : '')}
              </div>
              {message.citations?.length ? (
                <div className="flex flex-wrap gap-2">
                  {message.citations.map((citation) => (
                    <button
                      key={citation.note_id}
                      type="button"
                      onClick={() => {
                        const note = notes.find((candidate) => candidate.id === citation.note_id);
                        if (note) {
                          selectNote(note.id);
                        }
                      }}
                      className="inline-flex items-center gap-2 rounded-full border bg-muted px-3 py-1 text-xs text-muted-foreground hover:text-foreground"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      {citation.title}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </ScrollArea>

      <form
        className="border-t p-4"
        onSubmit={(event) => {
          event.preventDefault();
          void sendChatMessage(chatInput);
        }}
      >
        <div className="flex gap-2">
          <Input
            value={chatInput}
            onChange={(event) => setChatInput(event.target.value)}
            placeholder="Ask about the notebook..."
            disabled={isChatSending}
          />
          <Button type="submit" disabled={isChatSending || !chatInput.trim()}>
            {isChatSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
      </form>
    </div>
  );

  return (
    <div className="flex h-screen max-h-screen overflow-hidden flex-col bg-background">
      <header className="border-b bg-card/80 backdrop-blur">
        <div className="flex items-center justify-between gap-3 px-4 py-3 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => setLocation('/dashboard')}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-lg font-semibold">{notebookTitle}</h1>
                <Badge variant="secondary">{statsQuery.data?.note_count ?? notes.length} notes</Badge>
              </div>
              <p className="text-sm text-muted-foreground">
                {statsQuery.data ? `${statsQuery.data.word_count} words indexed` : 'Writing workspace'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isMobile ? (
              <Sheet open={isNotesOpen} onOpenChange={setIsNotesOpen}>
                <SheetTrigger asChild>
                  <Button variant="outline" size="sm">
                    <PanelLeft className="mr-2 h-4 w-4" />
                    Notes
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="p-0">
                  <SheetHeader className="sr-only">
                    <SheetTitle>Notes</SheetTitle>
                  </SheetHeader>
                  {noteSidebar}
                </SheetContent>
              </Sheet>
            ) : null}

            {isMobile ? (
              <Sheet open={isChatOpen} onOpenChange={setIsChatOpen}>
                <SheetTrigger asChild>
                  <Button variant="outline" size="sm">
                    <MessageSquare className="mr-2 h-4 w-4" />
                    AI
                  </Button>
                </SheetTrigger>
                <SheetContent className="p-0">
                  <SheetHeader className="sr-only">
                    <SheetTitle>AI copilot</SheetTitle>
                  </SheetHeader>
                  {chatPanel}
                </SheetContent>
              </Sheet>
            ) : null}

            <Link href="/settings">
              <Button variant="ghost" size="sm">
                <MoreVertical className="h-4 w-4" />
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {!isMobile ? (
          <ResizablePanelGroup direction="horizontal" className="h-full w-full">
            <ResizablePanel defaultSize={20} minSize={14} maxSize={35}>
              {noteSidebar}
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize={55} minSize={30}>
              <main className="min-h-0 h-full overflow-y-auto p-4 lg:p-6">
                <div className="mx-auto flex max-w-4xl flex-col gap-4">
                  <Card className="border-border/70 shadow-sm">
                    <CardHeader className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <CardTitle className="font-serif text-2xl">Editor</CardTitle>
                          <CardDescription>Draft, refine, and let the notebook auto-save your changes.</CardDescription>
                        </div>
                        <div className="flex items-center gap-3">
                          <SaveIndicator status={saveStatus} />
                          <Button
                            type="button"
                            size="sm"
                            onClick={handleManualSave}
                            disabled={saveStatus === 'saving'}
                            className="gap-1.5 shadow-sm"
                          >
                            {saveStatus === 'saving' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Save className="h-3.5 w-3.5" />
                            )}
                            Save
                          </Button>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="note-title">Title</Label>
                        <Input
                          id="note-title"
                          value={titleDraft}
                          onChange={(event) => {
                            setTitleDraft(event.target.value);
                            setSaveStatus('saving');
                          }}
                          placeholder="Note title"
                        />
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-4">
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" variant="outline" size="sm" onClick={() => editor?.chain().focus().toggleBold().run()}>
                          Bold
                        </Button>
                        <Button type="button" variant="outline" size="sm" onClick={() => editor?.chain().focus().toggleItalic().run()}>
                          Italic
                        </Button>
                        <Button type="button" variant="outline" size="sm" onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}>
                          H2
                        </Button>
                        <Button type="button" variant="outline" size="sm" onClick={() => editor?.chain().focus().toggleCodeBlock().run()}>
                          Code block
                        </Button>
                        <Button type="button" variant="outline" size="sm" onClick={() => editor?.chain().focus().setHorizontalRule().run()}>
                          Rule
                        </Button>
                        <Button type="button" variant="secondary" size="sm" onClick={() => handleReindexNote(selectedNote?.id ?? '')} disabled={!selectedNote || embedNote.isPending}>
                          {embedNote.isPending ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : null}
                          Re-index note
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => selectedNote && handleDeleteNote(selectedNote.id)}
                          disabled={!selectedNote || deleteNote.isPending}
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                          Delete note
                        </Button>
                      </div>

                      <Separator />

                      <div className="rounded-2xl border border-border/70 bg-background p-1">
                        <EditorContent editor={editor} />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed bg-muted/30 p-4 text-sm text-muted-foreground">
                        <span>{selectedNote ? `Editing ${selectedNote.title}` : 'No note selected yet'}</span>
                        <span>{selectedNote?.is_embedded ? 'Indexed for AI search' : 'Waiting for embedding'}</span>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </main>
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize={25} minSize={15} maxSize={45}>
              {chatPanel}
            </ResizablePanel>
          </ResizablePanelGroup>
        ) : (
          <main className="min-h-0 h-full w-full overflow-y-auto p-4">
            <div className="mx-auto flex max-w-4xl flex-col gap-4">
              <Card className="border-border/70 shadow-sm">
                <CardHeader className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <CardTitle className="font-serif text-2xl">Editor</CardTitle>
                      <CardDescription>Draft, refine, and let the notebook auto-save your changes.</CardDescription>
                    </div>
                    <div className="flex items-center gap-3">
                      <SaveIndicator status={saveStatus} />
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleManualSave}
                        disabled={saveStatus === 'saving'}
                        className="gap-1.5 shadow-sm"
                      >
                        {saveStatus === 'saving' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        Save
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="note-title">Title</Label>
                    <Input
                      id="note-title"
                      value={titleDraft}
                      onChange={(event) => {
                        setTitleDraft(event.target.value);
                        setSaveStatus('saving');
                      }}
                      placeholder="Note title"
                    />
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => editor?.chain().focus().toggleBold().run()}>
                      Bold
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => editor?.chain().focus().toggleItalic().run()}>
                      Italic
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}>
                      H2
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => editor?.chain().focus().toggleCodeBlock().run()}>
                      Code block
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => editor?.chain().focus().setHorizontalRule().run()}>
                      Rule
                    </Button>
                    <Button type="button" variant="secondary" size="sm" onClick={() => handleReindexNote(selectedNote?.id ?? '')} disabled={!selectedNote || embedNote.isPending}>
                      {embedNote.isPending ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : null}
                      Re-index note
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => selectedNote && handleDeleteNote(selectedNote.id)}
                      disabled={!selectedNote || deleteNote.isPending}
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                      Delete note
                    </Button>
                  </div>

                  <Separator />

                  <div className="rounded-2xl border border-border/70 bg-background p-1">
                    <EditorContent editor={editor} />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed bg-muted/30 p-4 text-sm text-muted-foreground">
                    <span>{selectedNote ? `Editing ${selectedNote.title}` : 'No note selected yet'}</span>
                    <span>{selectedNote?.is_embedded ? 'Indexed for AI search' : 'Waiting for embedding'}</span>
                  </div>
                </CardContent>
              </Card>
            </div>
          </main>
        )}
      </div>

      <AlertDialog open={!!noteToDelete} onOpenChange={(open) => !open && setNoteToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Note</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this note? This action cannot be undone and will permanently remove the note and its embeddings from your notebook.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteNote.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirmDeleteNote();
              }}
              disabled={deleteNote.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteNote.isPending ? 'Deleting...' : 'Delete Note'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}