import { Link } from 'wouter';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { AlertCircle } from 'lucide-react';

export default function NotFound() {
  return (
    <main className="min-h-[100dvh] w-full flex items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md border-border shadow-sm">
        <CardContent className="pt-6">
          <div className="mb-3 flex items-center gap-2.5">
            <AlertCircle className="h-7 w-7 text-destructive shrink-0" aria-hidden="true" />
            <h1 className="text-2xl font-serif font-semibold">Page not found</h1>
          </div>

          <p className="text-sm text-muted-foreground">
            The page you are looking for does not exist or may have moved.
          </p>

          <Button asChild className="mt-6">
            <Link href="/dashboard">Return to dashboard</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
