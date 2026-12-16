'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { nextVersion, sortTags, releaseNotes } = require('../scripts/release');

const dec = new Date(Date.UTC(2026, 11, 16));

test('first release of a month starts at 1', () => {
  assert.equal(nextVersion([], dec), 'v2026.12.1');
  assert.equal(nextVersion(['v2026.11.4', 'v0.1.0'], dec), 'v2026.12.1');
});

test('version counts up within the month, numerically', () => {
  assert.equal(nextVersion(['v2026.12.1', 'v2026.12.2'], dec), 'v2026.12.3');
  assert.equal(nextVersion(['v2026.12.9', 'v2026.12.10'], dec), 'v2026.12.11');
});

test('old tags without v keep the numbering going', () => {
  assert.equal(nextVersion(['2026.12.1'], dec), 'v2026.12.2');
});

test('month is zero padded and uses UTC', () => {
  assert.equal(nextVersion([], new Date(Date.UTC(2027, 0, 1, 0, 30))), 'v2027.01.1');
});

test('tags sort by date and counter, other tags are ignored', () => {
  assert.deepEqual(sortTags(['v2026.12.10', 'v1.0.0', '2026.12.2', 'v2026.01.5']), ['v2026.01.5', '2026.12.2', 'v2026.12.10']);
});

test('release notes group conventional commits and skip merges', () => {
  const notes = releaseNotes([
    'feat: add uuid tool',
    'Merge pull request #7 from jannikjordan/dev',
    'fix(base64): handle empty input',
    'chore(deps): bump actions/checkout from 6 to 7',
    'docs: readme links'
  ]);
  assert.match(notes, /## Features\n\n- feat: add uuid tool/);
  assert.match(notes, /## Fixes\n\n- fix\(base64\): handle empty input/);
  assert.match(notes, /## Dependencies\n\n- chore\(deps\): bump actions\/checkout/);
  assert.match(notes, /## Other changes\n\n- docs: readme links/);
  assert.doesNotMatch(notes, /Merge pull request/);
});

test('release notes say so when there is nothing new', () => {
  assert.match(releaseNotes([]), /No changes since the last release/);
});
