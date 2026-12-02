import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { configuredParcelUnitError, parcelUnitSaveError } from '../src/features/products/parcelUnitMessages';

const packet = { nameAr: 'باكيت' };
const parcel = { nameAr: 'طرد' };
const carton = { nameAr: 'كرتونة' };

test('missing parcel unit gives the setup path; existing carton units are valid', () => {
  assert.match(configuredParcelUnitError('باكيت', 'طرد', [packet]) ?? '', /أضف وحدة «طرد».*الطرود والوحدات/u);
  assert.equal(configuredParcelUnitError('باكيت', 'طرد', [packet, parcel]), null);
  assert.equal(configuredParcelUnitError('باكيت', 'كرتونة', [packet, carton]), null);
  assert.equal(configuredParcelUnitError('باكيت', 'طرد', []), null);
});

test('saved packet-as-parcel and the database error explain distinct units', () => {
  const guard = 'PRICES225_DISTINCT_PARCEL_UNIT_REQUIRED: اختر للطرد وحدة تختلف عن وحدة المحتوى.';
  assert.equal(configuredParcelUnitError('باكيت', 'باكيت', [packet, parcel]), 'اختر للطرد وحدة بيع تختلف عن وحدة المحتوى.');
  assert.equal(parcelUnitSaveError('باكيت', 'باكيت', [packet, parcel], [guard]), 'اختر للطرد وحدة بيع تختلف عن وحدة المحتوى.');
  assert.match(parcelUnitSaveError('باكيت', 'طرد', [], [guard]) ?? '', /أضف وحدة «طرد»/u);
  assert.equal(parcelUnitSaveError('باكيت', 'طرد', [packet], ['P0001', undefined, 'خطأ مختلف']), null);
});

test('cutover notes require SALE-CARTON before adding parcel products', () => {
  const doc = readFileSync('docs/operations/GO_LIVE_CUTOVER_OFF_ARCHIVE_AR.md', 'utf8');
  const step = doc.split('\n').find(line => line.includes('3.1أ الوحدات'));
  assert.match(step ?? '', /SALE-CARTON\) قبل إضافة أي صنف يُباع بالطرد، لأن وحدة بيع الطرد يجب أن تختلف عن وحدة محتواه/u);
});
