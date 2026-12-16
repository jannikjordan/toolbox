#!/usr/bin/env node
/*
 * Release helpers, used by .github/workflows/release.yml. No dependencies.
 *
 *   node scripts/release.js next-version          prints e.g. v2026.12.3 (from git tags, UTC date)
 *   node scripts/release.js last-tag              prints the newest vYYYY.MM.V tag, or nothing
 *   node scripts/release.js notes <from> <to>     prints Markdown release notes from commit subjects
 *
 * Tag format: vYYYY.MM.V. V starts at 1 and counts up within the month.
 * Old tags without the v (2026.12.1) still count, so numbering continues.
 */
'use strict';
const { execFileSync } = require('node:child_process');

const TAG = /^v?(\d{4})\.(\d{2})\.(\d+)$/;

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function parse(tag) {
  const m = TAG.exec(tag);
  return m ? { year: +m[1], month: +m[2], n: +m[3] } : null;
}

function compare(a, b) {
  const x = parse(a);
  const y = parse(b);
  return x.year - y.year || x.month - y.month || x.n - y.n;
}

function sortTags(tags) {
  return tags.filter((t) => parse(t)).sort(compare);
}

function nextVersion(tags, date) {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const n = sortTags(tags).map(parse).filter((t) => t.year === year && t.month === month).map((t) => t.n);
  return 'v' + year + '.' + String(month).padStart(2, '0') + '.' + (n.length ? Math.max(...n) + 1 : 1);
}

const SECTIONS = [
  ['Features', /^feat(\(.+\))?!?:/],
  ['Fixes', /^fix(\(.+\))?!?:/],
  ['Dependencies', /^(deps|build\(deps\)|chore\(deps\)|ci\(deps\))(\(.+\))?!?:|^bump /i],
  ['Other changes', /./]
];

// Merge commits ("Merge pull request ...") are noise; the commits inside them are listed instead.
function releaseNotes(subjects, meta) {
  const groups = SECTIONS.map(([title]) => ({ title, items: [] }));
  for (const raw of subjects) {
    const subject = raw.trim();
    if (!subject || /^Merge (pull request|branch|remote-tracking)/.test(subject)) continue;
    const index = SECTIONS.findIndex(([, re]) => re.test(subject));
    groups[index].items.push(subject);
  }
  const lines = [];
  for (const group of groups) {
    if (!group.items.length) continue;
    lines.push('## ' + group.title, '');
    for (const item of group.items) lines.push('- ' + item);
    lines.push('');
  }
  if (!lines.length) lines.push('No changes since the last release.', '');
  if (meta && meta.compareUrl) lines.push('**Full diff:** ' + meta.compareUrl, '');
  lines.push('**Offline use:** download the zip below, unzip it, open `index.html` in a browser.');
  return lines.join('\n') + '\n';
}

function commitSubjects(from, to) {
  const range = from ? from + '..' + to : to;
  const out = git(['log', '--no-merges', '--reverse', '--format=%s', range]);
  return out ? out.split('\n') : [];
}

function tags() {
  const out = git(['tag', '--list']);
  return out ? out.split('\n') : [];
}

if (require.main === module) {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === 'next-version') {
    process.stdout.write(nextVersion(tags(), new Date()) + '\n');
  } else if (cmd === 'last-tag') {
    const sorted = sortTags(tags());
    process.stdout.write((sorted[sorted.length - 1] || '') + '\n');
  } else if (cmd === 'notes') {
    const [from, to = 'HEAD'] = args;
    const repo = process.env.GITHUB_REPOSITORY;
    const compareUrl = from && repo && process.env.NEW_TAG
      ? 'https://github.com/' + repo + '/compare/' + from + '...' + process.env.NEW_TAG
      : null;
    process.stdout.write(releaseNotes(commitSubjects(from, to), { compareUrl }));
  } else {
    process.stderr.write('usage: release.js next-version | last-tag | notes <from> [to]\n');
    process.exit(2);
  }
}

module.exports = { nextVersion, sortTags, releaseNotes };
