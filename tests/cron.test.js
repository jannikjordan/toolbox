'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Toolbox, root } = require('./load');

globalThis.cronstrue = require(path.join(root, 'src/vendor/cronstrue/cronstrue.min.js'));
const cron = Toolbox.get('cron').logic;
const from = new Date(2026, 11, 16, 20, 7, 30); // Wed 2026-12-16 20:07:30 local

function runs(expr, n) {
  return cron.nextRuns(expr, from, n || 3).map(cron.formatRun);
}

test('cron: next runs for common schedules', () => {
  assert.deepEqual(runs('*/5 * * * *'), ['Wed 2026-12-16 20:10', 'Wed 2026-12-16 20:15', 'Wed 2026-12-16 20:20']);
  assert.deepEqual(runs('0 8 * * 1-5'), ['Thu 2026-12-17 08:00', 'Fri 2026-12-18 08:00', 'Mon 2026-12-21 08:00']);
  assert.deepEqual(runs('@monthly', 2), ['Fri 2027-01-01 00:00', 'Mon 2027-02-01 00:00']);
  assert.deepEqual(runs('30 3 * * SUN', 1), ['Sun 2026-12-20 03:30']);
  assert.deepEqual(runs('0 0 * * 7', 1), ['Sun 2026-12-20 00:00']);
  assert.deepEqual(runs('0 12 29 2 *', 1), ['Tue 2028-02-29 12:00']);
});

test('cron: day of month OR weekday when both are set', () => {
  assert.deepEqual(runs('0 0 1 * MON', 3), ['Mon 2026-12-21 00:00', 'Mon 2026-12-28 00:00', 'Fri 2027-01-01 00:00']);
});

test('cron: lists, ranges with steps, names', () => {
  assert.deepEqual(runs('0,30 9-17/4 * JAN-MAR *', 3), ['Fri 2027-01-01 09:00', 'Fri 2027-01-01 09:30', 'Fri 2027-01-01 13:00']);
});

test('cron: impossible dates give no runs, bad input gives clear errors', () => {
  assert.deepEqual(runs('0 0 31 2 *'), []);
  assert.throws(() => cron.parse('61 * * * *'), /Minute must be 0 to 59/);
  assert.throws(() => cron.parse('* * *'), /5 fields/);
  assert.throws(() => cron.parse('* * * * FOO'), /Weekday/);
  assert.throws(() => cron.parse('5-1 * * * *'), /backwards/);
  assert.throws(() => cron.parse('*/0 * * * *'), /bad step/);
});

test('cron: plain English description', () => {
  assert.equal(cron.describe('0 8 * * 1-5'), 'At 08:00, Monday through Friday');
  assert.equal(cron.describe('*/5 * * * *'), 'Every 5 minutes');
  assert.throws(() => cron.describe('99 * * * *'), /minutes/);
});

test('cron: week grid counts runs per hour', () => {
  const { weekGrid, heatLevel } = require('./load').Toolbox.get('cron').logic;
  const monday = new Date(2026, 11, 14, 10, 0); // a Monday
  const days = weekGrid('0 8 * * 1-5', monday);
  assert.equal(days.length, 7);
  assert.equal(days[0].hours[8], 1);
  assert.equal(days[0].hours[9], 0);
  assert.equal(days[5].hours[8], 0); // Saturday
  assert.equal(weekGrid('*/15 * * * *', monday)[0].hours[3], 4);
  assert.equal(weekGrid('* * * * *', monday)[6].hours[23], 60);
  assert.deepEqual([0, 1, 4, 20, 60].map(heatLevel), [0, 1, 2, 3, 4]);
});
