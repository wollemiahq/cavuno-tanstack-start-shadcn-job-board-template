import { m } from '../../paraglide/messages';

import { Card, CardContent } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';

/**
 * Deferred-load fallback for `EmployerProfileViewsStat` — kept in its own
 * Recharts-free module so `/employers/companies/$slug/profile` reserves space
 * without pulling Recharts into the initial route chunk.
 */
export function EmployerProfileViewsStatPending() {
  return (
    <Card size="sm">
      <CardContent
        className="text-muted-foreground flex items-center gap-2 text-sm"
        role="status"
        aria-live="polite"
      >
        <Spinner aria-hidden />
        <span>{m.employerProfileViews_loadingLabel()}</span>
      </CardContent>
    </Card>
  );
}
