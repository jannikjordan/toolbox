'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Toolbox, root } = require('./load');

globalThis.md5 = require(path.join(root, 'src/vendor/js-md5/md5.min.js'));
const hash = Toolbox.get('hash').logic;

test('hash: known values for "abc"', async () => {
  const out = await hash.hashAll(hash.utf8('abc'));
  assert.equal(out.md5, '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(out.sha1, 'a9993e364706816aba3e25717850c26c9cd0d89d');
  assert.equal(out.sha256, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(out.sha512.slice(0, 16), 'ddaf35a193617aba');
  assert.equal(out.sha384.slice(0, 16), 'cb00753f45a35e8b');
  assert.equal(out.crc32, '352441c2');
});

test('hash: empty input, UTF-8 and CRC32', async () => {
  const empty = await hash.hashAll(hash.utf8(''));
  assert.equal(empty.md5, 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(empty.crc32, '00000000');
  assert.equal((await hash.hashAll(hash.utf8('Grüße'))).md5, require('node:crypto').createHash('md5').update('Grüße').digest('hex'));
  assert.equal(hash.crc32(hash.utf8('The quick brown fox jumps over the lazy dog')), '414fa339');
});

test('hash: checksum check finds the algorithm', async () => {
  const out = await hash.hashAll(hash.utf8('abc'));
  assert.equal(hash.findMatch(out, 'BA7816BF 8F01CFEA 414140DE 5DAE2223 B00361A3 96177A9C B410FF61 F20015AD'), 'SHA-256');
  assert.equal(hash.findMatch(out, 'sha1:a9993e364706816aba3e25717850c26c9cd0d89d'), 'SHA-1');
  assert.equal(hash.findMatch(out, hash.hexToBase64(out.md5)), 'MD5');
  assert.equal(hash.findMatch(out, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  ubuntu.iso'), 'SHA-256');
  assert.equal(hash.findMatch(out, '0000  ubuntu.iso'), false);
  assert.equal(hash.findMatch(out, 'deadbeef'), false);
  assert.equal(hash.findMatch(out, ''), null);
});
