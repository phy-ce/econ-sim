import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FromWorker, ToWorker } from '../src/protocol';

const messages: FromWorker[] = [];
const worker = {
  postMessage: (msg: FromWorker) => messages.push(structuredClone(msg)),
  onmessage: (_event: { data: ToWorker }) => {},
};

function send(data: ToWorker) {
  messages.length = 0;
  worker.onmessage({ data });
  return messages.slice();
}

function save() {
  const [msg] = send({ type: 'save' });
  if (msg?.type !== 'saved') throw new Error('Expected saved world');
  return msg.json;
}

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal('self', worker);
  await import('../src/sim.worker');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('rejects incomplete saves without replacing the running world', () => {
  const original = save();
  for (const damage of [
    { history: null },
    { events: [null] },
    { version: undefined },
    { tick: -1 },
    { companies: [] },
    { version: 999 },
  ]) {
    const world = { ...JSON.parse(original), ...damage };
    expect(send({ type: 'load', world, manual: true })).toEqual([{ type: 'loadResult', ok: false, manual: true }]);
    expect(save()).toBe(original);
  }
  expect(send({ type: 'stepOnce' })[0]).toMatchObject({ type: 'state', world: { tick: 1 } });
});

it('round-trips optional intra-day progress and rejects invalid values', () => {
  const world = JSON.parse(save());
  send({ type: 'speed', ticksPerSecond: 1 });
  vi.advanceTimersByTime(500);
  const [saved] = send({ type: 'save', includeClock: true });
  if (saved.type !== 'saved') throw new Error('Expected saved world');
  expect(saved.dayProgress).toBeCloseTo(0.5);
  expect(send({ type: 'load', world, dayProgress: saved.dayProgress })[1]).toMatchObject({ hour: 12 });
  for (const dayProgress of [-1, NaN, 1, Infinity, undefined]) {
    expect(send({ type: 'load', world, dayProgress })[1]).toMatchObject({ hour: 0 });
  }
});

it('restores a previous day and its full history after migration', () => {
  const world = JSON.parse(save());
  send({ type: 'stepOnce' });
  const result = send({ type: 'load', world: { ...world, version: 17 } });
  expect(result[0]).toEqual({ type: 'loadResult', ok: true, manual: false });
  expect(result[1]).toMatchObject({
    type: 'state',
    world: { tick: world.tick, version: world.version },
    resetHistory: true,
    history: world.history,
  });
});
