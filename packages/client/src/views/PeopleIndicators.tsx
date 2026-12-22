import { CLASS_DEFS, METRICS_EVERY, POP_CLASSES, TICKS_PER_YEAR } from '@econ/sim';
import type { KingdomMetrics, MetricPoint } from '@econ/sim';
import { compact, exactNumber, two } from '../format';
import { useT } from '../i18n';

const lower = POP_CLASSES.filter((c) => CLASS_DEFS[c].stratum === 'lower');

function lowerLiving(m: KingdomMetrics) {
  let total = 0,
    people = 0;
  for (const c of lower) {
    const n = m.popBy[c];
    if (n > 0) {
      total += n * m.solBy[c];
      people += n;
    }
  }
  return people ? total / people : null;
}

const indicators = [
  { label: 'population', read: (m: KingdomMetrics) => m.pop, format: compact },
  { label: 'lowerLiving', read: lowerLiving, format: two },
  { label: 'unemployment', read: (m: KingdomMetrics) => m.joblessShare * 100, format: null },
  { label: 'tenantShare', read: (m: KingdomMetrics) => m.peasantShare * 100, format: null },
] as const;

export function PeopleIndicators({ metrics, kingdomId }: { metrics: MetricPoint[]; kingdomId: number }) {
  const T = useT();
  const latest = metrics.at(-1);
  const current = latest?.kingdoms[kingdomId];
  const previous = latest && metrics.find((p) => p.tick === latest.tick - TICKS_PER_YEAR);
  const baseline = previous?.kingdoms[kingdomId];
  // The sample at tick 30 closes month 1, just before the calendar switches to month 2.
  const month = (tick: number) =>
    T.chartTick(
      Math.floor((tick - 1) / TICKS_PER_YEAR) + 1,
      Math.floor(((tick - 1) % TICKS_PER_YEAR) / METRICS_EVERY) + 1,
    );
  return (
    <div className="people-indicators">
      {indicators.map(({ label, read, format }) => {
        const value = current ? read(current) : null;
        const past = baseline ? read(baseline) : null;
        const unit = format ? '' : '%';
        const full = (n: number) => exactNumber(n) + unit;
        const valid = value !== null && Number.isFinite(value);
        const display = valid ? (format ? format(value) : full(value)) : '—';
        const help = [
          T[label],
          latest ? month(latest.tick) + ' · ' + (valid ? full(value) : '—') : T.firstMonthPending,
        ];
        let change = '';
        if (valid && previous && past !== null && Number.isFinite(past)) {
          const delta = Math.round((value - past) * 100) / 100;
          const arrow = delta > 0 ? '↑' : delta < 0 ? '↓' : '→';
          const suffix = format ? '' : T.pointUnit;
          change = arrow + ' ' + (format ?? exactNumber)(Math.abs(delta)) + suffix;
          help.push(
            month(previous.tick) + ' · ' + full(past),
            T.yearChange + ' · ' + arrow + ' ' + exactNumber(Math.abs(delta)) + suffix,
          );
        }
        return (
          <dl key={label} className="chip" tabIndex={0} data-help={help.join('\n')}>
            <dt>{T[label]}</dt>
            <dd>
              {display}
              {change && <small>{change}</small>}
            </dd>
          </dl>
        );
      })}
    </div>
  );
}
