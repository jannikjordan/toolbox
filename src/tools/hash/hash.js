/*
 * Hash generator: MD5, SHA-1, SHA-256, SHA-384, SHA-512 and CRC32 of text or a file,
 * with a check against an expected value (for download checksums). SHA uses Web Crypto,
 * MD5 the vendored js-md5, CRC32 is computed here.
 */
(function (global) {
  'use strict';

  var ALGORITHMS = [
    { id: 'md5', label: 'MD5' }, { id: 'sha1', label: 'SHA-1', subtle: 'SHA-1' }, { id: 'sha256', label: 'SHA-256', subtle: 'SHA-256' },
    { id: 'sha384', label: 'SHA-384', subtle: 'SHA-384' }, { id: 'sha512', label: 'SHA-512', subtle: 'SHA-512' }, { id: 'crc32', label: 'CRC32' }
  ];

  var crcTable = null;
  function crc32(bytes) {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        crcTable[n] = c >>> 0;
      }
    }
    var crc = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
  }

  function toHex(buffer) {
    var bytes = new Uint8Array(buffer);
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
    return out;
  }

  function hexToBase64(hex) {
    var bin = '';
    for (var i = 0; i < hex.length; i += 2) bin += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
    return global.btoa(bin);
  }

  function utf8(text) {
    return new TextEncoder().encode(text);
  }

  /* All hashes of bytes (Uint8Array) as lowercase hex: Promise of { md5, sha1, ..., crc32 }. */
  function hashAll(bytes) {
    var subtle = global.crypto && global.crypto.subtle;
    var out = {};
    if (global.md5) out.md5 = global.md5(bytes);
    out.crc32 = crc32(bytes);
    var jobs = ALGORITHMS.filter(function (a) { return a.subtle; }).map(function (a) {
      if (!subtle) {
        out[a.id] = null;
        return Promise.resolve();
      }
      return subtle.digest(a.subtle, bytes).then(function (buf) { out[a.id] = toHex(buf); });
    });
    return Promise.all(jobs).then(function () { return out; });
  }

  /*
   * Which algorithm produced expected, ignoring case, spaces and a "sha256:" style prefix.
   * Also takes a sha256sum line ("<hash>  file.iso"): the first word is tried on its own.
   */
  function findMatch(hashes, expected) {
    var text = String(expected).trim().toLowerCase().replace(/^[a-z0-9-]+:/, '');
    var wants = [text.replace(/\s+/g, ''), text.split(/\s+/)[0].replace(/^\\/, '')].filter(Boolean);
    if (!wants.length) return null;
    for (var i = 0; i < ALGORITHMS.length; i++) {
      var hex = hashes[ALGORITHMS[i].id];
      if (!hex) continue;
      var b64 = hexToBase64(hex).toLowerCase();
      if (wants.some(function (w) { return w === hex || w === b64; })) return ALGORITHMS[i].label;
    }
    return false;
  }

  function readBytes(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(new Uint8Array(reader.result)); };
      reader.onerror = function () { reject(new Error('The file could not be read.')); };
      reader.readAsArrayBuffer(file);
    });
  }

  function formatBytes(n) {
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }

  global.Toolbox.register({
    id: 'hash',
    name: 'Hash generator',
    title: 'Hash generator and checksum check',
    category: 'it',
    icon: 'hash',
    description: 'Get the checksum of a file or text, or check one.',
    keywords: ['hash', 'checksum', 'md5', 'sha1', 'sha256', 'sha512', 'crc32', 'digest', 'verify', 'file', 'integrity', 'prüfsumme'],
    logic: { hashAll: hashAll, crc32: crc32, findMatch: findMatch, hexToBase64: hexToBase64, utf8: utf8 },
    render: function (container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var opts = store.read('hash.options', { upper: false, base64: false });
      var hashes = null;
      var source = null; // { name, size } when hashing a file
      var runId = 0;
      var timer = null;

      var text = ui.textarea({ small: true, dropFiles: false, ariaLabel: 'Text to hash', placeholder: 'Type or paste text, or drop a file below', onInput: function () {
        source = null;
        clearTimeout(timer);
        timer = setTimeout(function () { run(utf8(text.value)); }, 150);
      } });
      var resultSlot = h('div', {});
      var status = h('p', { class: 'muted' });
      var expected = ui.textField({ label: 'Check against (optional)', placeholder: 'Paste the checksum from the download page', onInput: draw });
      var verdict = h('div', { class: 'toolbar' });

      function show(textValue, isError) {
        status.textContent = textValue;
        status.className = 'muted' + (isError ? ' is-error' : '');
      }

      function styled(hex) {
        var v = opts.base64 ? hexToBase64(hex) : hex;
        return opts.upper && !opts.base64 ? v.toUpperCase() : v;
      }

      /* The matching algorithm's row lights up, so a check is answered where the hash is. */
      function draw() {
        resultSlot.textContent = '';
        if (!hashes) return;
        var match = expected.value().trim() ? findMatch(hashes, expected.value()) : null;
        resultSlot.appendChild(ui.keyValue(ALGORITHMS.filter(function (a) { return hashes[a.id]; }).map(function (a) {
          return { label: a.label, value: styled(hashes[a.id]), match: match === a.label };
        })));
        if (ALGORITHMS.some(function (a) { return hashes[a.id] === null; })) {
          resultSlot.appendChild(h('p', { class: 'muted is-error' }, 'SHA hashes need a secure page (https or a local file). This browser blocked Web Crypto here.'));
        }
        compare();
      }

      function compare() {
        verdict.textContent = '';
        if (!hashes || !expected.value().trim()) return;
        var match = findMatch(hashes, expected.value());
        verdict.appendChild(match ? ui.badge('Match: ' + match + (source ? ', ' + source.name + ' is intact' : ''), 'success')
          : ui.badge('No match with any algorithm. The file or text differs, or the checksum is for another file.', 'danger'));
      }

      function run(bytes) {
        var id = ++runId;
        hashAll(bytes).then(function (result) {
          if (id !== runId) return; // a newer input won
          hashes = result;
          show(source ? source.name + ', ' + formatBytes(source.size) : bytes.length + ' bytes (UTF-8)');
          draw();
        }).catch(function (err) { show('Could not hash: ' + err.message, true); });
      }

      function openFile(file) {
        source = { name: file.name || 'pasted file', size: file.size };
        show('Reading ' + source.name + ' ...');
        readBytes(file).then(run).catch(function (err) { show(err.message, true); });
      }

      var zone = ui.dropZone({
        label: 'Drop a file to hash it',
        hint: 'or click to pick one. The file stays on this computer.',
        onFile: openFile,
        onError: function (m) { show(m, true); }
      });

      function setOpt(key) {
        return function (v) { opts[key] = v; store.write('hash.options', opts); draw(); };
      }

      container.appendChild(h('div', { class: 'grid-2 grid-2--wide-right' }, [
        ui.panel({ title: 'Input', padded: true, body: [text, zone.el, status] }).el,
        ui.panel({
          title: 'Hashes', padded: true,
          body: [
            ui.toolbar([
              ui.checkbox({ label: 'Uppercase', checked: opts.upper, onChange: setOpt('upper') }).el,
              ui.checkbox({ label: 'Base64 instead of hex', checked: opts.base64, onChange: setOpt('base64') }).el
            ]),
            expected.el, verdict, resultSlot
          ]
        }).el
      ]));
      run(utf8(''));
      return function () { zone.destroy(); clearTimeout(timer); };
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
