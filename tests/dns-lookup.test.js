'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Toolbox, toolFiles, root } = require('./load');
const dns = Toolbox.get('dns-lookup').logic;

test('dns: input is reduced to a host name', () => {
  assert.equal(dns.cleanName(' https://Www.Example.com/path?q=1 '), 'www.example.com');
  assert.equal(dns.cleanName('anna@shop.example'), 'shop.example');
  assert.equal(dns.cleanName('example.com.'), 'example.com');
  assert.equal(dns.cleanName('example.com:8443'), 'example.com');
  assert.ok(dns.validName('_dmarc.example.com'));
  assert.ok(!dns.validName('exa mple.com'));
  assert.ok(!dns.validName('-bad.example'));
});

test('dns: IPs and reverse names', () => {
  assert.ok(dns.isIP('1.1.1.1'));
  assert.ok(dns.isIP('2606:4700:4700::1111'));
  assert.ok(!dns.isIP('300.1.1.1'));
  assert.ok(!dns.isIP('example.com'));
  assert.equal(dns.reverseName('192.0.2.10'), '10.2.0.192.in-addr.arpa');
  assert.equal(dns.reverseName('2001:db8::1'), '1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2.ip6.arpa');
});

test('dns: records become text and drill-down links', () => {
  assert.deepEqual(dns.parseRecord('MX', '10 mx1.example.com.'), [{ text: 'priority 10 ' }, { text: 'mx1.example.com', link: 'name' }]);
  assert.deepEqual(dns.parseRecord('A', '93.184.215.14'), [{ text: '93.184.215.14', link: 'ip' }]);
  assert.equal(dns.parseRecord('TXT', '"v=spf1 include:_spf.example.com " "-all"')[0].text, 'v=spf1 include:_spf.example.com -all');
  assert.equal(dns.parseRecord('SOA', 'ns1.example.com. hostmaster.example.com. 2026121601 7200 3600 1209600 3600')[2].text, ', contact hostmaster@example.com, serial 2026121601');
  assert.equal(dns.txtKind('v=spf1 -all'), 'SPF');
  assert.equal(dns.txtKind('v=DMARC1; p=reject'), 'DMARC');
  assert.equal(dns.txtKind('hello'), '');
});

/* The offline promise: only tools that declare online hosts may call the network, and only those hosts. */
test('only tools registered as online use the network, and the CSP allows exactly their hosts', () => {
  const declared = new Set();
  for (const tool of Toolbox.list()) {
    const file = toolFiles().find((f) => path.basename(f) === tool.id + '.js');
    const source = fs.readFileSync(file, 'utf8');
    const usesNetwork = /\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/.test(source);
    if (usesNetwork) assert.ok(Array.isArray(tool.online) && tool.online.length, tool.id + ' uses the network but does not declare online hosts');
    for (const host of tool.online || []) {
      assert.match(host, /^[a-z0-9.-]+$/, tool.id + ': online host "' + host + '" must be a bare host name');
      assert.ok(source.includes('https://' + host + '/'), tool.id + ' declares ' + host + ' but never calls it');
      declared.add(host);
    }
  }
  const csp = fs.readFileSync(path.join(root, '_headers'), 'utf8');
  const connect = (/connect-src ([^;]+)/.exec(csp) || [])[1].trim().split(/\s+/);
  const expected = declared.size ? [...declared].sort().map((h) => 'https://' + h) : ["'none'"];
  assert.deepEqual(connect.slice().sort(), expected);
});
