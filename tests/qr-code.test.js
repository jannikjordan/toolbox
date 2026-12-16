'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Toolbox, root } = require('./load');

globalThis.qrcode = require(path.join(root, 'src/vendor/qrcode-generator/qrcode.js'));
globalThis.jsQR = require(path.join(root, 'src/vendor/jsqr/jsQR.js'));
const qr = Toolbox.get('qr-code').logic;

test('qr: created codes read back to the same text', () => {
  for (const text of ['https://toolbox.jannikjordan.de', 'Grüße aus Kiel 🚀', 'WIFI:T:WPA;S:Office;P:secret;;']) {
    for (const level of ['L', 'H']) {
      assert.equal(qr.decode(qr.toPixels(qr.matrix(text, level), 4)), text, text + ' at ' + level);
    }
  }
});

test('qr: version grows with text and level', () => {
  assert.equal(qr.version(qr.matrix('hi', 'L')), 1);
  assert.ok(qr.version(qr.matrix('x'.repeat(200), 'H')) > qr.version(qr.matrix('x'.repeat(200), 'L')));
});

test('qr: too much text gives a clear error', () => {
  assert.throws(() => qr.matrix('x'.repeat(4000), 'H'), /too long/);
});

test('qr: svg has a quiet zone and one path', () => {
  const svg = qr.toSvg(qr.matrix('hi', 'M'));
  assert.match(svg, /viewBox="0 0 29 29"/);
  assert.equal((svg.match(/<path /g) || []).length, 1);
});

test('qr: an image without a code decodes to null', () => {
  const blank = { data: new Uint8ClampedArray(100 * 100 * 4).fill(255), width: 100, height: 100 };
  assert.equal(qr.decode(blank), null);
});

test('qr: links and decode sizes', () => {
  assert.ok(qr.isLink('https://example.com/a?b=1'));
  assert.ok(!qr.isLink('javascript:alert(1)'));
  assert.ok(!qr.isLink('see https://example.com'));
  assert.deepEqual(qr.decodeSize(100, 50), { width: 400, height: 200, smooth: false });
  assert.deepEqual(qr.decodeSize(4000, 2000), { width: 1600, height: 800, smooth: true });
  assert.deepEqual(qr.decodeSize(800, 600), { width: 800, height: 600, smooth: false });
});

test('qr types: build payloads phones understand', () => {
  const b = qr.buildPayload;
  assert.equal(b('url', { url: 'example.com/a' }), 'https://example.com/a');
  assert.equal(b('email', { to: 'a@b.de', subject: 'Hi there', body: 'Line 1\nÄ&' }), 'mailto:a@b.de?subject=Hi%20there&body=Line%201%0A%C3%84%26');
  assert.equal(b('tel', { number: '+49 (431) 123-45' }), 'tel:+4943112345');
  assert.equal(b('sms', { number: '0151 123', message: 'On my way' }), 'SMSTO:0151123:On my way');
  assert.equal(b('whatsapp', { number: '+49 151 123', message: 'Hallo du' }), 'https://wa.me/49151123?text=Hallo%20du');
  assert.equal(b('wifi', { ssid: 'Office;5G', password: 'p@ss:"x"\\', security: 'WPA', hidden: true }),
    'WIFI:T:WPA;S:Office\\;5G;P:p@ss\\:\\"x\\"\\\\;H:true;;');
  assert.equal(b('wifi', { ssid: 'Guest', password: 'ignored', security: 'nopass' }), 'WIFI:T:nopass;S:Guest;;');
  assert.equal(b('geo', { lat: '54,3233', lon: '10.1228' }), 'geo:54.3233,10.1228');
  assert.throws(() => b('geo', { lat: '95', lon: '1' }), /Latitude/);
  assert.equal(b('wifi', {}), '');
  const card = b('vcard', { first: 'Jan', last: 'Muster', org: 'A, B; C', phone: '+49 1', email: 'j@x.de', city: 'Kiel' });
  assert.match(card, /^BEGIN:VCARD\nVERSION:3\.0\nN:Muster;Jan;;;\nFN:Jan Muster\nORG:A\\, B\\; C\n/);
  assert.match(card, /ADR;TYPE=WORK:;;;Kiel;;;\nEND:VCARD$/);
  const ev = b('event', { title: 'Standup', start: '2026-12-17T09:00:00Z', end: '2026-12-17T09:15:00Z', location: 'Room 1' });
  assert.equal(ev, 'BEGIN:VEVENT\nSUMMARY:Standup\nDTSTART:20261217T090000Z\nDTEND:20261217T091500Z\nLOCATION:Room 1\nEND:VEVENT');
  assert.throws(() => b('event', { title: 'x', start: '2026-12-17T10:00:00Z', end: '2026-12-17T09:00:00Z' }), /before the start/);
});

test('qr types: every built payload is detected again', () => {
  const cases = [
    ['url', { url: 'https://toolbox.jannikjordan.de' }], ['email', { to: 'a@b.de', subject: 'S' }], ['tel', { number: '+491' }],
    ['sms', { number: '+491', message: 'hi' }], ['whatsapp', { number: '491', message: 'hi' }], ['wifi', { ssid: 'Net', password: 'pw' }],
    ['vcard', { first: 'Jan' }], ['event', { title: 'T', start: '2026-12-17T09:00:00Z' }], ['geo', { lat: '1', lon: '2' }]
  ];
  for (const [type, fields] of cases) assert.equal(qr.describePayload(qr.buildPayload(type, fields)).type, type, type);
});

test('qr types: reader fields and safe actions', () => {
  const d = qr.describePayload;
  const wifi = d('WIFI:S:Office\\;5G;T:WPA;P:se\\:cret;;');
  assert.deepEqual(wifi.fields, [{ label: 'Network (SSID)', value: 'Office;5G' }, { label: 'Password', value: 'se:cret' }, { label: 'Security', value: 'WPA' }]);
  assert.equal(wifi.href, undefined);
  const mail = d('mailto:a@b.de?subject=Hi%20you&body=x+y');
  assert.deepEqual(mail.fields.map((f) => f.value), ['a@b.de', 'Hi you', 'x y']);
  assert.equal(d('MATMSG:TO:a@b.de;SUB:Hi;BODY:Text;;').href, 'mailto:a@b.de?subject=Hi&body=Text');
  assert.equal(d('smsto:+491:Hello').href, 'sms:+491?body=Hello');
  assert.equal(d('sms:+491?body=Hi').fields[1].value, 'Hi');
  assert.match(d('geo:54.32,10.12').href, /^https:\/\/www\.openstreetmap\.org\/\?mlat=54\.32&mlon=10\.12/);
  assert.equal(d('MECARD:N:Muster,Jan;TEL:123;;').fields[0].value, 'Jan Muster');
  assert.equal(d('BEGIN:VCARD\nVERSION:3.0\nFN:Jan\nEND:VCARD').file.name, 'Jan.vcf');
  assert.match(d('BEGIN:VEVENT\nSUMMARY:X\nDTSTART:20261217\nEND:VEVENT').file.text, /^BEGIN:VCALENDAR\r\n/);
  assert.equal(d('otpauth://totp/Acme:jan?secret=ABC&issuer=Acme').type, 'otp');
  assert.equal(d('javascript:alert(1)').type, 'text');
  assert.equal(d('javascript:alert(1)').href, undefined);
});
