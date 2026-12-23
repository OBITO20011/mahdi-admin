import assert from 'node:assert/strict';
import test from 'node:test';
import {readChangedCartPrices} from '../src/features/pos/cartPriceCheck';
import type {PosCartItem} from '../src/features/pos/posV2Cart';
import type {Product} from '../src/types';

const item = (id: string, unitPrice: number, v2Line: unknown) =>
  ({id: `line-${id}`, productId: id, productName: id, unitPrice, v2Line}) as unknown as PosCartItem;
const items = [
  item('a', 0.25, {commercial_line_kind: 'base_unit'}),
  item('b', 3, {commercial_line_kind: 'legacy_single_sku_parcel'}),
  item('c', 5, {commercial_line_kind: 'configurable_parcel', parcel_configuration_id: 'config'}),
];
const reader = (retailPrice: number, salePackagePrice: number) => async () => ({retailPrice, salePackagePrice}) as Product;

test('unchanged server prices report no difference', async () => {
  assert.deepEqual(await readChangedCartPrices(items, new Map([['config', 5000]]), reader(0.25, 3)), []);
});

test('each sale method compares with its own current price', async () => {
  const changes = await readChangedCartPrices(items, new Map([['config', 5500]]), reader(0.3, 3.25));
  assert.deepEqual(changes.map(change => [change.itemId, change.previousPrice, change.unitPrice]),
    [['line-a', 0.25, 0.3], ['line-b', 3, 3.25], ['line-c', 5, 5.5]]);
});

test('a failed read stops the check, a missing product is left to the server', async () => {
  await assert.rejects(readChangedCartPrices(items, new Map(), async () => {throw new Error('offline');}));
  assert.deepEqual(await readChangedCartPrices(items, new Map(), async () => null), []);
});
