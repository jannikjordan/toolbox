'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Toolbox } = require('./load');

const { calculate, parseV6, v6 } = Toolbox.get('subnet').logic;
const rows = (calc) => Object.fromEntries(calc.rows.map((r) => [r.label, r.value]));

test('subnet: IPv4 with prefix and with netmask', () => {
  const r = rows(calculate('192.168.1.10/24'));
  assert.equal(r.Network, '192.168.1.0/24');
  assert.equal(r.Netmask, '255.255.255.0');
  assert.equal(r.Wildcard, '0.0.0.255');
  assert.equal(r.Broadcast, '192.168.1.255');
  assert.equal(r['First host'], '192.168.1.1');
  assert.equal(r['Last host'], '192.168.1.254');
  assert.equal(r['Usable hosts'], '254');
  assert.equal(r.Type, 'Private (RFC 1918)');
  assert.equal(rows(calculate('10.1.2.3 255.255.0.0')).Network, '10.1.0.0/16');
  assert.equal(rows(calculate('8.8.8.8')).Network, '8.8.8.8/32');
  assert.equal(rows(calculate('10.0.0.0/31'))['Usable hosts'], '2');
  assert.equal(rows(calculate('0.0.0.0/0')).Addresses, '4,294,967,296');
});

test('subnet: IPv4 split', () => {
  const split = calculate('192.168.1.0/24').split(26);
  assert.deepEqual(split.list, ['192.168.1.0/26', '192.168.1.64/26', '192.168.1.128/26', '192.168.1.192/26']);
  const big = calculate('10.0.0.0/8').split(24);
  assert.equal(big.total, 65536);
  assert.equal(big.list.length, 256);
});

test('subnet: IPv6', () => {
  const r = rows(calculate('2001:DB8:0:0:8:800:200C:417A/64'));
  assert.equal(r.Address, '2001:db8::8:800:200c:417a');
  assert.equal(r.Network, '2001:db8::/64');
  assert.equal(r['Last address'], '2001:db8::ffff:ffff:ffff:ffff');
  assert.equal(r.Addresses, '2^64');
  assert.equal(r.Type, 'Documentation');
  assert.deepEqual(calculate('2001:db8::/48').split(50).list, ['2001:db8::/50', '2001:db8:0:4000::/50', '2001:db8:0:8000::/50', '2001:db8:0:c000::/50']);
  assert.deepEqual(parseV6('::ffff:192.168.1.1'), [0, 0, 0, 0, 0, 0xffff, 0xc0a8, 0x0101]);
  assert.equal(v6(parseV6('fe80::1')), 'fe80::1');
  assert.equal(v6(parseV6('1:0:0:2:0:0:0:3')), '1:0:0:2::3');
  assert.equal(parseV6('1::2::3'), null);
  assert.equal(parseV6('1:2:3'), null);
});

test('subnet: bad input', () => {
  assert.throws(() => calculate('300.1.1.1/24'), /not a valid IPv4/);
  assert.throws(() => calculate('10.0.0.1/33'), /0 to 32/);
  assert.throws(() => calculate('10.0.0.1 255.0.255.0'), /not a valid netmask/);
  assert.throws(() => calculate('zz::1/64'), /not a valid IPv6/);
  assert.equal(calculate('  '), null);
});

test('subnet: IPv4 bits split into network and host', () => {
  const { calculate } = require('./load').Toolbox.get('subnet').logic;
  const bits = calculate('192.168.1.10/26').bits;
  assert.deepEqual(bits.map((o) => o.value), [192, 168, 1, 10]);
  assert.equal(bits[0].bits.map((b) => b.bit).join(''), '11000000');
  assert.equal(bits.flatMap((o) => o.bits).filter((b) => b.net).length, 26);
  assert.equal(calculate('2001:db8::/48').bits, undefined);
});
