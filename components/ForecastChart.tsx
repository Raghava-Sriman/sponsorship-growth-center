import { istDate } from '@/lib/format';

type Props = { points: { date: string; actual: number }[]; asOf: string; eventDate: string; forecast: number; target: number };

// Signed deals week by week, the forecast to the fest (dashed) and the target line, all labelled on the chart.
// Drawn twice, narrow and wide, so the labels stay readable on a phone. The sentence below says the same thing.
export function ForecastChart(props: Props) {
  const { points, asOf, eventDate, forecast, target } = props;
  const signed = points.length ? points[points.length - 1].actual : 0;
  const future = Date.parse(eventDate) > Date.parse(asOf);
  const text = `${signed} deals signed by ${istDate(asOf)}${future ? `; forecast ${forecast.toFixed(1)} by the fest on ${istDate(eventDate)}` : ''}; target ${target}.`;
  return (
    <figure>
      <Plot {...props} width={340} height={230} label={text} className="w-full sm:hidden" />
      <Plot {...props} width={640} height={270} label={text} className="hidden w-full sm:block" />
      <figcaption className="mt-1 text-xs text-muted">{text}</figcaption>
    </figure>
  );
}

function Plot({ points, asOf, eventDate, forecast, target, width: W, height: H, label, className }: Props & { width: number; height: number; label: string; className: string }) {
  const L = 2, R = 72, T = 26, B = 24; // room on the right for the forecast label
  const day = (d: string) => Date.parse(d + 'T00:00:00Z') / 86_400_000;
  const first = day(points[0]?.date ?? asOf), last = Math.max(day(eventDate), day(asOf));
  const max = Math.max(target, forecast, 1) * 1.08;
  const x = (d: string) => L + ((day(d) - first) / Math.max(1, last - first)) * (W - L - R);
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const signed = points.length ? points[points.length - 1].actual : 0;
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date)},${y(p.actual)}`).join(' ');
  const future = day(eventDate) > day(asOf);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={className} role="img" aria-label={label}>
      <line x1={L} x2={W - R} y1={y(target)} y2={y(target)} stroke="var(--target)" strokeWidth="1.5" strokeDasharray="6 4" />
      <text x={L} y={y(target) - 7} fontSize="13" fontWeight="700" fill="var(--text)">Target {target}</text>
      <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke="var(--grid)" />
      <path d={path} fill="none" stroke="var(--series-1)" strokeWidth="3" strokeLinejoin="round" />
      <circle cx={x(asOf)} cy={y(signed)} r="5" fill="var(--series-1)" />
      <text x={x(asOf) - 8} y={y(signed) - 8} textAnchor="end" fontSize="13" fontWeight="700" fill="var(--text)">Signed {signed}</text>
      {future && (
        <>
          <line x1={x(asOf)} y1={y(signed)} x2={x(eventDate)} y2={y(forecast)} stroke="var(--series-1)" strokeWidth="3" strokeDasharray="3 6" strokeLinecap="round" />
          <circle cx={x(eventDate)} cy={y(forecast)} r="5" fill="var(--surface)" stroke="var(--series-1)" strokeWidth="2.5" />
          <text x={x(eventDate) + 10} y={Math.max(y(forecast) + 2, y(target) + 16)} fontSize="13" fontWeight="700" fill="var(--accent)">
            Forecast<tspan x={x(eventDate) + 10} dy="15">{forecast.toFixed(1)}</tspan>
          </text>
        </>
      )}
      <text x={L} y={H - 6} fontSize="12" fill="var(--muted)">{istDate(points[0]?.date ?? asOf)}</text>
      <text x={x(eventDate)} y={H - 6} textAnchor="end" fontSize="12" fill="var(--muted)">Fest, {istDate(eventDate)}</text>
    </svg>
  );
}
