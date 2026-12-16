'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Toolbox } = require('./load');

const uuid = Toolbox.get('uuid').logic;
const zeros = (arr) => arr.fill(0);
const ones = (arr) => arr.fill(255);
const RFC = /^[0-9a-f]{8}-[0-9a-f]{4}-[47][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('uuid: v4 and v7 have version and variant bits', () => {
  assert.equal(uuid.v4(zeros), '00000000-0000-4000-8000-000000000000');
  assert.equal(uuid.v4(ones), 'ffffffff-ffff-4fff-bfff-ffffffffffff');
  assert.equal(uuid.v7(1797451200000, zeros), '01a28070-b600-7000-8000-000000000000');
  for (let i = 0; i < 50; i++) {
    assert.match(uuid.v4(require('node:crypto').webcrypto.getRandomValues.bind(require('node:crypto').webcrypto)), RFC);
  }
});

test('uuid: v7 sorts by time', () => {
  const a = uuid.v7(1000, ones);
  const b = uuid.v7(1001, zeros);
  assert.ok(a < b);
});

test('uuid: styles', () => {
  const u = '0189b9ad-4bb0-7c3e-9a1f-1234567890ab';
  assert.equal(uuid.style(u, { upper: true }), '0189B9AD-4BB0-7C3E-9A1F-1234567890AB');
  assert.equal(uuid.style(u, { hyphens: false }), '0189b9ad4bb07c3e9a1f1234567890ab');
  assert.equal(uuid.style(u, { braces: true }), '{0189b9ad-4bb0-7c3e-9a1f-1234567890ab}');
});

test('uuid: inspect reads versions and times', () => {
  const v7 = uuid.inspect(uuid.v7(1797451200000, zeros).toUpperCase());
  assert.equal(v7.version, 7);
  assert.equal(v7.variant, 'RFC 9562');
  assert.equal(v7.time.toISOString(), '2026-12-16T20:00:00.000Z');
  const v1 = uuid.inspect('{C232AB00-9414-11EC-B3C8-9F6BDECED846}');
  assert.equal(v1.version, 1);
  assert.equal(v1.time.toISOString(), '2022-02-22T19:22:22.000Z');
  assert.equal(uuid.inspect('00000000000000000000000000000000').special, 'nil');
  assert.equal(uuid.inspect('not-a-uuid'), null);
  assert.equal(uuid.inspect('6ba7b810-9dad-11d1-80b4-00c04fd430c8').canonical, '6ba7b810-9dad-11d1-80b4-00c04fd430c8');
});
