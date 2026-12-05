import React from 'react';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { AlertCircle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/** Catch unexpected render/lifecycle crashes and offer safe recovery. */
export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'An unexpected interface error occurred.';
    return { hasError: true, message };
  }

  componentDidCatch(error: unknown) {
    console.error('[Noesis ErrorBoundary]', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="min-h-[100dvh] w-full flex items-center justify-center bg-background px-6">
          <Card className="w-full max-w-md border-border shadow-sm">
            <CardHeader>
              <div className="flex items-center gap-2.5">
                <AlertCircle className="h-6 w-6 text-destructive shrink-0" aria-hidden="true" />
                <h1 className="font-serif text-2xl font-semibold leading-none tracking-tight">
                  Something went wrong
                </h1>
              </div>
              <CardDescription className="break-words pt-1">
                {this.state.message}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button
                type="button"
                onClick={() => window.location.reload()}
                className="gap-1.5"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Reload page
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  window.location.href = '/dashboard';
                }}
              >
                Back to dashboard
              </Button>
            </CardContent>
          </Card>
        </main>
      );
    }

    return this.props.children;
  }
}
