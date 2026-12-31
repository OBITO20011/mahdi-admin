import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { futureMigrationViolations } from '../scripts/testing/maintenance-db-contract.mjs';
import { assertMessages227CatalogDelta, messages227Definitions } from '../scripts/operations/messages227-catalog.mjs';

const read = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const migration = read('supabase/migrations/227_owner_message_details.sql');
const catalog = (ceiling: number) => JSON.parse(read(`docs/operations/TABLE_ACCESS_AFTER_${ceiling}.json`)).catalog;
type Row = {schema: string; identity: string; name: string; table: string; definition: string; acl: string[] | null};

test('227 changes no saved row, price, stock quantity, grant or schedule while it is applied', () => {
  // Function bodies are quoted. Everything outside them runs during the upgrade.
  const applied = migration.replace(/\$(\w*)\$[\s\S]*?\$\1\$/gu, "''").replace(/--[^\n]*/gu, '');
  assert.doesNotMatch(applied, /\b(?:INSERT\s+INTO|UPDATE\s+(?:public|sales_lite\d)\.|DELETE\s+FROM|TRUNCATE|GRANT)\b/iu);
  assert.doesNotMatch(applied, /cron\.|net\.http|vault\./iu);
  assert.match(migration, /REVOKE [^;]*ON FUNCTION public\.enqueue_low_stock_digest227_internal\(timestamptz\)[^;]*;/u);
});

test('only the exact reviewed 227 bytes may replace the existing summary function', () => {
  assert.deepEqual(futureMigrationViolations(migration), []);
  assert.deepEqual(futureMigrationViolations(migration + '\n-- unreviewed\n'), ['NEW_BEFORE_FUNCTION']);
  assert.deepEqual(futureMigrationViolations(
    'CREATE OR REPLACE FUNCTION public._build_business_summary_before_phase6() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;',
  ), ['NEW_BEFORE_FUNCTION']);
});

test('owner messages follow the approved timing', () => {
  assert.match(migration, /due_date=v_day\+1/u);
  assert.match(migration, /'newOrderMinutes', 10/u);
  assert.match(migration, /CREATE CONSTRAINT TRIGGER trg_enqueue_order_automation_event[\s\S]*?DEFERRABLE INITIALLY DEFERRED/u);
});

test('the 226 to 227 catalog delta is exactly the reviewed list', () => {
  const before = catalog(226);
  const after = catalog(227);
  assert.doesNotThrow(() => assertMessages227CatalogDelta(before, after));
  assert.equal(after.functions.filter((row: Row) => row.schema === 'public').length,
    before.functions.filter((row: Row) => row.schema === 'public').length + 1);
  assert.equal(Object.keys(messages227Definitions).length, 9);

  const refuses = (change: (value: ReturnType<typeof catalog>) => void, code: RegExp) => {
    const changed = structuredClone(after);
    change(changed);
    assert.throws(() => assertMessages227CatalogDelta(before, changed), code);
  };
  const named = (value: {functions: Row[]}, name: string) => {
    const row = value.functions.find(item => item.schema === 'public' && item.identity.startsWith(name + '('));
    assert.ok(row, name);
    return row;
  };
  refuses(value => { named(value, 'enqueue_low_stock_digest227_internal').acl = ['postgres=X/postgres', 'anon=X/postgres']; },
    /MESSAGES227_FUNCTION_ACL/u);
  refuses(value => { named(value, 'sync_stock_alert').definition += '\n-- drift'; }, /MESSAGES227_DEFINITION:sync_stock_alert/u);
  refuses(value => { named(value, 'sync_stock_alert').acl = ['anon=X/postgres']; }, /MESSAGES227_CHANGED_EXISTING_CATALOG/u);
  refuses(value => { named(value, 'create_pos_sale_v2').definition += '\n-- drift'; }, /MESSAGES227_CHANGED_EXISTING_CATALOG/u);
  refuses(value => {
    const row = value.triggers.find((item: Row) => item.name === 'trg_enqueue_order_automation_event');
    row.definition = row.definition.replace('INITIALLY DEFERRED', 'INITIALLY IMMEDIATE');
  }, /MESSAGES227_ORDER_TRIGGER_DEFINITION/u);
  refuses(value => {
    const row = value.constraints.find((item: Row) => item.name === 'automation_events_event_type_check');
    row.definition = row.definition.replace("'low_stock_digest'::text", "'anything'::text");
  }, /MESSAGES227_EVENT_TYPES_DEFINITION/u);
  assert.throws(() => assertMessages227CatalogDelta(after, after), /MESSAGES227_FUNCTION_ALREADY_EXISTS/u);
});
