'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Toolbox } = require('./load');

const ts = Toolbox.get('timestamp').logic;
const ISO = '2026-12-16T20:00:00.000Z';

test('timestamp: auto detects seconds, milliseconds, microseconds', () => {
  assert.equal(ts.parse('1797451200').date.toISOString(), ISO);
  assert.equal(ts.parse('1797451200').kind, 's');
  assert.equal(ts.parse('1797451200000').kind, 'ms');
  assert.equal(ts.parse('1797451200000').date.toISOString(), ISO);
  assert.equal(ts.parse('1797451200000000').kind, 'us');
  assert.equal(ts.parse('1797451200000000').date.toISOString(), ISO);
  assert.equal(ts.parse('1797451200000', 's').date.getUTCFullYear(), 58928);
});

test('timestamp: dates as text and Excel serials', () => {
  assert.equal(ts.parse('2026-12-16T20:00:00Z').date.toISOString(), ISO);
  assert.equal(ts.parse('Wed, 16 Dec 2026 20:00:00 GMT').date.toISOString(), ISO);
  const local = ts.parse('16.12.2026 21:30').date;
  assert.deepEqual([local.getFullYear(), local.getMonth(), local.getDate(), local.getHours(), local.getMinutes()], [2026, 11, 16, 21, 30]);
  const sql = ts.parse('2026-12-16 08:05:09').date;
  assert.deepEqual([sql.getHours(), sql.getMinutes(), sql.getSeconds()], [8, 5, 9]);
  assert.equal(ts.parse('46372.5').kind, 'excel');
  const excel = ts.parse('46372.75', 'excel').date;
  assert.deepEqual([excel.getFullYear(), excel.getMonth(), excel.getDate(), excel.getHours()], [2026, 11, 16, 18]);
  const back = Object.fromEntries(ts.formats(excel).map((r) => [r.label, r.value]));
  assert.equal(back['Excel serial (local)'], '46372.75');
});

test('timestamp: clear errors', () => {
  assert.throws(() => ts.parse(''), /Enter a timestamp/);
  assert.throws(() => ts.parse('next tuesday'), /does not look like a date/);
  assert.throws(() => ts.parse('2026-12-16', 's'), /not a number/);
});

test('timestamp: formats, week and relative time', () => {
  const date = new Date(ISO);
  const rows = Object.fromEntries(ts.formats(date, { zone: 'Asia/Tokyo', now: new Date('2026-12-14T20:00:00Z') }).map((r) => [r.label, r.value]));
  assert.equal(rows['ISO 8601 UTC'], ISO);
  assert.equal(rows['Unix seconds'], '1797451200');
  assert.equal(rows['Unix milliseconds'], '1797451200000');
  assert.equal(rows['RFC 2822 / HTTP'], 'Wed, 16 Dec 2026 20:00:00 GMT');
  assert.match(rows['Asia/Tokyo'], /Thu, 17\/12\/2026, 05:00:00 GMT\+9/);
  assert.equal(rows.Relative, 'in 2 days');
  assert.deepEqual(ts.isoWeek(new Date(2026, 11, 16)), { year: 2026, week: 51 });
  assert.deepEqual(ts.isoWeek(new Date(2027, 0, 1)), { year: 2026, week: 53 });
  assert.equal(ts.relative(new Date(0), new Date(30000)), '30 seconds ago');
});

test('timestamp: month weeks start on Monday and are padded', () => {
  const dec = ts.monthWeeks(2026, 11); // 1 Dec 2026 is a Tuesday
  assert.deepEqual(dec[0], [null, 1, 2, 3, 4, 5, 6]);
  assert.equal(dec[dec.length - 1].filter(Boolean).pop(), 31);
  assert.ok(dec.every((w) => w.length === 7));
  const feb = ts.monthWeeks(2027, 1); // 1 Feb 2027 is a Monday, 28 days
  assert.equal(feb.length, 4);
  assert.equal(feb[0][0], 1);
});
