import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it } from 'vitest';
import { createWorld, recordMetrics } from '@econ/sim';
import type { MetricPoint } from '@econ/sim';
import { getLang, setLang } from '../src/lang';
import { PeopleIndicators } from '../src/views/PeopleIndicators';

const lang = getLang();
afterEach(() => setLang(lang));
const w = createWorld(42);
const id = w.kingdoms[0].id;
w.tick = 30;
recordMetrics(w);
const first = w.metrics[0];

function sample(tick: number, pop: number, tenantShare: number): MetricPoint {
  const point = structuredClone(first);
  point.tick = tick;
  const m = point.kingdoms[id];
  m.pop = pop;
  m.peasantShare = tenantShare;
  m.joblessShare = 0;
  Object.assign(m.popBy, { peasant: 6, unskilled: 3, farmer: 1 });
  Object.assign(m.solBy, { peasant: 1, unskilled: 2, farmer: 4 });
  return point;
}

const render = (...metrics: MetricPoint[]) =>
  renderToStaticMarkup(<PeopleIndicators metrics={metrics} kingdomId={id} />);

it('shows no invented zeros before month-end or when a kingdom is missing', () => {
  for (const html of [render(), render({ ...first, kingdoms: {} })]) {
    expect(html.match(/<dd>—<\/dd>/g)).toHaveLength(4);
    expect(html).not.toContain('<small>');
  }
});

it('weights lower strata by population and labels the month just completed', () => {
  setLang('ko');
  const html = render(sample(30, 1000, 0.6), sample(360, 1200, 0.7));
  expect(html).toContain('1년 12월 · 1,200');
  expect(html).toContain('<dd>1.60</dd>');
  expect(html).toContain('<dd>0%</dd>');
  expect(html).not.toContain('<small>');
});

it('matches the same month a year earlier even with gaps and compares shares in points', () => {
  setLang('en');
  const html = render(sample(30, 1000, 0.74), sample(390, 1120, 0.7));
  expect(html).toContain('Y2 M1 · 1,120');
  expect(html).toContain('Y1 M1 · 1,000');
  expect(html).toContain('<small>↑ 120</small>');
  expect(html).toContain('<small>↓ 4 pp</small>');
  expect(html).toContain('<small>→ 0 pp</small>');
  expect(render(sample(30, 1000, 0.74), sample(420, 1120, 0.7))).not.toContain('<small>');
});
