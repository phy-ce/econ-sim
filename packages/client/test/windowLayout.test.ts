import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { WindowWorkspace } from '../src/views/WindowWorkspace';
import type { WindowDefinition, WindowId } from '../src/views/WindowWorkspace';
import { assignPlacements, initialWindow } from '../src/windowLayout';
import { tokenDefaults } from '../src/ui/tokens';

describe('initial window placement', () => {
  it.each([1080, 1028, 950])('keeps the centre clear at 1920 × %i', (height) => {
    const bounds = { width: 1920, height: height - 44 - 38 };
    const ids: WindowId[] = ['market', 'construction', 'region', 'research'];
    const slots = assignPlacements({}, ids);
    const [left, right, belowLeft, belowRight] = ids.map((id) => initialWindow(id, slots[id]!, bounds, tokenDefaults));
    expect(left.x).toBe(24);
    expect(right.x - left.x - left.width).toBe(1032);
    expect(belowLeft.x).toBe(left.x);
    expect(belowRight.x).toBe(right.x);
    for (const lower of [belowLeft, belowRight]) {
      expect(lower.y).toBe(left.height + 8);
      expect(lower.y + lower.height).toBe(bounds.height);
    }
  });
  it('keeps placements when focus changes and reuses a free position', () => {
    const slots = assignPlacements({}, ['map', 'region', 'market', 'state', 'research']);
    expect(assignPlacements(slots, ['market', 'research', 'state', 'region'])).toEqual(slots);
    expect(assignPlacements(slots, ['market', 'research', 'state', 'news', 'construction'])).toEqual({
      market: 1,
      research: 1,
      state: 0,
      news: 0,
      construction: 2,
    });
  });
  it.each([378, 868, 998])('keeps all seven windows within a %ipx workspace', (height) => {
    const ids: WindowId[] = ['region', 'market', 'trends', 'news', 'state', 'construction', 'research'];
    const placements = assignPlacements({}, ids);
    const headers = new Set<string>();
    for (const id of ids) {
      const p = initialWindow(id, placements[id]!, { width: 1280, height }, tokenDefaults);
      headers.add([p.x, p.y].join(','));
      expect(p.y + p.height).toBeLessThanOrEqual(height);
      expect(p.x + p.width).toBeLessThanOrEqual(1280);
    }
    expect(headers.size).toBe(ids.length);
  });
});
describe('multiple floating windows', () => {
  it('keeps three windows visible together rather than evicting a side', () => {
    const ids: WindowId[] = ['region', 'market', 'state'];
    const windows: WindowDefinition[] = [
      { id: 'map', title: 'Map', icon: null, content: 'map' },
      ...ids.map((id) => ({ id, title: id, icon: null, content: id })),
    ];
    const html = renderToStaticMarkup(
      React.createElement(WindowWorkspace, { windows, opened: ids, onOpened: () => {} }),
    );
    expect((html.match(/<section /g) ?? []).length).toBe(3);
    expect(html).not.toContain('<section hidden');
    expect((html.match(/aria-pressed="true"/g) ?? []).length).toBe(3);
  });
});
