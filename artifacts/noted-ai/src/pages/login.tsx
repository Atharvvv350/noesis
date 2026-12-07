import { useState, useEffect, useRef } from 'react';
import { useLocation } from 'wouter';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/resilience';
import { applyThemePreference, getThemePreference } from '@/lib/preferences';
import { SpecimenDesk } from '@/components/landing/specimen-desk';
import { NoesisMark, handleTabKeyDown } from '@/components/landing/landing-primitives';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';
import {
  Mail,
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Sparkles,
  BookOpen,
  Moon,
  Sun,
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
const AUTH_MODES = ['signin', 'signup'] as const;
type AuthMode = (typeof AUTH_MODES)[number];
type AuthStep = 'auth' | 'verify_email' | 'forgot_password' | 'reset_password';

interface VerifyNotice {
  tone: 'info' | 'success' | 'error';
  text: string;
}

function isValidEmail(value: string): boolean {
  return STRICT_EMAIL_REGEX.test(value.trim());
}

function resolveIsDark(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

function isRecoveryUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  return params.get('mode') === 'recovery' || hashParams.get('type') === 'recovery';
}

function hasOauthErrorUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  return Boolean(
    params.get('error_description') ||
      hashParams.get('error_description') ||
      params.get('error') ||
      hashParams.get('error'),
  );
}

function formatAuthErrorMessage(error: unknown, fallback: string): string {
  const raw = getErrorMessage(error, fallback);
  const lower = raw.toLowerCase();
  if (lower.includes('rate limit') || lower.includes('too many requests') || lower.includes('429')) {
    return 'Too many attempts right now. Wait about a minute and try again.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network') || lower.includes('timeout')) {
    return 'Could not reach the authentication service. Check your connection and try again.';
  }
  return raw;
}

function hasStoredSupabaseSessionHint(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
        return Boolean(window.localStorage.getItem(key));
      }
    }
  } catch {
    return false;
  }
  return false;
}

export default function Login() {
  const [, setLocation] = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSignUp, setIsSignUp] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState<boolean>(
    () => !isRecoveryUrl() && !hasOauthErrorUrl() && hasStoredSupabaseSessionHint(),
  );
  const [isDark, setIsDark] = useState<boolean>(() => resolveIsDark());

  const [step, setStep] = useState<AuthStep>(() => (isRecoveryUrl() ? 'reset_password' : 'auth'));
  const stepRef = useRef<AuthStep>(step);
  stepRef.current = step;
  const didStepChangeRef = useRef(false);
  const [authTurnPhase, setAuthTurnPhase] = useState<'idle' | 'out' | 'in'>('idle');
  const authTurnTimersRef = useRef<number[]>([]);

  const [authError, setAuthError] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [newPasswordError, setNewPasswordError] = useState<string | null>(null);
  const [confirmPasswordError, setConfirmPasswordError] = useState<string | null>(null);

  const [resetSent, setResetSent] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState<VerifyNotice | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const forgotEmailInputRef = useRef<HTMLInputElement>(null);
  const newPasswordInputRef = useRef<HTMLInputElement>(null);
  const confirmPasswordInputRef = useRef<HTMLInputElement>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const syncTheme = () => setIsDark(resolveIsDark());
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('storage', syncTheme);
    return () => {
      observer.disconnect();
      window.removeEventListener('storage', syncTheme);
    };
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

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
    const recoveryRequested =
      params.get('mode') === 'recovery' || hashParams.get('type') === 'recovery';

    const oauthError =
      params.get('error_description') ||
      hashParams.get('error_description') ||
      params.get('error') ||
      hashParams.get('error');

    if (oauthError) {
      const readableError = decodeURIComponent(oauthError.replace(/\+/g, ' '));
      setAuthError(readableError);
      window.history.replaceState({}, '', window.location.pathname);
    }

    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        if (session && !recoveryRequested && stepRef.current !== 'reset_password') {
          setLocation('/dashboard');
        }
      })
      .finally(() => {
        setCheckingSession(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        didStepChangeRef.current = true;
        setCheckingSession(false);
        setStep('reset_password');
        return;
      }
      if ((session || event === 'SIGNED_IN') && !isRecoveryUrl() && stepRef.current !== 'reset_password') {
        setLocation('/dashboard');
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [setLocation]);

  useEffect(() => {
    if (!didStepChangeRef.current) return;
    didStepChangeRef.current = false;
    const timer = window.setTimeout(() => {
      if (step === 'auth') {
        emailInputRef.current?.focus();
      } else {
        stepHeadingRef.current?.focus();
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [step]);

  const toggleTheme = () => {
    const current = getThemePreference();
    const currentlyDark =
      current === 'dark' ||
      (current === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    const next = currentlyDark ? 'light' : 'dark';
    applyThemePreference(next);
    setIsDark(next === 'dark');
  };

  const clearAuthTurnTimers = () => {
    authTurnTimersRef.current.forEach((id) => window.clearTimeout(id));
    authTurnTimersRef.current = [];
  };

  useEffect(() => () => clearAuthTurnTimers(), []);

  const runAuthForwardTurn = (commitState: () => void) => {
    clearAuthTurnTimers();
    const reduced =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
    if (reduced) {
      commitState();
      return;
    }
    setAuthTurnPhase('out');
    const outTimer = window.setTimeout(() => {
      commitState();
      setAuthTurnPhase('in');
      const inTimer = window.setTimeout(() => {
        setAuthTurnPhase('idle');
      }, 310);
      authTurnTimersRef.current.push(inTimer);
    }, 150);
    authTurnTimersRef.current.push(outTimer);
  };

  const clearErrors = () => {
    setAuthError(null);
    setGoogleError(null);
    setEmailError(null);
    setPasswordError(null);
    setNewPasswordError(null);
    setConfirmPasswordError(null);
  };

  const goToAuthStep = (nextStep: AuthStep) => {
    if (nextStep === step) return;
    runAuthForwardTurn(() => {
      clearErrors();
      setVerifyNotice(null);
      didStepChangeRef.current = true;
      if (nextStep === 'auth') {
        setNewPassword('');
        setConfirmPassword('');
        if (window.location.search.includes('mode=recovery') || window.location.hash.includes('type=recovery')) {
          window.history.replaceState({}, '', '/login');
        }
      } else if (nextStep === 'forgot_password') {
        setPassword('');
        setResetSent(false);
      }
      setStep(nextStep);
    });
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || isGoogleLoading) return;
    clearErrors();

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setAuthError('You appear to be offline. Reconnect to sign in.');
      return;
    }

    const trimmedEmail = email.trim();
    let nextEmailError: string | null = null;
    let nextPasswordError: string | null = null;

    if (!trimmedEmail || !isValidEmail(trimmedEmail)) {
      nextEmailError = 'Enter a valid email address (for example, name@example.com).';
    }

    if (!password) {
      nextPasswordError = 'Enter your password.';
    } else if (isSignUp && password.length < 6) {
      nextPasswordError = 'Password must be at least 6 characters long.';
    }

    if (nextEmailError || nextPasswordError) {
      setEmailError(nextEmailError);
      setPasswordError(nextPasswordError);
      if (nextEmailError) {
        emailInputRef.current?.focus();
      } else {
        passwordInputRef.current?.focus();
      }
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
            setAuthError('An account with this email address already exists. Sign in instead.');
            setIsSignUp(false);
            return;
          }
          throw error;
        }

        if (data.user && data.user.identities && data.user.identities.length === 0) {
          setAuthError('An account with this email address already exists. Sign in instead.');
          setIsSignUp(false);
          return;
        }

        if (data.user && !data.session) {
          setPassword('');
          setVerifyNotice({
            tone: 'success',
            text: 'Verification email sent. Open the link in your inbox, then continue here.',
          });
          setResendCooldown(30);
          didStepChangeRef.current = true;
          setStep('verify_email');
        } else {
          toast.success('Account created and signed in.');
          setLocation('/dashboard');
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: trimmedEmail, password });
        if (error) {
          if (
            error.message.toLowerCase().includes('invalid login credentials') ||
            error.message.toLowerCase().includes('user not found')
          ) {
            setAuthError(
              'No account matched that email and password. Double-check your details or switch to Create account.',
            );
            return;
          }
          throw error;
        }
        toast.success('Signed in');
        setLocation('/dashboard');
      }
    } catch (error: unknown) {
      setAuthError(formatAuthErrorMessage(error, 'Authentication failed. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || isGoogleLoading || (resetSent && resendCooldown > 0)) return;
    setAuthError(null);
    setEmailError(null);

    const trimmedEmail = email.trim();
    if (!isValidEmail(trimmedEmail)) {
      setEmailError('Enter a valid email address (for example, name@example.com).');
      forgotEmailInputRef.current?.focus();
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
        redirectTo: `${window.location.origin}/login?mode=recovery`,
      });
      if (error) throw error;
      setResetSent(true);
      setResendCooldown(30);
    } catch (error: unknown) {
      setAuthError(formatAuthErrorMessage(error, 'Failed to send reset email.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || isGoogleLoading) return;
    setAuthError(null);
    setNewPasswordError(null);
    setConfirmPasswordError(null);

    let nextNewError: string | null = null;
    let nextConfirmError: string | null = null;

    if (newPassword.length < 6) {
      nextNewError = 'New password must be at least 6 characters long.';
    }
    if (!confirmPassword) {
      nextConfirmError = 'Repeat your new password to confirm.';
    } else if (newPassword !== confirmPassword) {
      nextConfirmError = 'Passwords do not match.';
    }

    if (nextNewError || nextConfirmError) {
      setNewPasswordError(nextNewError);
      setConfirmPasswordError(nextConfirmError);
      if (nextNewError) {
        newPasswordInputRef.current?.focus();
      } else {
        confirmPasswordInputRef.current?.focus();
      }
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      toast.success('Password updated! Opening your notebooks...');
      window.history.replaceState({}, '', '/login');
      setLocation('/dashboard');
    } catch (error: unknown) {
      setAuthError(
        formatAuthErrorMessage(error, 'Could not update password. Your reset link may have expired.'),
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCheckStatus = async () => {
    if (loading) return;
    setLoading(true);
    setVerifyNotice(null);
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
        setVerifyNotice({
          tone: 'info',
          text: 'Still waiting for confirmation—click the verification link in your inbox, then check again.',
        });
      }
    } catch (error: unknown) {
      setVerifyNotice({
        tone: 'error',
        text: formatAuthErrorMessage(error, 'Could not check verification status right now.'),
      });
    } finally {
      setLoading(false);
    }
  };

  const handleResendEmail = async () => {
    if (loading || resendCooldown > 0) return;
    setLoading(true);
    setVerifyNotice(null);
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
      });
      if (error) throw error;
      setResendCooldown(30);
      setVerifyNotice({
        tone: 'success',
        text: 'A fresh verification link was sent to your email.',
      });
    } catch (error: unknown) {
      setVerifyNotice({
        tone: 'error',
        text: formatAuthErrorMessage(error, 'Could not resend verification email.'),
      });
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleAuth = async () => {
    if (loading || isGoogleLoading) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setAuthError('You appear to be offline. Reconnect to sign in with Google.');
      return;
    }
    setIsGoogleLoading(true);
    clearErrors();
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/dashboard`,
        },
      });
      if (error) throw error;
    } catch (error: unknown) {
      const msg = formatAuthErrorMessage(error, 'Google sign-in failed.');
      if (msg.toLowerCase().includes('not enabled') || msg.toLowerCase().includes('unsupported provider')) {
        setGoogleError(
          'Google sign-in is currently unavailable. Use your email and password below to continue.',
        );
      } else {
        setAuthError(msg);
      }
      setIsGoogleLoading(false);
    }
  };

  const switchAuthMode = (nextMode: AuthMode) => {
    const nextIsSignUp = nextMode === 'signup';
    if (nextIsSignUp === isSignUp) return;
    runAuthForwardTurn(() => {
      setIsSignUp(nextIsSignUp);
      clearErrors();
    });
  };

  const activeAuthMode: AuthMode = isSignUp ? 'signup' : 'signin';
  const livePasswordMismatch =
    confirmPassword.length > 0 && newPassword.length > 0 && confirmPassword !== newPassword;
  const displayedConfirmError =
    confirmPasswordError ?? (livePasswordMismatch ? 'Passwords do not match.' : null);

  if (checkingSession) {
    return (
      <div className="landing-5c1 min-h-[100dvh] w-full flex flex-col bg-[var(--l-bg)] text-[var(--l-ink)]">
        <div
          role="status"
          aria-label="Checking session"
          className="flex-1 flex flex-col items-center justify-center gap-3 p-6"
        >
          <div
            className="w-10 h-10 rounded-lg border border-[var(--l-border)] bg-[var(--l-card)] flex items-center justify-center shadow-2xs"
            style={{ '--accent': 'var(--l-accent)', color: 'var(--l-ink)' } as React.CSSProperties}
          >
            <NoesisMark className="w-5 h-5" />
          </div>
          <div
            className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--l-accent)] border-t-transparent"
            aria-hidden="true"
          />
          <span className="sr-only">Checking session...</span>
        </div>
      </div>
    );
  }

  const isAuthTurning = authTurnPhase !== 'idle';

  return (
    <div
      className="landing-5c1 min-h-[100dvh] w-full flex flex-col bg-[var(--l-bg)] text-[var(--l-ink)]"
      style={{ '--accent': 'var(--l-accent)' } as React.CSSProperties}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-[var(--l-card)] focus:px-3 focus:py-2 focus:text-xs focus:font-medium focus:text-[var(--l-ink)] focus:border focus:border-[var(--l-border)] focus:shadow focus:outline-none focus:ring-2 focus:ring-[var(--l-accent)]"
      >
        Skip to main content
      </a>

      {/* Editorial top bar */}
      <header className="h-[58px] shrink-0 border-b border-[var(--l-border)] bg-[var(--l-card)]/70 backdrop-blur-sm">
        <div className="h-full max-w-[1380px] mx-auto px-4 sm:px-8 lg:px-12 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <NoesisMark className="w-5 h-5 shrink-0 text-[var(--l-ink)]" />
            <span className="font-serif text-[22px] sm:text-[23px] font-bold tracking-[-0.02em] text-[var(--l-ink)]">
              Noesis
            </span>
            <span className="hidden sm:inline-block text-[12.5px] text-[var(--l-muted)] border-l border-[var(--l-border)] pl-3 ml-1 truncate">
              Knowledge, understood.
            </span>
          </div>

          <div className="flex items-center gap-4 lg:gap-6">
            <div className="hidden md:flex items-center gap-5 text-[13px] text-[var(--l-muted)]">
              <span>Private notebooks</span>
              <span>Works with PDFs &amp; photos</span>
              <span>Works offline</span>
            </div>

            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light paper theme' : 'Switch to dark charcoal theme'}
              className="h-9 w-9 shrink-0 border-[var(--l-border)] bg-[var(--l-card)] text-[var(--l-ink)] hover:bg-[var(--l-active-item)]"
              data-testid="button-toggle-theme"
            >
              {isDark ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
            </Button>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-8 lg:px-12 pt-5 sm:pt-6 pb-4 flex flex-col justify-center focus:outline-none"
      >
        {/* Centered editorial thesis */}
        <div className="text-center max-w-3xl mx-auto pb-4 sm:pb-5">
          <h1 className="font-serif text-[32px] sm:text-[42px] lg:text-[46px] font-semibold leading-[1.08] tracking-[-0.028em] text-[var(--l-ink)] text-balance">
            Think clearly. Keep every source close.
          </h1>
          <p className="mt-2 text-sm sm:text-[15px] text-[var(--l-muted)] leading-relaxed">
            Turn PDFs and photos into editable notes, write cleanly, and get answers backed by your own pages.
          </p>
        </div>

        {/* Limestone Gallery Stage framing Unified Folio (Workspace + Folder-Tabbed Auth Rail) */}
        <div
          className="rounded-[10px] border border-[var(--l-border)] p-3 sm:p-5 lg:p-7"
          style={{ background: 'var(--l-stage-bg)' }}
        >
          <div className="rounded-[8px] border border-[var(--l-border)] bg-[var(--l-card)] shadow-[0_22px_48px_rgba(28,25,23,0.11)] overflow-hidden grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px]">
            {/* Left: Interactive 3-Pane Workspace Preview (below auth on mobile, left on desktop) */}
            <section
              id="study-desk-preview"
              aria-label="Noesis interactive workspace preview"
              className="order-2 lg:order-1 border-t lg:border-t-0 lg:border-r border-[var(--l-border)] min-w-0"
            >
              <SpecimenDesk />
            </section>

            {/* Right: Folder-Tabbed Auth Rail */}
            <section
              aria-label="Account sign in and registration"
              className="order-1 lg:order-2 bg-[var(--l-rail)] flex flex-col min-w-0"
            >
              {/* Folder Tabs along top edge */}
              {step === 'auth' ? (
                <div
                  role="tablist"
                  aria-label="Choose sign in or create account"
                  className="relative grid grid-cols-2 bg-[var(--l-tab-bg)] border-b border-[var(--l-border)] shrink-0"
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 left-0 w-1/2 h-[2.5px] bg-[var(--l-accent)] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none z-10"
                    style={{ transform: isSignUp ? 'translateX(100%)' : 'translateX(0%)' }}
                  />
                  <button
                    id="auth-mode-tab-signin"
                    type="button"
                    role="tab"
                    aria-selected={!isSignUp}
                    aria-controls="auth-mode-panel"
                    tabIndex={!isSignUp ? 0 : -1}
                    onKeyDown={(e) =>
                      handleTabKeyDown(e, AUTH_MODES, activeAuthMode, switchAuthMode, 'auth-mode')
                    }
                    onClick={() => switchAuthMode('signin')}
                    className={`min-h-11 py-3 text-[13px] border-r border-[var(--l-border)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--l-accent)] ${
                      !isSignUp
                        ? 'bg-[var(--l-rail)] text-[var(--l-ink)] font-semibold -mb-px border-b border-b-[var(--l-rail)]'
                        : 'text-[var(--l-muted)] font-medium hover:text-[var(--l-ink)]'
                    }`}
                  >
                    Sign in
                  </button>

                  <button
                    id="auth-mode-tab-signup"
                    type="button"
                    role="tab"
                    aria-selected={isSignUp}
                    aria-controls="auth-mode-panel"
                    tabIndex={isSignUp ? 0 : -1}
                    onKeyDown={(e) =>
                      handleTabKeyDown(e, AUTH_MODES, activeAuthMode, switchAuthMode, 'auth-mode')
                    }
                    onClick={() => switchAuthMode('signup')}
                    className={`min-h-11 py-3 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--l-accent)] ${
                      isSignUp
                        ? 'bg-[var(--l-rail)] text-[var(--l-ink)] font-semibold -mb-px border-b border-b-[var(--l-rail)]'
                        : 'text-[var(--l-muted)] font-medium hover:text-[var(--l-ink)]'
                    }`}
                  >
                    Create account
                  </button>
                </div>
              ) : (
                <div className="bg-[var(--l-tab-bg)] border-b border-[var(--l-border)] px-6 py-3 text-[13px] font-semibold text-[var(--l-ink)] shrink-0">
                  {step === 'verify_email'
                    ? 'Verify your email'
                    : step === 'forgot_password'
                      ? 'Reset password'
                      : 'Choose a new password'}
                </div>
              )}

              {/* Rail Body: confined form stage above steady 3-row ledger */}
              <div className="flex-1 flex flex-col justify-between pb-5">
                <div
                  className={`relative px-5 sm:px-6 pt-5 pb-4 overflow-hidden folio-page-stage ${
                    isAuthTurning ? 'folio-turning' : ''
                  }`}
                >
                  <div className="folio-crease-shadow" aria-hidden="true" />

                  <div
                    className={`folio-page-leaf ${
                      authTurnPhase === 'out'
                        ? 'folio-page-turning-out'
                        : authTurnPhase === 'in'
                          ? 'folio-page-turning-in'
                          : ''
                    }`}
                  >
                    {step === 'auth' && (
                      <div
                        id="auth-mode-panel"
                        role="tabpanel"
                        aria-labelledby={`auth-mode-tab-${activeAuthMode}`}
                        className="space-y-3"
                      >
                        <div className="space-y-1">
                          <h2 className="font-serif text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--l-ink)]">
                            {isSignUp ? 'Claim your study desk' : 'Open your notebooks'}
                          </h2>
                          <p className="text-[13px] text-[var(--l-muted)] leading-[1.45]">
                            {isSignUp
                              ? 'Start a private notebook space in under a minute.'
                              : 'Pick up where your reading and writing left off.'}
                          </p>
                        </div>

                        {googleError && (
                          <div
                            role="alert"
                            className="rounded-md border border-accent/40 bg-accent/10 p-2.5 text-xs text-[var(--l-ink)] flex items-start gap-2"
                          >
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-accent" aria-hidden="true" />
                            <div className="space-y-0.5">
                              <p className="font-semibold">Google Sign-In Unavailable</p>
                              <p className="text-[var(--l-muted)]">{googleError}</p>
                            </div>
                          </div>
                        )}

                        {authError && (
                          <div
                            role="alert"
                            className="rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive flex items-start gap-2"
                          >
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                            <div className="space-y-0.5">
                              <p className="font-semibold">{isSignUp ? 'Sign Up Notice' : 'Sign In Notice'}</p>
                              <p>{authError}</p>
                            </div>
                          </div>
                        )}

                        <div className="space-y-2.5">
                          <Button
                            type="button"
                            variant="outline"
                            className="w-full min-h-10 h-auto py-2 whitespace-normal text-center border-[var(--l-input-border)] bg-[var(--l-card)] text-[var(--l-ink)] hover:bg-[var(--l-active-item)]"
                            onClick={handleGoogleAuth}
                            disabled={loading || isGoogleLoading}
                            data-testid="button-google-auth"
                          >
                            <GoogleMark className="w-4 h-4 mr-2" />
                            {isGoogleLoading ? 'Redirecting to Google...' : 'Continue with Google'}
                          </Button>

                          <div className="relative py-0.5">
                            <Separator className="bg-[var(--l-border)]" />
                            <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-[var(--l-rail)] px-2.5 text-[11.5px] text-[var(--l-muted)]">
                              or
                            </span>
                          </div>

                          <form onSubmit={handleEmailAuth} noValidate className="space-y-2.5">
                            <div className="space-y-1">
                              <Label htmlFor="email" className="text-xs font-medium text-[var(--l-muted)]">
                                Email
                              </Label>
                              <Input
                                ref={emailInputRef}
                                id="email"
                                name="email"
                                type="email"
                                autoComplete="email"
                                inputMode="email"
                                maxLength={254}
                                placeholder="your@email.com"
                                value={email}
                                onChange={(e) => {
                                  setEmail(e.target.value);
                                  setEmailError(null);
                                  setAuthError(null);
                                }}
                                aria-invalid={Boolean(emailError)}
                                aria-describedby={emailError ? 'email-error' : undefined}
                                disabled={loading}
                                className="h-[38px] border-[var(--l-input-border)] bg-[var(--l-card)] text-[var(--l-ink)] focus-visible:ring-[var(--l-accent)]"
                                data-testid="input-email"
                              />
                              {emailError && (
                                <p id="email-error" className="text-xs text-destructive">
                                  {emailError}
                                </p>
                              )}
                            </div>

                            <div className="space-y-1">
                              <div className="flex min-h-7 items-center justify-between gap-2">
                                <Label htmlFor="password" className="text-xs font-medium text-[var(--l-muted)]">
                                  Password
                                </Label>
                                {!isSignUp && (
                                  <button
                                    type="button"
                                    onClick={() => goToAuthStep('forgot_password')}
                                    className="inline-flex min-h-7 items-center rounded px-1 -mr-1 text-xs font-medium text-[var(--l-accent)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--l-accent)]"
                                    data-testid="button-forgot-password"
                                  >
                                    Forgot password?
                                  </button>
                                )}
                              </div>
                              <div className="relative">
                                <Input
                                  ref={passwordInputRef}
                                  id="password"
                                  name="password"
                                  type={showPassword ? 'text' : 'password'}
                                  autoComplete={isSignUp ? 'new-password' : 'current-password'}
                                  maxLength={128}
                                  placeholder={isSignUp ? 'Create a password (6+ chars)' : 'Enter your password'}
                                  value={password}
                                  onChange={(e) => {
                                    setPassword(e.target.value);
                                    setPasswordError(null);
                                    setAuthError(null);
                                  }}
                                  aria-invalid={Boolean(passwordError)}
                                  aria-describedby={
                                    [
                                      passwordError ? 'password-error' : '',
                                      isSignUp ? 'password-hint' : '',
                                    ]
                                      .filter(Boolean)
                                      .join(' ') || undefined
                                  }
                                  disabled={loading}
                                  className="h-[38px] pr-11 border-[var(--l-input-border)] bg-[var(--l-card)] text-[var(--l-ink)] focus-visible:ring-[var(--l-accent)]"
                                  data-testid="input-password"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowPassword((prev) => !prev)}
                                  className="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded text-[var(--l-muted)] hover:text-[var(--l-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--l-accent)]"
                                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                                  data-testid="button-toggle-password"
                                >
                                  {showPassword ? (
                                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                                  ) : (
                                    <Eye className="w-4 h-4" aria-hidden="true" />
                                  )}
                                </button>
                              </div>
                              {passwordError && (
                                <p id="password-error" className="text-xs text-destructive">
                                  {passwordError}
                                </p>
                              )}
                              {isSignUp && (
                                <p id="password-hint" className="text-[11.5px] leading-4 text-[var(--l-muted)]">
                                  Use at least 6 characters.
                                </p>
                              )}
                            </div>

                            <Button
                              type="submit"
                              className="w-full min-h-10 h-auto py-2 whitespace-normal text-center bg-[var(--l-accent)] text-[var(--l-accent-fg)] border border-[var(--l-accent)] hover:bg-[var(--l-accent-hover)]"
                              disabled={loading}
                              data-testid="button-submit-auth"
                            >
                              {loading
                                ? isSignUp
                                  ? 'Creating account...'
                                  : 'Signing in...'
                                : isSignUp
                                  ? 'Create account with email'
                                  : 'Sign in with email'}
                            </Button>
                          </form>
                        </div>
                      </div>
                    )}

                    {step === 'verify_email' && (
                      <div key="step-verify" className="space-y-4">
                        <div className="space-y-2">
                          <div className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[var(--l-border)] bg-[var(--l-card)] text-[var(--l-accent)]">
                            <Mail className="w-5 h-5" aria-hidden="true" />
                          </div>
                          <h2 ref={stepHeadingRef} tabIndex={-1} className="font-serif text-2xl font-semibold text-[var(--l-ink)] focus:outline-none">
                            Verify your email
                          </h2>
                          <p className="text-sm text-[var(--l-muted)] leading-relaxed">
                            We&apos;ve sent a verification link to{' '}
                            <span className="font-medium text-[var(--l-ink)] break-all">{email}</span>. Click it to
                            activate your account.
                          </p>
                        </div>

                        {verifyNotice && (
                          <div
                            role={verifyNotice.tone === 'error' ? 'alert' : 'status'}
                            className={`rounded-lg border p-3 text-xs flex items-start gap-2.5 ${
                              verifyNotice.tone === 'error'
                                ? 'border-destructive/40 bg-destructive/10 text-destructive'
                                : verifyNotice.tone === 'success'
                                  ? 'border-primary/35 bg-primary/10 text-foreground'
                                  : 'border-border bg-muted/50 text-foreground'
                            }`}
                          >
                            {verifyNotice.tone === 'error' ? (
                              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                            ) : (
                              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-primary" aria-hidden="true" />
                            )}
                            <p>{verifyNotice.text}</p>
                          </div>
                        )}

                        <div className="rounded-lg border bg-background/60 p-3.5 space-y-1.5 text-xs">
                          <div className="flex items-center gap-2 text-primary font-medium">
                            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                            <span>Check spam or promotions if missing</span>
                          </div>
                          <p className="text-muted-foreground leading-relaxed">
                            Once you open the verification link, this window will take you straight to your notebooks.
                          </p>
                        </div>

                        <div className="space-y-3">
                          <Button
                            type="button"
                            className="w-full min-h-10 bg-[var(--l-accent)] text-[var(--l-accent-fg)] border border-[var(--l-accent)] hover:bg-[var(--l-accent-hover)]"
                            onClick={handleCheckStatus}
                            disabled={loading}
                            data-testid="button-check-status"
                          >
                            {loading ? 'Checking verification...' : "I've verified my email — continue"}
                          </Button>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
                            <button
                              type="button"
                              onClick={handleResendEmail}
                              className="inline-flex min-h-10 sm:min-h-8 items-center rounded px-1.5 text-[var(--l-accent)] hover:underline disabled:text-[var(--l-muted)] disabled:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--l-accent)]"
                              disabled={loading || resendCooldown > 0}
                            >
                              {resendCooldown > 0
                                ? `Resend available in ${resendCooldown}s`
                                : 'Resend verification email'}
                            </button>
                            <button
                              type="button"
                              onClick={() => goToAuthStep('auth')}
                              className="inline-flex min-h-10 sm:min-h-8 items-center gap-1 rounded px-1.5 text-[var(--l-muted)] hover:text-[var(--l-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--l-accent)]"
                              disabled={loading}
                            >
                              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                              Back to sign in
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {step === 'forgot_password' && (
                      <div key="step-forgot" className="space-y-4">
                        <div className="space-y-2">
                          <div className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[var(--l-border)] bg-[var(--l-card)] text-[var(--l-accent)]">
                            <KeyRound className="w-5 h-5" aria-hidden="true" />
                          </div>
                          <h2 ref={stepHeadingRef} tabIndex={-1} className="font-serif text-2xl font-semibold text-[var(--l-ink)] focus:outline-none">
                            Reset your password
                          </h2>
                          <p className="text-sm text-[var(--l-muted)]">
                            Enter your account email and we&apos;ll send a secure reset link.
                          </p>
                        </div>

                        {authError && (
                          <div
                            role="alert"
                            className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2.5"
                          >
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                            <p>{authError}</p>
                          </div>
                        )}

                        {resetSent ? (
                          <div className="rounded-lg border border-primary/30 bg-primary/5 p-3.5 text-xs space-y-2.5">
                            <div className="flex items-center gap-2 font-medium text-primary">
                              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                              <span>Reset link sent</span>
                            </div>
                            <p className="text-muted-foreground leading-relaxed">
                              Check <span className="font-medium text-foreground break-all">{email}</span> (including
                              spam) to set a new password.
                            </p>
                            <div className="flex flex-wrap items-center gap-3 pt-1">
                              <button
                                type="button"
                                onClick={(e) => void handleForgotPassword(e)}
                                disabled={loading || resendCooldown > 0}
                                className="inline-flex min-h-10 sm:min-h-8 items-center rounded px-1.5 font-medium text-primary hover:underline disabled:text-muted-foreground disabled:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                {resendCooldown > 0 ? `Send again in ${resendCooldown}s` : 'Send again'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setResetSent(false);
                                  setAuthError(null);
                                  setEmailError(null);
                                }}
                                disabled={loading}
                                className="inline-flex min-h-10 sm:min-h-8 items-center rounded px-1.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                Use a different email
                              </button>
                            </div>
                          </div>
                        ) : (
                          <form onSubmit={handleForgotPassword} noValidate className="space-y-3.5">
                            <div className="space-y-1.5">
                              <Label htmlFor="forgot-email" className="text-xs font-medium">
                                Email
                              </Label>
                              <Input
                                ref={forgotEmailInputRef}
                                id="forgot-email"
                                name="email"
                                type="email"
                                autoComplete="email"
                                inputMode="email"
                                maxLength={254}
                                placeholder="your@email.com"
                                value={email}
                                onChange={(e) => {
                                  setEmail(e.target.value);
                                  setEmailError(null);
                                  setAuthError(null);
                                }}
                                aria-invalid={Boolean(emailError)}
                                aria-describedby={emailError ? 'forgot-email-error' : undefined}
                                disabled={loading}
                              />
                              {emailError && (
                                <p id="forgot-email-error" className="text-xs text-destructive">
                                  {emailError}
                                </p>
                              )}
                            </div>
                            <Button type="submit" className="w-full min-h-10 bg-[var(--l-accent)] text-[var(--l-accent-fg)] border border-[var(--l-accent)] hover:bg-[var(--l-accent-hover)]" disabled={loading}>
                              {loading ? 'Sending reset link...' : 'Send reset link'}
                            </Button>
                          </form>
                        )}

                        <button
                          type="button"
                          onClick={() => goToAuthStep('auth')}
                          className="inline-flex min-h-10 sm:min-h-8 items-center gap-1 rounded px-1.5 text-xs text-[var(--l-muted)] hover:text-[var(--l-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--l-accent)]"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                          Back to sign in
                        </button>
                      </div>
                    )}

                    {step === 'reset_password' && (
                      <div key="step-reset" className="space-y-4">
                        <div className="space-y-2">
                          <div className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-primary/10 text-primary">
                            <KeyRound className="w-5 h-5" aria-hidden="true" />
                          </div>
                          <h2 ref={stepHeadingRef} tabIndex={-1} className="font-serif text-2xl font-semibold focus:outline-none">
                            Choose a new password
                          </h2>
                          <p className="text-sm text-muted-foreground">
                            Enter your new password below to regain access to your workspace.
                          </p>
                        </div>

                        {authError && (
                          <div
                            role="alert"
                            className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2.5"
                          >
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                            <div className="space-y-1.5">
                              <p>{authError}</p>
                              <button
                                type="button"
                                onClick={() => goToAuthStep('forgot_password')}
                                className="inline-flex min-h-10 sm:min-h-7 [@media(pointer:coarse)]:min-h-11 items-center font-medium underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded px-1 -ml-1"
                              >
                                Send a new reset link
                              </button>
                            </div>
                          </div>
                        )}

                        <form onSubmit={handleResetPassword} noValidate className="space-y-3.5">
                          <div className="space-y-1.5">
                            <Label htmlFor="new-password" className="text-xs font-medium">
                              New password
                            </Label>
                            <div className="relative">
                              <Input
                                ref={newPasswordInputRef}
                                id="new-password"
                                name="new-password"
                                type={showNewPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                maxLength={128}
                                placeholder="At least 6 characters"
                                value={newPassword}
                                onChange={(e) => {
                                  setNewPassword(e.target.value);
                                  setNewPasswordError(null);
                                  setAuthError(null);
                                }}
                                aria-invalid={Boolean(newPasswordError)}
                                aria-describedby={
                                  newPasswordError ? 'new-password-error new-password-hint' : 'new-password-hint'
                                }
                                disabled={loading}
                                className="pr-11"
                              />
                              <button
                                type="button"
                                onClick={() => setShowNewPassword((prev) => !prev)}
                                className="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                              >
                                {showNewPassword ? (
                                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                                ) : (
                                  <Eye className="w-4 h-4" aria-hidden="true" />
                                )}
                              </button>
                            </div>
                            {newPasswordError && (
                              <p id="new-password-error" className="text-xs text-destructive">
                                {newPasswordError}
                              </p>
                            )}
                            <p id="new-password-hint" className="text-xs text-muted-foreground">
                              Must be at least 6 characters long.
                            </p>
                          </div>

                          <div className="space-y-1.5">
                            <Label htmlFor="confirm-password" className="text-xs font-medium">
                              Confirm new password
                            </Label>
                            <div className="relative">
                              <Input
                                ref={confirmPasswordInputRef}
                                id="confirm-password"
                                name="confirm-password"
                                type={showConfirmPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                maxLength={128}
                                placeholder="Repeat new password"
                                value={confirmPassword}
                                onChange={(e) => {
                                  setConfirmPassword(e.target.value);
                                  setConfirmPasswordError(null);
                                  setAuthError(null);
                                }}
                                aria-invalid={Boolean(displayedConfirmError)}
                                aria-describedby={displayedConfirmError ? 'confirm-password-error' : undefined}
                                disabled={loading}
                                className="pr-11"
                              />
                              <button
                                type="button"
                                onClick={() => setShowConfirmPassword((prev) => !prev)}
                                className="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                              >
                                {showConfirmPassword ? (
                                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                                ) : (
                                  <Eye className="w-4 h-4" aria-hidden="true" />
                                )}
                              </button>
                            </div>
                            {displayedConfirmError && (
                              <p id="confirm-password-error" className="text-xs text-destructive">
                                {displayedConfirmError}
                              </p>
                            )}
                          </div>

                          <Button type="submit" className="w-full min-h-10 bg-[var(--l-accent)] text-[var(--l-accent-fg)] border border-[var(--l-accent)] hover:bg-[var(--l-accent-hover)]" disabled={loading}>
                            {loading ? 'Updating password...' : 'Update password'}
                          </Button>
                        </form>

                        <button
                          type="button"
                          onClick={() => goToAuthStep('auth')}
                          className="inline-flex min-h-10 sm:min-h-8 items-center gap-1 rounded px-1.5 text-xs text-[var(--l-muted)] hover:text-[var(--l-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--l-accent)]"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                          Back to sign in
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Steady plain-English trust ledger (untouched by page-turn animation above) */}
                <div className="mx-5 sm:mx-6 border-t border-[var(--l-border)] pt-3.5 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 w-6 h-6 rounded-[5px] border border-[var(--l-border)] bg-[var(--l-card)] text-[var(--l-accent)] flex items-center justify-center shrink-0"
                    >
                      <Lock className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold leading-[1.3] text-[var(--l-ink)]">
                        Private by default
                      </p>
                      <p className="text-[11.5px] leading-[1.4] text-[var(--l-muted)] mt-0.5">
                        Your notes and uploaded files stay yours—never shared.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 w-6 h-6 rounded-[5px] border border-[var(--l-border)] bg-[var(--l-card)] text-[var(--l-accent)] flex items-center justify-center shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold leading-[1.3] text-[var(--l-ink)]">
                        Use any AI you prefer
                      </p>
                      <p className="text-[11.5px] leading-[1.4] text-[var(--l-muted)] mt-0.5">
                        Use built-in AI, your own API key, or work offline.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 w-6 h-6 rounded-[5px] border border-[var(--l-border)] bg-[var(--l-card)] text-[var(--l-accent)] flex items-center justify-center shrink-0"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold leading-[1.3] text-[var(--l-ink)]">
                        Answers linked to your pages
                      </p>
                      <p className="text-[11.5px] leading-[1.4] text-[var(--l-muted)] mt-0.5">
                        Every reply points straight back to the note it came from.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>
      </main>

      <footer className="shrink-0 py-3 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-[1380px] mx-auto flex flex-wrap items-center justify-center gap-x-6 gap-y-1 text-xs text-[var(--l-muted)]">
          <span>Turn PDFs into notes</span>
          <span aria-hidden="true">·</span>
          <span>Write without distraction</span>
          <span aria-hidden="true">·</span>
          <span>Ask your own notebooks</span>
        </div>
      </footer>
    </div>
  );
}
