import { useState, useEffect } from 'react';
import { useLocation } from 'wouter';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';
import {
  BookOpen,
  Mail,
  Chrome,
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  Sparkles,
  FileText,
  Search,
  ShieldCheck,
} from 'lucide-react';

export default function Login() {
  const [, setLocation] = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSignUp, setIsSignUp] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  // Verification link state
  const [step, setStep] = useState<'auth' | 'verify_email'>('auth');
  const [authError, setAuthError] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(null);

  useEffect(() => {
    const handlePageRestore = () => {
      setLoading(false);
      setIsGoogleLoading(false);
    };
    window.addEventListener('pageshow', handlePageRestore);
    window.addEventListener('focus', handlePageRestore);
    return () => {
      window.removeEventListener('pageshow', handlePageRestore);
      window.removeEventListener('focus', handlePageRestore);
    };
  }, []);

  useEffect(() => {
    // Check if already logged in
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) {
        setLocation('/dashboard');
      }
    });

    // Listen for auth state change (e.g. after clicking verification link in email)
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (session || event === 'SIGNED_IN') {
        setLocation('/dashboard');
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [setLocation]);

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setAuthError(null);
    setGoogleError(null);

    try {
      if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({ email, password });

        if (error) {
          if (
            error.message.toLowerCase().includes('already registered') ||
            error.message.toLowerCase().includes('already exists')
          ) {
            const existsMsg = 'An account with this email address already exists. Please sign in instead.';
            setAuthError(existsMsg);
            toast.error(existsMsg);
            setIsSignUp(false);
            return;
          }
          throw error;
        }

        // Check for Supabase existing user identity check (identities array is empty for existing users)
        if (data.user && data.user.identities && data.user.identities.length === 0) {
          const existsMsg = 'An account with this email address already exists. Please sign in instead.';
          setAuthError(existsMsg);
          toast.error(existsMsg);
          setIsSignUp(false);
          return;
        }

        // If email confirmation link is required by Supabase
        if (data.user && !data.session) {
          toast.success('Verification email sent! Please check your inbox.');
          setStep('verify_email');
        } else {
          toast.success('Account created and signed in successfully!');
          setLocation('/dashboard');
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) {
          if (
            error.message.toLowerCase().includes('invalid login credentials') ||
            error.message.toLowerCase().includes('user not found')
          ) {
            const notFoundMsg =
              'No account found with these credentials, or the password is incorrect. Please check your details or create a new account.';
            setAuthError(notFoundMsg);
            toast.error(notFoundMsg);
            return;
          }
          throw error;
        }
        toast.success('Signed in successfully');
        setLocation('/dashboard');
      }
    } catch (error: unknown) {
      if (error instanceof Error) {
        setAuthError(error.message);
        toast.error(error.message);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCheckStatus = async () => {
    setLoading(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session) {
        toast.success('Email verified! Welcome to Noesis.');
        setLocation('/dashboard');
      } else {
        toast.info('Verification pending. Please check your email and click the verification link.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResendEmail = async () => {
    setLoading(true);
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email,
      });
      if (error) throw error;
      toast.success('Verification email resent to your inbox.');
    } catch (error: unknown) {
      if (error instanceof Error) {
        toast.error(error.message);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleAuth = async () => {
    setLoading(true);
    setGoogleError(null);
    setAuthError(null);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/dashboard`,
        },
      });
      if (error) throw error;
    } catch (error: unknown) {
      if (error instanceof Error) {
        const msg = error.message;
        toast.error(msg);
        if (msg.toLowerCase().includes('not enabled') || msg.toLowerCase().includes('unsupported provider')) {
          setGoogleError(
            'Google OAuth is disabled in your Supabase Dashboard. Enable it under Authentication → Providers → Google.'
          );
        }
      }
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full bg-background flex">
      {/* Left side - branding */}
      <div className="hidden lg:flex lg:w-1/2 bg-primary p-12 flex-col justify-between relative overflow-hidden text-primary-foreground">
        {/* Architectural repeating line texture */}
        <div className="absolute inset-0 opacity-10">
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: `repeating-linear-gradient(0deg, transparent, transparent 2px, hsl(var(--primary-foreground)) 2px, hsl(var(--primary-foreground)) 3px)`,
            }}
          />
        </div>

        {/* Brand header & tagline */}
        <div className="relative z-10 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-primary-foreground/10 border border-primary-foreground/20 flex items-center justify-center shadow-sm">
              <BookOpen className="w-7 h-7 text-primary-foreground" />
            </div>
            <div>
              <h1 className="text-3xl font-serif font-bold tracking-tight">Noesis</h1>
              <p className="text-xs uppercase tracking-widest font-medium text-primary-foreground/70">
                Knowledge, understood.
              </p>
            </div>
          </div>
        </div>

        {/* Elegant Feature Showcase Cards */}
        <div className="relative z-10 space-y-3.5 max-w-md">
          <div className="text-xs uppercase tracking-wider font-semibold text-primary-foreground/60 mb-1">
            Why Noesis
          </div>

          <div className="flex items-start gap-3 p-3.5 rounded-xl bg-primary-foreground/5 border border-primary-foreground/10 hover:bg-primary-foreground/10 transition-colors">
            <div className="w-9 h-9 rounded-lg bg-primary-foreground/10 flex items-center justify-center shrink-0 mt-0.5">
              <Sparkles className="w-5 h-5 text-primary-foreground" />
            </div>
            <div>
              <h3 className="font-semibold text-sm">Chat With Your Notes</h3>
              <p className="text-xs text-primary-foreground/80 leading-relaxed mt-0.5">
                Ask questions and get instant, accurate answers grounded in your own writing—complete with references to your original notes.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 p-3.5 rounded-xl bg-primary-foreground/5 border border-primary-foreground/10 hover:bg-primary-foreground/10 transition-colors">
            <div className="w-9 h-9 rounded-lg bg-primary-foreground/10 flex items-center justify-center shrink-0 mt-0.5">
              <FileText className="w-5 h-5 text-primary-foreground" />
            </div>
            <div>
              <h3 className="font-semibold text-sm">Focused Writing Editor</h3>
              <p className="text-xs text-primary-foreground/80 leading-relaxed mt-0.5">
                A clean, beautiful writing space designed to help you think deeply, organize ideas, and format notes effortlessly.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 p-3.5 rounded-xl bg-primary-foreground/5 border border-primary-foreground/10 hover:bg-primary-foreground/10 transition-colors">
            <div className="w-9 h-9 rounded-lg bg-primary-foreground/10 flex items-center justify-center shrink-0 mt-0.5">
              <Search className="w-5 h-5 text-primary-foreground" />
            </div>
            <div>
              <h3 className="font-semibold text-sm">Smart Image & PDF Reader</h3>
              <p className="text-xs text-primary-foreground/80 leading-relaxed mt-0.5">
                Upload screenshots, photos, or PDF documents to instantly turn them into searchable, editable text.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 p-3.5 rounded-xl bg-primary-foreground/5 border border-primary-foreground/10 hover:bg-primary-foreground/10 transition-colors">
            <div className="w-9 h-9 rounded-lg bg-primary-foreground/10 flex items-center justify-center shrink-0 mt-0.5">
              <ShieldCheck className="w-5 h-5 text-primary-foreground" />
            </div>
            <div>
              <h3 className="font-semibold text-sm">Private & Secure AI</h3>
              <p className="text-xs text-primary-foreground/80 leading-relaxed mt-0.5">
                Connect your own AI accounts (OpenAI, Claude, or Gemini) with bank-grade encryption so your data stays 100% yours.
              </p>
            </div>
          </div>
        </div>

        {/* Footer note */}
        <div className="relative z-10 text-xs text-primary-foreground/60">
          © {new Date().getFullYear()} Noesis • Intelligent Second Brain
        </div>
      </div>

      {/* Right side - auth form */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-8">
        <div className="w-full max-w-md space-y-8">
          {step === 'auth' ? (
            <>
              <div className="text-center lg:text-left">
                <div className="flex lg:hidden items-center justify-center gap-2 mb-6">
                  <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                    <BookOpen className="w-6 h-6 text-primary" />
                  </div>
                  <div className="text-left">
                    <h1 className="text-2xl font-serif font-semibold">Noesis</h1>
                    <p className="text-[10px] uppercase tracking-widest font-medium text-muted-foreground">
                      Knowledge, understood.
                    </p>
                  </div>
                </div>
                <h2 className="text-2xl font-semibold mb-2">
                  {isSignUp ? 'Create your account' : 'Welcome back'}
                </h2>
                <p className="text-muted-foreground">
                  {isSignUp ? 'Start your focused writing practice' : 'Continue your writing journey'}
                </p>
              </div>

              {googleError ? (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-700 dark:text-amber-300 flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <div className="space-y-1">
                    <p className="font-semibold">Google OAuth Provider Disabled</p>
                    <p>{googleError}</p>
                  </div>
                </div>
              ) : null}

              {authError ? (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold">{isSignUp ? 'Sign Up Notice' : 'Sign In Notice'}</p>
                    <p>{authError}</p>
                  </div>
                </div>
              ) : null}

              <div className="space-y-4">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={handleGoogleAuth}
                  disabled={loading || isGoogleLoading}
                  data-testid="button-google-auth"
                >
                  <Chrome className="w-4 h-4 mr-2" />
                  Continue with Google
                </Button>

                <div className="relative">
                  <Separator />
                  <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-background px-2 text-xs text-muted-foreground">
                    or
                  </span>
                </div>

                <form onSubmit={handleEmailAuth} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="email">Email</Label>
                    <Input
                      id="email"
                      type="email"
                      placeholder="your@email.com"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setAuthError(null);
                      }}
                      required
                      disabled={loading}
                      data-testid="input-email"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="password">Password</Label>
                    <Input
                      id="password"
                      type="password"
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setAuthError(null);
                      }}
                      required
                      disabled={loading}
                      data-testid="input-password"
                    />
                  </div>
                  <Button
                    type="submit"
                    className="w-full"
                    disabled={loading}
                    data-testid="button-submit-auth"
                  >
                    <Mail className="w-4 h-4 mr-2" />
                    {isSignUp ? 'Sign up with email' : 'Sign in with email'}
                  </Button>
                </form>

                <div className="text-center text-sm">
                  <button
                    type="button"
                    onClick={() => {
                      setIsSignUp(!isSignUp);
                      setAuthError(null);
                      setGoogleError(null);
                    }}
                    className="text-primary hover:underline"
                    disabled={loading}
                    data-testid="button-toggle-auth-mode"
                  >
                    {isSignUp ? 'Already have an account? Sign in' : "Don't have an account? Sign up"}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-6 animate-in fade-in-50 duration-200">
              <div className="text-center lg:text-left space-y-2">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-primary/10 text-primary mb-2">
                  <Mail className="w-6 h-6" />
                </div>
                <h2 className="text-2xl font-semibold">Verify your Email</h2>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  We've sent a verification link to <span className="font-medium text-foreground">{email}</span>. Please click the link in your email to activate your account.
                </p>
              </div>

              <div className="rounded-lg border bg-card p-4 space-y-3 text-sm">
                <div className="flex items-center gap-2 text-primary font-medium">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Automatic redirect enabled</span>
                </div>
                <p className="text-muted-foreground text-xs">
                  Once you click the link in your email, you will be automatically redirected to your Noesis dashboard.
                </p>
              </div>

              <div className="space-y-3">
                <Button
                  type="button"
                  className="w-full"
                  onClick={handleCheckStatus}
                  disabled={loading}
                  data-testid="button-check-status"
                >
                  I've verified my email — continue
                </Button>

                <div className="flex items-center justify-between text-xs pt-2">
                  <button
                    type="button"
                    onClick={handleResendEmail}
                    className="text-primary hover:underline"
                    disabled={loading}
                  >
                    Resend verification email
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStep('auth');
                      setAuthError(null);
                    }}
                    className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
                    disabled={loading}
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to login
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
