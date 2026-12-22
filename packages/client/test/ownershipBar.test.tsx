import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createWorld } from '@econ/sim';
import { expect, it } from 'vitest';
import { OwnershipBar } from '../src/views/OwnershipBar';

it('keeps both owners in the tooltip even when one share is too small for a label', () => {
  const world = createWorld(42);
  const manor = world.buildings.find((b) => b.typeId === 'manor')!;
  const finance = world.buildings.find((b) => b.typeId === 'finance')!;
  const mill = world.buildings.find((b) => b.typeId === 'lumber')!;
  mill.level = 20000;
  mill.owners = { [manor.id]: 1, [finance.id]: 19999 };
  const html = renderToStaticMarkup(<OwnershipBar world={world} buildings={[mill]} />);
  expect(html).toMatch(/data-help="[^"]*&lt;0\.01%[^"]*&gt;99\.99%/);
  expect(html.match(/gu-share-segment/g)).toHaveLength(2);
});
