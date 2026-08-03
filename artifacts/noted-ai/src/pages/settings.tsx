import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { useGetProfile, useUpdateProfile } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { ArrowLeft, Check, KeyRound, Settings2, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';

export default function SettingsPage() {
  const { data: profile, isLoading } = useGetProfile();
  const updateProfile = useUpdateProfile();

  const [mode, setMode] = useState<'standard' | 'power'>('standard');
  const [geminiKey, setGeminiKey] = useState('');
  const [openaiKey, setOpenaiKey] = useState('');
  const [claudeKey, setClaudeKey] = useState('');
  const [hasClaudeSaved, setHasClaudeSaved] = useState(() => !!localStorage.getItem('byok_claude_key'));

  useEffect(() => {
    if (!profile) return;
    setMode(profile.has_byok_gemini || profile.has_byok_openai || hasClaudeSaved ? 'power' : 'standard');
  }, [profile, hasClaudeSaved]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    if (mode === 'power') {
      if (claudeKey.trim()) {
        localStorage.setItem('byok_claude_key', claudeKey.trim());
        setHasClaudeSaved(true);
      }
    } else {
      localStorage.removeItem('byok_claude_key');
      setHasClaudeSaved(false);
    }

    updateProfile.mutate(
      {
        data: {
          byok_gemini_key: mode === 'power' ? geminiKey.trim() || null : null,
          byok_openai_key: mode === 'power' ? openaiKey.trim() || null : null,
        },
      },
      {
        onSuccess: () => {
          toast.success('Settings saved');
          setGeminiKey('');
          setOpenaiKey('');
          setClaudeKey('');
        },
        onError: (error) => {
          toast.error(error.message || 'Failed to save settings');
        },
      },
    );
  };

  const verifyKey = async (provider: 'openai' | 'gemini' | 'claude', key: string) => {
    if (!key.trim()) return;

    const {
      data: { session },
    } = await supabase.auth.getSession();

    const response = await fetch('/api/me/verify-key', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
      },
      body: JSON.stringify({ provider, key }),
    });

    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) {
      throw new Error(payload.error || `${provider} verification failed`);
    }
  };

  const handleVerify = async () => {
    try {
      const checks: Array<Promise<void>> = [];
      if (geminiKey.trim()) checks.push(verifyKey('gemini', geminiKey));
      if (openaiKey.trim()) checks.push(verifyKey('openai', openaiKey));
      if (claudeKey.trim()) checks.push(verifyKey('claude', claudeKey));

      if (!checks.length) {
        toast.error('Add at least one key to verify.');
        return;
      }

      await Promise.all(checks);
      toast.success('Key verification succeeded');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Key verification failed');
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card/80 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <Link href="/dashboard" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-4 w-4" />
              Dashboard
            </Link>
            <Separator orientation="vertical" className="h-6" />
            <div>
              <p className="text-sm text-muted-foreground">Workspace</p>
              <h1 className="text-lg font-semibold">Settings</h1>
            </div>
          </div>
          <Badge variant={mode === 'power' ? 'default' : 'secondary'} className="gap-1">
            {mode === 'power' ? <KeyRound className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
            {mode === 'power' ? 'BYOK mode' : 'OAuth mode'}
          </Badge>
        </div>
      </header>

      <main className="mx-auto grid max-w-5xl gap-6 px-6 py-8 lg:grid-cols-[1.2fr_0.8fr]">
        <Card className="border-border/70 shadow-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Settings2 className="h-5 w-5 text-primary" />
              AI access
            </CardTitle>
            <CardDescription>
              Switch between the default OAuth-backed experience and your own API keys. Keys are stored encrypted on save.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="space-y-6" onSubmit={handleSave}>
              <div className="flex items-center justify-between rounded-xl border bg-muted/40 px-4 py-3">
                <div>
                  <p className="font-medium">Power User mode</p>
                  <p className="text-sm text-muted-foreground">Enable personal Gemini, OpenAI, and Claude keys.</p>
                </div>
                <Switch checked={mode === 'power'} onCheckedChange={(checked) => setMode(checked ? 'power' : 'standard')} />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="gemini-key">Gemini API key</Label>
                  <a
                    href="https://aistudio.google.com/app/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-primary underline hover:text-primary/80"
                  >
                    Get a Gemini key &rarr;
                  </a>
                </div>
                <Input
                  id="gemini-key"
                  type="password"
                  placeholder="AIza..."
                  value={geminiKey}
                  onChange={(e) => setGeminiKey(e.target.value)}
                  disabled={mode !== 'power'}
                />
                <p className="text-xs text-muted-foreground">
                  Create a free Gemini API key in Google AI Studio to power fast chat and OCR.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="openai-key">OpenAI (ChatGPT) API key</Label>
                  <a
                    href="https://platform.openai.com/api-keys"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-primary underline hover:text-primary/80"
                  >
                    Get an OpenAI key &rarr;
                  </a>
                </div>
                <Input
                  id="openai-key"
                  type="password"
                  placeholder="sk-..."
                  value={openaiKey}
                  onChange={(e) => setOpenaiKey(e.target.value)}
                  disabled={mode !== 'power'}
                />
                <p className="text-xs text-muted-foreground">
                  Create an OpenAI API key in the OpenAI platform dashboard for ChatGPT models.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="claude-key">Claude (Anthropic) API key</Label>
                  <a
                    href="https://console.anthropic.com/settings/keys"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-primary underline hover:text-primary/80"
                  >
                    Get a Claude key &rarr;
                  </a>
                </div>
                <Input
                  id="claude-key"
                  type="password"
                  placeholder="sk-ant-..."
                  value={claudeKey}
                  onChange={(e) => setClaudeKey(e.target.value)}
                  disabled={mode !== 'power'}
                />
                <p className="text-xs text-muted-foreground">
                  Create an Anthropic API key in the Anthropic Console for Claude AI models.
                </p>
              </div>

              <div className="flex flex-wrap gap-3">
                <Button type="submit" disabled={updateProfile.isPending}>
                  {updateProfile.isPending ? 'Saving...' : 'Save settings'}
                </Button>
                <Button type="button" variant="outline" onClick={handleVerify}>Verify key</Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card className="border-border/70 shadow-sm">
            <CardHeader>
              <CardTitle className="text-base">Current status</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Account</span>
                <span className="font-medium">{profile?.email}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Gemini</span>
                <span className="inline-flex items-center gap-2 font-medium">
                  {profile?.has_byok_gemini ? <Check className="h-4 w-4 text-primary" /> : null}
                  {profile?.has_byok_gemini ? 'Saved' : 'OAuth default'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">OpenAI</span>
                <span className="inline-flex items-center gap-2 font-medium">
                  {profile?.has_byok_openai ? <Check className="h-4 w-4 text-primary" /> : null}
                  {profile?.has_byok_openai ? 'Saved' : 'OAuth default'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Claude</span>
                <span className="inline-flex items-center gap-2 font-medium">
                  {hasClaudeSaved ? <Check className="h-4 w-4 text-primary" /> : null}
                  {hasClaudeSaved ? 'Saved' : 'OAuth default'}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card className="border-border/70 shadow-sm">
            <CardHeader>
              <CardTitle className="text-base">How it works</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              <p>Stored keys are encrypted before they reach the database.</p>
              <p>If you clear the fields and save, the app falls back to the default workspace credentials.</p>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}