import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('../src/components/ProductDetailsModal.tsx', import.meta.url), 'utf8');

test('the product window grows with its content instead of staying at half the screen', () => {
  const panel = source.match(/className="(absolute inset-0 [^"]*sm:top-1\/2[^"]*)"/u)?.[1].split(' ') ?? [];
  // top-1/2 together with the inherited bottom-0 would fix the height at 50%.
  assert.ok(panel.includes('sm:bottom-auto'));
  assert.ok(panel.includes('sm:h-auto'));
  assert.ok(panel.includes('sm:max-h-[94vh]'));
});

test('a long flavor list scrolls inside its column and never widens the window', () => {
  const grid = source.slice(source.indexOf('sm:grid-cols-[0.9fr_1.1fr]'));
  const columns = [...grid.matchAll(/^ {12}<div className="([^"]+)"/gmu)].slice(0, 2).map(match => match[1].split(' '));
  assert.equal(columns.length, 2);
  for (const column of columns) assert.ok(column.includes('min-w-0'));
});
