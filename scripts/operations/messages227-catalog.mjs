import assert from 'node:assert/strict';
import {canonicalDefinitionLf, sha256} from '../testing/maintenance-db-contract.mjs';

const digest = 'enqueue_low_stock_digest227_internal';
// Only the bodies of these existing functions change. Their exact new source is
// pinned, and everything else about them must equal the 226 catalog.
export const messages227Definitions = Object.freeze({
  _build_business_summary_before_phase6: 'ca948f241350da784105d8d52200121c867f9a539d14c81fab204c3c57e3c0a6',
  enqueue_automation_event: 'b55dc8c9f339cd4fcd70ff02b144d1ab3f80281278c1d108094d27e949423013',
  enqueue_closed_shift_automation_event: 'f909a7e00ae73adbc745db268428b7ab7a1ca0e526a9e9dea213f8b8125a6c69',
  enqueue_low_stock_digest227_internal: 'b55478829634a179fc74a2d55e2e1ad67f16c670c84f4ce7e1a2455668b3f916',
  enqueue_order_automation_event: '7da61b4f160595a9eb50a3d74d9bee7e0b1bb5ac7f47f423176e3600b2026968',
  enqueue_stock_automation_event: '22e67daf12ea72e0f5962bd38303c87f3566b4b906413a781d917b4dd219a917',
  scan_core_business_alerts: '43a7a933a7e00a99f9eba0a6649676313e055e04f9395633239104de4969cab0',
  scan_deferred_cheque_alerts_internal: '437fa604b58501f56ffd34bf1b93f803cedb27a66b39c28592c2ab347cb4d01a',
  sync_stock_alert: 'f9721b35ff3e50393b7e14caa95c66fa290386aab9cd4f94e92d83b4a91fdedc',
});
const nameOf = row => row.identity.slice(0, row.identity.indexOf('('));
const changed = row => row.schema === 'public' && Object.hasOwn(messages227Definitions, nameOf(row));
const orderTrigger = 'trg_enqueue_order_automation_event';
const stockTrigger = 'trg_sync_stock_alert_from_product';
const eventTypes = 'automation_events_event_type_check';
const isOrderTrigger = row => row.schema === 'public' && row.table === 'orders' && row.name === orderTrigger;
const isStockTrigger = row => row.schema === 'public' && row.table === 'products' && row.name === stockTrigger;
const isEventTypes = row => row.schema === 'public' && row.table === 'automation_events' && row.name === eventTypes;
const only = (rows, match, code) => {
  const found = rows.filter(match);
  assert.equal(found.length, 1, code);
  return found[0];
};

// The prior catalog comes from the approved 226 reference. This verifies the
// reviewed delta and compares every other object exactly.
export function assertMessages227CatalogDelta(before, after) {
  const added = only(after.functions, row => row.schema === 'public' && nameOf(row) === digest, 'MESSAGES227_FUNCTION');
  assert.equal(before.functions.some(row => nameOf(row) === digest), false, 'MESSAGES227_FUNCTION_ALREADY_EXISTS');
  assert.equal(added.identity, digest + '(p_observed_at timestamp with time zone)', 'MESSAGES227_FUNCTION_SIGNATURE');
  assert.equal(added.owner, 'postgres', 'MESSAGES227_FUNCTION_OWNER');
  assert.equal(added.kind, 'f', 'MESSAGES227_FUNCTION_KIND');
  assert.deepEqual(added.acl, ['postgres=X/postgres'], 'MESSAGES227_FUNCTION_ACL');
  assert.deepEqual(added.configuration, ['search_path=public, pg_temp'], 'MESSAGES227_FUNCTION_PATH');
  assert.match(added.definition, /\bSECURITY DEFINER\b/u, 'MESSAGES227_FUNCTION_DEFINER');

  const prior = new Map(before.functions.filter(changed).map(row => [row.identity, row]));
  assert.equal(prior.size, Object.keys(messages227Definitions).length - 1, 'MESSAGES227_PRIOR_FUNCTIONS');
  const functions = after.functions.filter(row => row !== added).map(row => {
    if (!changed(row)) return row;
    const previous = prior.get(row.identity);
    assert.ok(previous, 'MESSAGES227_FUNCTION_IDENTITY');
    assert.equal(sha256(canonicalDefinitionLf(row.definition)), messages227Definitions[nameOf(row)], 'MESSAGES227_DEFINITION:' + nameOf(row));
    return {...row, definition: previous.definition};
  });
  assert.equal(sha256(canonicalDefinitionLf(added.definition)), messages227Definitions[digest], 'MESSAGES227_DEFINITION:' + digest);

  // The order message now waits for the order lines; the alert follows a family change.
  const order = only(after.triggers, isOrderTrigger, 'MESSAGES227_ORDER_TRIGGER');
  const priorOrder = only(before.triggers, isOrderTrigger, 'MESSAGES227_PRIOR_ORDER_TRIGGER');
  assert.match(order.definition, /^CREATE CONSTRAINT TRIGGER .* AFTER INSERT OR UPDATE OF delivery_zone ON public\.orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION (?:public\.)?enqueue_order_automation_event\(\)$/u, 'MESSAGES227_ORDER_TRIGGER_DEFINITION');
  assert.deepEqual({...order, definition: priorOrder.definition}, priorOrder, 'MESSAGES227_ORDER_TRIGGER_CHANGED');
  const stock = only(after.triggers, isStockTrigger, 'MESSAGES227_STOCK_TRIGGER');
  const priorStock = only(before.triggers, isStockTrigger, 'MESSAGES227_PRIOR_STOCK_TRIGGER');
  assert.equal(stock.definition, priorStock.definition.replace('min_stock_level, is_active ON', 'min_stock_level, is_active, is_flavor_master ON'), 'MESSAGES227_STOCK_TRIGGER_DEFINITION');
  assert.notEqual(stock.definition, priorStock.definition, 'MESSAGES227_STOCK_TRIGGER_DEFINITION');
  assert.deepEqual({...stock, definition: priorStock.definition}, priorStock, 'MESSAGES227_STOCK_TRIGGER_CHANGED');
  const triggers = after.triggers.map(row => row === order ? priorOrder : row === stock ? priorStock : row);

  const deferred = only(after.constraints, isOrderTrigger, 'MESSAGES227_ORDER_CONSTRAINT');
  assert.deepEqual(deferred, {
    name: orderTrigger, type: 't', local: true, match: ' ', table: 'orders', schema: 'public', onDelete: ' ', onUpdate: ' ',
    noInherit: true, validated: true, deferrable: true, definition: 'TRIGGER DEFERRABLE INITIALLY DEFERRED',
    inheritanceCount: 0, initiallyDeferred: true,
  }, 'MESSAGES227_ORDER_CONSTRAINT');
  const types = only(after.constraints, isEventTypes, 'MESSAGES227_EVENT_TYPES');
  const priorTypes = only(before.constraints, isEventTypes, 'MESSAGES227_PRIOR_EVENT_TYPES');
  assert.equal(types.definition, priorTypes.definition.replace("'cheque_returned'::text", "'cheque_returned'::text, 'low_stock_digest'::text"), 'MESSAGES227_EVENT_TYPES_DEFINITION');
  const constraints = after.constraints.filter(row => row !== deferred).map(row => row === types ? {...types, definition: priorTypes.definition} : row);

  const sorted = catalog => Object.fromEntries(Object.entries(catalog).map(([key, rows]) =>
    [key, ['functions', 'triggers', 'constraints'].includes(key) ? [...rows].map(row => JSON.stringify(row)).sort() : rows]));
  assert.deepEqual(sorted({...after, functions, triggers, constraints}), sorted(before), 'MESSAGES227_CHANGED_EXISTING_CATALOG');
}
