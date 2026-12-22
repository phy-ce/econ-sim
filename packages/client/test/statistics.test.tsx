import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { setLang } from '../src/i18n';
import { createWorld, recordMetrics, METRICS_EVERY } from '@econ/sim';
import { EconomyCharts } from '../src/views/EconomyCharts';
import { BottomPanel } from '../src/views/BottomPanel';
import { NavigationProvider } from '../src/NavigationHistory';
describe('statistics navigation and chart groups', () => {
  for (const [group, count] of [
    ['economy', 3],
    ['living', 4],
    ['finance', 3],
  ] as const)
    it(`${group} keeps its metric sections together`, () => {
      const html = renderToStaticMarkup(<EconomyCharts world={createWorld(42)} group={group} />);
      expect(html.match(/data-chart=/g)).toHaveLength(count);
      if (group === 'living') {
        expect(html).toContain('data-chart="classes"');
        expect(html).toContain('data-chart="rates"');
      }
    });
  it('shows the poverty threshold once in the class chart after two monthly records', () => {
    const world = createWorld(42);
    for (let i = 1; i <= 2; i++) {
      world.tick = i * METRICS_EVERY;
      recordMetrics(world);
    }
    try {
      for (const [lang, label] of [
        ['ko', '빈곤선 5'],
        ['en', 'Poverty line 5'],
      ] as const) {
        setLang(lang);
        const html = renderToStaticMarkup(<EconomyCharts world={world} group="living" />);
        const chart = html.split('data-chart="classes"')[1].split('</section>')[0];
        expect(chart.replace(/<[^>]+>/g, '')).toContain(label);
        expect(chart).not.toMatch(/자본가|capitalist|5 5<\/div>/i);
      }
    } finally {
      setLang('ko');
    }
  });
  it('opens incoming kingdom links in comparison without the old pop/news sections', () => {
    const world = createWorld(42),
      html = renderToStaticMarkup(
        <NavigationProvider>
          <BottomPanel world={world} kingdomId={world.kingdoms[1].id} onViewKingdom={() => {}} onBuilding={() => {}} />
        </NavigationProvider>,
      );
    expect(html).toContain('kingdom-comparison');
    expect(html).not.toContain('trends-v2');
    expect(html).not.toContain('notice-timeline');
    expect(html).not.toContain('pop-table');
  });
});
