import type { ReactNode } from 'react';
import { METRICS, type MetricId } from '@/lib/metrics';

// A shared number. `children` is the formatted value, exactly as the reader sees it.
export function Metric({ id, asOf, children }: { id: MetricId; asOf: string; children: ReactNode }) {
  return <span data-metric={id} data-date={asOf} title={METRICS[id].def}>{children}</span>;
}
