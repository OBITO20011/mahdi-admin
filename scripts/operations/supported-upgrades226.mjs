import assert from 'node:assert/strict';
import {operationalSchema} from './operational-schema.mjs';
import {assertSupportedUpgrade227} from './supported-upgrades227.mjs';

const prior = Object.freeze([222, 223, 224, 225]);

export function assertSupportedUpgrade226(version, schema = operationalSchema) {
  if (schema.ceiling === 227) return assertSupportedUpgrade227(version, schema);
  assert.equal(schema.ceiling, 226, 'UPGRADE_ADAPTER_NOT_CURRENT');
  assert.equal(schema.upgradeCommand, 'frankfurt-owner-upgrade226', 'UPGRADE_ADAPTER_NOT_CURRENT');
  assert.ok(prior.includes(version) && schema.legacyArchiveCeilings.includes(version), 'UPGRADE_ADAPTER_NOT_CURRENT');
}
