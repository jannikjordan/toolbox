'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Toolbox } = require('./load');
const mail = Toolbox.get('mail-headers').logic;

const RAW = [
  'Received: from relay.example.net (relay.example.net [198.51.100.7])',
  '\tby mx.example.org with ESMTPS; Mon, 14 Dec 2026 09:15:40 -0800',
  'Received: from app01 (unknown [10.0.4.17]) by relay.example.net with ESMTP;',
  ' Mon, 14 Dec 2026 18:14:58 +0100',
  'Authentication-Results: mx.example.org; spf=pass smtp.mailfrom=shop.example; dkim=fail header.d=other.example; dmarc=pass header.from=shop.example',
  'From: =?UTF-8?Q?Shop_M=C3=BCller?= <orders@shop.example>',
  'Reply-To: help@elsewhere.example',
  'Subject: =?UTF-8?B?SGFsbG8=?= =?UTF-8?B?IFdlbHQ=?=',
  'Date: Mon, 14 Dec 2026 18:14:57 +0100',
  '',
  'Body: not a header'
].join('\r\n');

test('mail: folded headers are joined and the body is ignored', () => {
  const headers = mail.parseHeaders(RAW);
  assert.equal(headers.length, 7);
  assert.match(headers[0].value, /^from relay\.example\.net .* by mx\.example\.org with ESMTPS; Mon/);
  assert.ok(!headers.some((h) => h.name === 'Body'));
});

test('mail: encoded words are decoded', () => {
  assert.equal(mail.decodeWords('=?UTF-8?Q?Shop_M=C3=BCller?='), 'Shop Müller');
  assert.equal(mail.decodeWords('=?UTF-8?B?SGFsbG8=?= =?UTF-8?B?IFdlbHQ=?='), 'Hallo Welt');
  assert.equal(mail.decodeWords('=?ISO-8859-1?Q?Gr=FC=DFe?= aus Kiel'), 'Grüße aus Kiel');
  assert.equal(mail.decodeWords('plain'), 'plain');
});

test('mail: route reads from sender to recipient with delays', () => {
  const a = mail.analyze(RAW);
  assert.equal(a.hops.length, 2);
  assert.equal(a.hops[0].from, 'app01');
  assert.equal(a.hops[0].ip, '10.0.4.17');
  assert.equal(mail.ipKind(a.hops[0].ip), 'private');
  assert.equal(a.hops[1].by, 'mx.example.org');
  assert.equal(a.hops[1].delay, 42);
  assert.equal(a.totalDelay, 43);
});

test('mail: authentication results and warnings', () => {
  const a = mail.analyze(RAW);
  assert.deepEqual(a.auth, { spf: 'pass', dkim: 'fail', dmarc: 'pass' });
  assert.equal(a.from.name, 'Shop Müller');
  assert.equal(a.from.domain, 'shop.example');
  assert.ok(a.warnings.some((w) => /Replies go to elsewhere\.example/.test(w)));
  assert.ok(a.warnings.some((w) => /DKIM result is fail/.test(w)));
});

test('mail: empty or headerless input', () => {
  assert.ok(mail.analyze('').empty);
  assert.ok(mail.analyze('just some text').empty);
  assert.equal(mail.duration(42), '42 s');
  assert.equal(mail.duration(5400), '1.5 h');
});

test('mail headers: share of delivery time per hop', () => {
  const { delayShare } = require('./load').Toolbox.get('mail-headers').logic;
  assert.equal(delayShare(30, 60), 0.5);
  assert.equal(delayShare(-5, 60), 0);
  assert.equal(delayShare(null, 60), 0);
  assert.equal(delayShare(10, 0), 0);
  assert.equal(delayShare(90, 60), 1);
});
