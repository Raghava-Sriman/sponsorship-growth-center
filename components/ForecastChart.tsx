import { istDate } from '@/lib/format';

// Signed deals week by week, the forecast to the fest (dashed) and the target line. Every series is labelled on the chart.
export function ForecastChart({ points, asOf, eventDate, forecast, target }: {
  points: { date: string; actual: number }[]; asOf: string; eventDate: string; forecast: number; target: number;
}) {
  const W = 640, H = 220, L = 8, R = 96, T = 18, B = 24;
  const day = (d: string) => Date.parse(d + 'T00:00:00Z') / 86_400_000;
  const first = day(points[0]?.date ?? asOf), last = Math.max(day(eventDate), day(asOf));
  const max = Math.max(target, forecast, 1) * 1.12;
  const x = (d: string) => L + ((day(d) - first) / Math.max(1, last - first)) * (W - L - R);
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const signed = points.length ? points[points.length - 1].actual : 0;
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date)},${y(p.actual)}`).join(' ');
  const future = day(eventDate) > day(asOf);
  const shown = forecast.toFixed(1);
  const text = `${signed} deals signed by ${istDate(asOf)}${future ? `; forecast ${shown} by the fest on ${istDate(eventDate)}` : ''}; target ${target}.`;
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={text}>
        <line x1={L} x2={W - R} y1={y(target)} y2={y(target)} stroke="var(--target)" strokeWidth="2" strokeDasharray="7 4" />
        <text x={W - R + 6} y={y(target) + 4} fontSize="12" fill="var(--text)">Target {target}</text>
        <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke="var(--grid)" />
        <path d={path} fill="none" stroke="var(--series-1)" strokeWidth="2.5" />
        <circle cx={x(asOf)} cy={y(signed)} r="4" fill="var(--series-1)" />
        <text x={x(asOf) - 6} y={y(signed) - 9} textAnchor="end" fontSize="12" fontWeight="600" fill="var(--text)">Signed {signed}</text>
        {future && (
          <>
            <line x1={x(asOf)} y1={y(signed)} x2={x(eventDate)} y2={y(forecast)} stroke="var(--series-1)" strokeWidth="2.5" strokeDasharray="2 5" strokeLinecap="round" />
            <circle cx={x(eventDate)} cy={y(forecast)} r="4" fill="var(--surface)" stroke="var(--series-1)" strokeWidth="2" />
            <text x={W - R + 6} y={Math.max(y(forecast) + 4, y(target) + 20)} fontSize="12" fontWeight="600" fill="var(--text)">Forecast {shown}</text>
          </>
        )}
        <text x={L} y={H - 7} fontSize="11" fill="var(--muted)">{istDate(points[0]?.date ?? asOf)}</text>
        <text x={x(eventDate)} y={H - 7} textAnchor="end" fontSize="11" fill="var(--muted)">Fest, {istDate(eventDate)}</text>
      </svg>
      <figcaption className="mt-1 text-xs text-muted">{text}</figcaption>
    </figure>
  );
}
