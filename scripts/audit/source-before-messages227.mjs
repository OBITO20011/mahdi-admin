import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {canonicalLf, sha256} from '../testing/maintenance-db-contract.mjs';

// Only historical tests and reference projections use these exact source versions.
export const messages227Baseline = '4c4f2a7bf9ee81c7c1fa2efea59dbe28370c9c3e';
const indexFile = 'scripts/audit/messages227-source-pins.json';
const current = file => canonicalLf(readFileSync(new URL('../../' + file, import.meta.url), 'utf8'));
const indexText = current(indexFile);
const index = JSON.parse(indexText);
assert.equal(index.format, 1);
assert.equal(index.baseline, messages227Baseline);
export const messages227Pins = index.entries;
const originals = new Map();
const fromGit = (reference, file) => canonicalLf(execFileSync('git', ['show', reference + ':' + file], {
  cwd: new URL('../..', import.meta.url),
  encoding: 'utf8',
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
  maxBuffer: 32 * 1024 ** 2,
}));

export function sourceBeforeMessages227(file, text) {
  if (text === null) return null;
  if (file === indexFile && canonicalLf(text) === indexText) return null;
  const pin = messages227Pins[file];
  if (!pin || sha256(canonicalLf(text)) !== pin.after) return text;
  if (pin.before === null) return null;
  if (!originals.has(file)) {
    // Dry-run references also use this view with child processes forbidden.
    const lines = canonicalLf(text).split('\n');
    for (const {start, afterCount, beforeLines} of pin.inverse.toReversed()) {
      lines.splice(start, afterCount, ...beforeLines);
    }
    const original = lines.join('\n');
    assert.equal(sha256(original), pin.before, 'MESSAGES227_HISTORY_BASELINE_DRIFT:' + file);
    originals.set(file, original);
  }
  return originals.get(file);
}

export function restoreMessages227Hashes(rows) {
  return rows.flatMap(row => {
    const pin = messages227Pins[row.file];
    if (!pin || row.sha256 !== pin.after) return [row];
    assert.equal(sha256(current(row.file)), pin.after, 'MESSAGES227_HISTORY_SOURCE_CHANGED:' + row.file);
    return pin.before === null ? [] : [{...row, sha256: pin.before}];
  });
}

export function pathsBeforeMessages227(files, reference) {
  return files.filter(file => {
    if (file !== indexFile && !messages227Pins[file]) return true;
    const raw = current(file);
    const before = sourceBeforeMessages227(file, raw);
    if (before === null) return false;
    if (before === raw || !reference) return true;
    try {
      return sha256(fromGit(reference, file)) !== sha256(before);
    } catch {
      return true;
    }
  });
}
