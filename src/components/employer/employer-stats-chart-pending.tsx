import { m } from '../../paraglide/messages';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';

/**
 * Deferred-load fallback for `EmployerStatsChart` — kept in its own Recharts-free
 * module so `/employers/companies/$slug/` can reserve the chart's height without
 * pulling Recharts into the initial route chunk.
 */
export function EmployerStatsChartPending() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{m.employerStats_chartTitle()}</CardTitle>
        <CardDescription>{m.employerStats_chartCaption()}</CardDescription>
      </CardHeader>
      <CardContent>
        <div
          className="text-muted-foreground flex h-64 w-full items-center justify-center gap-2 text-sm"
          role="status"
          aria-live="polite"
        >
          <Spinner aria-hidden />
          <span>{m.employerStats_loadingLabel()}</span>
        </div>
      </CardContent>
    </Card>
  );
}
