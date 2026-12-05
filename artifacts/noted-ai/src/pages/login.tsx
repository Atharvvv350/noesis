import { useState, useEffect } from 'react';
import { useLocation } from 'wouter';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/resilience';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';
import {
  BookOpen,
  Mail,
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
} from 'lucide-react';

function GoogleMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d="M21.8 12.23c0-.72-.06-1.41-.18-2.07H12v3.92h5.49a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.05-4.4 3.05-7.49Z" />
      <path d="M12 22c2.75 0 5.06-.91 6.75-2.48l-3.3-2.56c-.91.61-2.08.98-3.45.98-2.65 0-4.9-1.79-5.7-4.2H2.89v2.64A10 10 0 0 0 12 22Z" />
      <path d="M6.3 13.74a6 6 0 0 1 0-3.48V7.62H2.89a10 10 0 0 0 0 8.76l3.41-2.64Z" />
      <path d="M12 6.06c1.5 0 2.84.52 3.9 1.53l2.92-2.92C17.05 3.03 14.75 2 12 2a10 10 0 0 0-9.11 5.62l3.41 2.64c.8-2.41 3.05-4.2 5.7-4.2Z" />
    </svg>
  );
}

// Require a real domain + at least a 2-letter TLD (e.g. .com, .in, .org)
const STRICT_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/;

type AuthStep = 'auth' | 'verify_email' | 'forgot_password' | 'reset_password';

function isValidEmail(value: string): boolean {
  return STRICT_EMAIL_REGEX.test(value.trim());
}

export default function Login() {
  const [, setLocation] = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSignUp, setIsSignUp] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  const [step, setStep] = useState<AuthStep>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('mode') === 'recovery' ? 'reset_password' : 'auth';
  });
  const [authError, setAuthError] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);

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
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const isRecoveryMode = params.get('mode') === 'recovery';

    const oauthError =
      params.get('error_description') ||
      hashParams.get('error_description') ||
      params.get('error') ||
      hashParams.get('error');

    if (oauthError) {
      const readableError = decodeURIComponent(oauthError.replace(/\+/g, ' '));
      setAuthError(readableError);
      toast.error(readableError);
      window.history.replaceState({}, '', window.location.pathname);
    }

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session && !isRecoveryMode) {
        setLocation('/dashboard');
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setStep('reset_password');
        return;
      }
      if ((session || event === 'SIGNED_IN') && !isRecoveryMode && step !== 'reset_password') {
        setLocation('/dashboard');
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [setLocation, step]);

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || isGoogleLoading) return;
    setAuthError(null);
    setGoogleError(null);

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const offlineMsg = 'You appear to be offline. Reconnect to sign in.';
      setAuthError(offlineMsg);
      toast.error(offlineMsg);
      return;
    }

    const trimmedEmail = email.trim();
    if (!isValidEmail(trimmedEmail)) {
      const msg = 'Please enter a valid email address including a domain (e.g., name@example.com).';
      setAuthError(msg);
      toast.error(msg);
      return;
    }

    if (password.length < 6) {
      const msg = 'Password must be at least 6 characters long.';
      setAuthError(msg);
      toast.error(msg);
      return;
    }

    setLoading(true);

    try {
      if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({ email: trimmedEmail, password });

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

        if (data.user && data.user.identities && data.user.identities.length === 0) {
          const existsMsg = 'An account with this email address already exists. Please sign in instead.';
          setAuthError(existsMsg);
          toast.error(existsMsg);
          setIsSignUp(false);
          return;
        }

        if (data.user && !data.session) {
          toast.success('Verification email sent! Please check your inbox.');
          setStep('verify_email');
        } else {
          toast.success('Account created and signed in successfully!');
          setLocation('/dashboard');
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: trimmedEmail, password });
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
      const msg = getErrorMessage(error, 'Authentication failed. Please try again.');
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || isGoogleLoading) return;
    setAuthError(null);

    const trimmedEmail = email.trim();
    if (!isValidEmail(trimmedEmail)) {
      const msg = 'Please enter a valid email address including a domain (e.g., name@example.com).';
      setAuthError(msg);
      toast.error(msg);
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
        redirectTo: `${window.location.origin}/login?mode=recovery`,
      });
      if (error) throw error;
      setResetSent(true);
      toast.success('Password reset link sent! Check your email.');
    } catch (error: unknown) {
      const msg = getErrorMessage(error, 'Failed to send reset email');
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || isGoogleLoading) return;
    setAuthError(null);

    if (password.length < 6) {
      const msg = 'New password must be at least 6 characters long.';
      setAuthError(msg);
      toast.error(msg);
      return;
    }

    if (password !== confirmPassword) {
      const msg = 'Passwords do not match.';
      setAuthError(msg);
      toast.error(msg);
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      toast.success('Password updated! Redirecting to dashboard...');
      window.history.replaceState({}, '', '/login');
      setLocation('/dashboard');
    } catch (error: unknown) {
      const msg = getErrorMessage(error, 'Failed to update password');
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleCheckStatus = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const { data: refreshData } = await supabase.auth.refreshSession();
      if (refreshData?.session) {
        toast.success('Email verified! Welcome to Noesis.');
        setLocation('/dashboard');
        return;
      }
      const {
        data: { session },
        error,
      } = await supabase.auth.getSession();
      if (error) throw error;
      if (session) {
        toast.success('Email verified! Welcome to Noesis.');
        setLocation('/dashboard');
      } else {
        toast.info('Verification pending. Please check your email and click the verification link.');
      }
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Could not verify session status.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResendEmail = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
      });
      if (error) throw error;
      toast.success('Verification email resent to your inbox.');
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Could not resend verification email.'));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleAuth = async () => {
    if (loading || isGoogleLoading) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const offlineMsg = 'You appear to be offline. Reconnect to sign in with Google.';
      setAuthError(offlineMsg);
      toast.error(offlineMsg);
      return;
    }
    setIsGoogleLoading(true);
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
      const msg = getErrorMessage(error, 'Google sign-in failed.');
      toast.error(msg);
      if (msg.toLowerCase().includes('not enabled') || msg.toLowerCase().includes('unsupported provider')) {
        setGoogleError(
          'Google sign-in is currently unavailable. Please sign in with your email and password or try again later.',
        );
      }
      setIsGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full bg-background flex">
      {/* Left side - archival study desk colophon */}
      <div className="hidden lg:flex lg:w-1/2 bg-primary p-12 flex-col justify-between relative overflow-hidden text-primary-foreground">
        <div className="relative z-10 flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-primary-foreground/10 border border-primary-foreground/20 flex items-center justify-center shadow-sm">
            <BookOpen className="w-6 h-6 text-primary-foreground" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-3xl font-serif font-bold tracking-tight">Noesis</h1>
            <p className="text-xs uppercase tracking-widest font-medium text-primary-foreground/95">
              Knowledge, understood.
            </p>
          </div>
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <div className="space-y-2.5">
            <h2 className="font-serif text-3xl font-semibold leading-tight text-balance">
              Read deeply, write cleanly, cite every idea back to your sources.
            </h2>
            <p className="text-sm text-primary-foreground/95 leading-relaxed">
              A quiet study desk pairing distraction-free prose with PDF/image extraction and strictly grounded notebook synthesis.
            </p>
          </div>

          <figure className="rounded-xl border border-primary-foreground/25 bg-primary-foreground/10 p-5 space-y-3 shadow-sm">
            <blockquote className="font-serif text-lg leading-relaxed text-primary-foreground">
              &ldquo;The Analytical Engine weaves algebraical patterns just as the Jacquard loom weaves flowers and leaves.&rdquo;
            </blockquote>
            <figcaption className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-primary-foreground/20 text-xs text-primary-foreground/95">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-primary-foreground/30 bg-primary-foreground/10 px-2.5 py-0.5 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                source: &ldquo;Menabrea Note A&rdquo;
              </span>
              <span>AES-256-GCM BYOK &amp; RLS private</span>
            </figcaption>
          </figure>
        </div>

        <div className="relative z-10 text-xs text-primary-foreground/90">
          © {new Date().getFullYear()} Noesis · Archival Second Brain
        </div>
      </div>

      {/* Right side - auth form */}
      <main className="w-full lg:w-1/2 flex items-center justify-center p-6 sm:p-8">
        <div className="w-full max-w-md space-y-8">
          {step === 'auth' && (
            <>
              <div className="text-center lg:text-left">
                <div className="flex lg:hidden items-center justify-center gap-2 mb-6">
                  <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                    <BookOpen className="w-6 h-6 text-primary" />
                  </div>
                  <div className="text-left">
                    <h1 className="text-2xl font-serif font-semibold tracking-tight">Noesis</h1>
                    <p className="text-xs font-medium text-muted-foreground">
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

              {googleError && (
                <div
                  role="alert"
                  className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-300 flex items-start gap-3"
                >
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="font-semibold">Google OAuth Provider Disabled</p>
                    <p>{googleError}</p>
                  </div>
                </div>
              )}

              {authError && (
                <div
                  role="alert"
                  className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive flex items-start gap-3"
                >
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="font-semibold">{isSignUp ? 'Sign Up Notice' : 'Sign In Notice'}</p>
                    <p>{authError}</p>
                  </div>
                </div>
              )}

              <div className="space-y-4">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full min-h-11 sm:min-h-10"
                  onClick={handleGoogleAuth}
                  disabled={loading || isGoogleLoading}
                  data-testid="button-google-auth"
                >
                  <GoogleMark className="w-4 h-4 mr-2" />
                  {isGoogleLoading ? 'Redirecting to Google...' : 'Continue with Google'}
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
                    <div className="flex items-center justify-between">
                      <Label htmlFor="password">Password</Label>
                      {!isSignUp && (
                        <button
                          type="button"
                          onClick={() => {
                            setAuthError(null);
                            setResetSent(false);
                            setStep('forgot_password');
                          }}
                          className="inline-flex min-h-8 items-center rounded px-1.5 text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          data-testid="button-forgot-password"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Input
                        id="password"
                        type={showPassword ? 'text' : 'password'}
                        placeholder={isSignUp ? 'At least 6 characters' : '••••••••'}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          setAuthError(null);
                        }}
                        required
                        disabled={loading}
                        className="pr-11 min-h-11 sm:min-h-9"
                        data-testid="input-password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        data-testid="button-toggle-password"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                      </button>
                    </div>
                    {isSignUp && (
                      <p className="text-xs text-muted-foreground">Must be at least 6 characters long.</p>
                    )}
                  </div>
                  <Button
                    type="submit"
                    className="w-full min-h-11 sm:min-h-10"
                    disabled={loading}
                    data-testid="button-submit-auth"
                  >
                    <Mail className="w-4 h-4 mr-2" aria-hidden="true" />
                    {loading
                      ? isSignUp
                        ? 'Creating account...'
                        : 'Signing in...'
                      : isSignUp
                        ? 'Sign up with email'
                        : 'Sign in with email'}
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
                    className="inline-flex min-h-10 items-center rounded px-2 py-1 text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    disabled={loading}
                    data-testid="button-toggle-auth-mode"
                  >
                    {isSignUp ? 'Already have an account? Sign in' : "Don't have an account? Sign up"}
                  </button>
                </div>
              </div>
            </>
          )}

          {step === 'verify_email' && (
            <div className="space-y-6 animate-in fade-in-50 duration-200">
              <div className="text-center lg:text-left space-y-2">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-primary/10 text-primary mb-2">
                  <Mail className="w-6 h-6" />
                </div>
                <h2 className="text-2xl font-semibold">Verify your Email</h2>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  We&apos;ve sent a verification link to <span className="font-medium text-foreground">{email}</span>. Please click the link in your email to activate your account.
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
                  I&apos;ve verified my email — continue
                </Button>

                <div className="flex items-center justify-between text-xs pt-2">
                  <button
                    type="button"
                    onClick={handleResendEmail}
                    className="inline-flex min-h-9 items-center rounded px-1.5 text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                    className="inline-flex min-h-9 items-center gap-1 rounded px-1.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    disabled={loading}
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    Back to login
                  </button>
                </div>
              </div>
            </div>
          )}

          {step === 'forgot_password' && (
            <div className="space-y-6 animate-in fade-in-50 duration-200">
              <div className="space-y-2">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-primary/10 text-primary mb-2">
                  <KeyRound className="w-6 h-6" />
                </div>
                <h2 className="text-2xl font-semibold">Reset your password</h2>
                <p className="text-sm text-muted-foreground">
                  Enter your account email and we&apos;ll send you a secure password reset link.
                </p>
              </div>

              {authError && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <p>{authError}</p>
                </div>
              )}

              {resetSent ? (
                <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 text-sm space-y-3">
                  <div className="flex items-center gap-2 font-medium text-primary">
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>Reset link sent</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Check <span className="font-medium text-foreground">{email}</span> and click the password reset link to set a new password.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={(e) => void handleForgotPassword(e)}
                      disabled={loading}
                      className="inline-flex min-h-8 items-center rounded px-1.5 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Send again
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResetSent(false);
                        setAuthError(null);
                      }}
                      disabled={loading}
                      className="inline-flex min-h-8 items-center rounded px-1.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Use a different email
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleForgotPassword} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="forgot-email">Email</Label>
                    <Input
                      id="forgot-email"
                      type="email"
                      placeholder="your@email.com"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setAuthError(null);
                      }}
                      required
                      disabled={loading}
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={loading}>
                    {loading ? 'Sending reset link...' : 'Send reset link'}
                  </Button>
                </form>
              )}

              <button
                type="button"
                onClick={() => {
                  setStep('auth');
                  setAuthError(null);
                }}
                className="inline-flex min-h-9 items-center gap-1 rounded px-1.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Back to sign in
              </button>
            </div>
          )}

          {step === 'reset_password' && (
            <div className="space-y-6 animate-in fade-in-50 duration-200">
              <div className="space-y-2">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-primary/10 text-primary mb-2">
                  <KeyRound className="w-6 h-6" />
                </div>
                <h2 className="text-2xl font-semibold">Choose a new password</h2>
                <p className="text-sm text-muted-foreground">
                  Enter your new password below to regain access to your workspace.
                </p>
              </div>

              {authError && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <p>{authError}</p>
                </div>
              )}

              <form onSubmit={handleResetPassword} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="new-password">New password</Label>
                  <div className="relative">
                    <Input
                      id="new-password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="At least 6 characters"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setAuthError(null);
                      }}
                      required
                      disabled={loading}
                      className="pr-11"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                    </button>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirm-password">Confirm new password</Label>
                  <div className="relative">
                    <Input
                      id="confirm-password"
                      type={showConfirmPassword ? 'text' : 'password'}
                      placeholder="Repeat new password"
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        setAuthError(null);
                      }}
                      required
                      disabled={loading}
                      className="pr-11"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                    >
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                    </button>
                  </div>
                </div>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? 'Updating password...' : 'Update password'}
                </Button>
              </form>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
