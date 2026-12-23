import assert from 'node:assert/strict';
import test from 'node:test';
import {handleGuestOrderRequest} from '../supabase/functions/submit-guest-order/index.ts';
import {exceedsStockShare, guestStockDemand} from '../supabase/functions/submit-guest-order/orderGuard.ts';

const product = '33333333-3333-4333-8333-333333333333';
const orderId = '44444444-4444-4444-8444-444444444444';
const customerId = '55555555-5555-4555-8555-555555555555';
const key = '11111111-1111-4111-8111-111111111111';
const parcels = (parcel_quantity: number) => ({commercial_line_kind: 'legacy_single_sku_parcel', product_id: product,
  parcel_quantity, units_per_parcel: 12, expected_unit_price_in_minor_units: 1000});
const units = (base_quantity: number) => ({commercial_line_kind: 'base_unit', product_id: product,
  base_quantity, expected_unit_price_in_minor_units: 100});

async function submit(items: unknown[], options: {available?: number; open?: number; saved?: boolean;
  unreadable?: boolean; lite?: boolean; rejection?: string; maxOpen?: string} = {}) {
  const calls: {path: string; body: Record<string, unknown>}[] = [];
  const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {status});
  const response = await handleGuestOrderRequest(new Request('https://project.supabase.co/functions/v1/submit-guest-order', {
    method: 'POST',
    headers: {origin: 'http://127.0.0.1:4174', 'x-forwarded-for': '203.0.113.80'},
    body: JSON.stringify({contractVersion: 'phase3-customer-reservation-v2', idempotencyKey: key,
      clientSessionId: '22222222-2222-4222-8222-222222222222', turnstileToken: 'opaque', items,
      customer: {fullName: 'عميل اختبار', phone: '0791234567'}}),
  }), {
    getEnv: name => ({SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service', SUPABASE_ANON_KEY: 'public',
      TURNSTILE_SECRET_KEY: 'secret', GUEST_ORDER_HASH_SECRET: 'isolated-hmac-secret-with-sufficient-entropy',
      TURNSTILE_ALLOWED_HOSTNAMES: 'nawasrah-store.pages.dev', GUEST_ORDER_MAX_OPEN: options.maxOpen} as Record<string, string | undefined>)[name],
    fetchImpl: async (input, init) => {
      const url = new URL(String(input));
      const name = url.pathname.split('/').at(-1)!;
      calls.push({path: name, body: typeof init?.body === 'string' && init.body.startsWith('{') ? JSON.parse(init.body) : {}});
      if (name === 'siteverify') return json({success: true, action: 'guest-order', hostname: 'nawasrah-store.pages.dev'});
      if (name === 'authorize_guest_order_gateway') return json({allowed: true});
      if (name === 'lite1_operating_mode') return json({contractVersion: 'sales-only-phase2-v1', fullAccounting: !options.lite});
      if (name === 'orders') {
        if (options.unreadable) return json({}, 403);
        const rows = url.searchParams.has('idempotency_key') ? Number(options.saved ?? false) : options.open ?? 0;
        return json(Array.from({length: rows}, () => ({id: orderId})));
      }
      if (name === 'public_storefront_catalog_page225') {
        assert.equal(new Headers(init?.headers).get('apikey'), 'public');
        return json({items: [{id: product, availableQuantity: options.available ?? 1200, unitsPerSalePackage: 12}]});
      }
      if (name === 'submit_guest_customer_order_v2' || name === 'lite1_guest2') return options.rejection
        ? json({code: 'P0001', message: options.rejection}, 400)
        : json({success: true, order_id: orderId, order_number: 'WEB-1', customer_id: customerId, customer_address_id: customerId, customer_reused: true});
      if (name === 'finalize_guest_order_gateway') return new Response(null, {status: 204});
      throw new Error('Unexpected isolated URL: ' + url);
    },
  });
  const paths = calls.map(call => call.path);
  return {status: response.status, body: await response.json() as Record<string, unknown>, paths, calls,
    wrote: paths.includes('submit_guest_customer_order_v2') || paths.includes('lite1_guest2')};
}

test('fixed quantity limits reject before Turnstile or any database call', async () => {
  for (const items of [[parcels(101)], [units(501)], [parcels(100), parcels(100), parcels(100), parcels(1)]]) {
    const result = await submit(items);
    assert.equal(result.status, 400);
    assert.equal(result.body.code, 'quantity_limit');
    assert.deepEqual(result.paths, []);
  }
});

test('one order cannot reserve more than half of the available stock', async () => {
  assert.equal((await submit([parcels(50)])).status, 200);
  const rejected = await submit([parcels(51)]);
  assert.equal(rejected.status, 409);
  assert.equal(rejected.body.code, 'quantity_limit');
  assert.equal(rejected.wrote, false);
  assert.equal(rejected.calls.at(-1)?.path, 'finalize_guest_order_gateway');
  assert.equal(rejected.calls.at(-1)?.body.p_outcome, 'order_rejected');
});

test('low stock still allows three parcels, and lines of one product add up', () => {
  const row = [{id: product, availableQuantity: 36, unitsPerSalePackage: 12}];
  assert.equal(exceedsStockShare(guestStockDemand([parcels(3)]), row), false);
  assert.equal(exceedsStockShare(guestStockDemand([parcels(3), units(1)]), row), true);
  assert.equal(guestStockDemand([{commercial_line_kind: 'configurable_parcel', parcel_instances: [
    {components: [{product_id: product, base_quantity: 5}]}, {components: [{product_id: product, base_quantity: 7}]},
  ]}]).get(product), 12);
});

test('open website orders are capped, with an environment override', async () => {
  assert.equal((await submit([parcels(1)], {open: 39})).status, 200);
  const rejected = await submit([parcels(1)], {open: 40});
  assert.equal(rejected.status, 409);
  assert.equal(rejected.body.code, 'too_many_open_orders');
  assert.equal(rejected.wrote, false);
  assert.equal((await submit([parcels(1)], {open: 2, maxOpen: '2'})).status, 409);
});

test('a saved attempt is replayed even when the limits are now exceeded', async () => {
  const replay = await submit([parcels(100)], {saved: true, open: 99, available: 1});
  assert.equal(replay.status, 200);
  assert.equal(replay.wrote, true);
});

test('unreadable checks and the quantity counter mode keep ordering available', async () => {
  assert.equal((await submit([parcels(60)], {unreadable: true})).status, 200);
  const lite = await submit([parcels(60)], {lite: true, open: 99});
  assert.equal(lite.status, 200);
  assert.equal(lite.paths.includes('orders'), false);
});

test('the response does not reveal an existing customer', async () => {
  const {body} = await submit([parcels(1)]);
  assert.equal(body.customer_reused, false);
  assert.equal(body.customer_id, orderId);
  assert.equal(body.customer_address_id, orderId);
  assert.doesNotMatch(JSON.stringify(body), new RegExp(customerId, 'u'));
});

test('a changed price or delivery fee has its own message', async () => {
  const result = await submit([parcels(1)], {rejection: 'PHASE3_CUSTOMER_QUOTE_STALE: Accepted totals changed.'});
  assert.equal(result.body.code, 'quote_changed');
  assert.match(String(result.body.error), /أجرة التوصيل/u);
});
