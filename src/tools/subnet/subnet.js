/*
 * Subnet calculator for IPv4 and IPv6: network, range, mask, host count, and a split into smaller subnets.
 * IPv6 math runs on eight 16-bit words, so no BigInt (ES2020) is needed.
 */
(function (global) {
  'use strict';

  var MAX_SPLIT = 256;

  /* ---------- IPv4 ---------- */

  function parseV4(text) {
    var parts = text.split('.');
    if (parts.length !== 4) return null;
    var n = 0;
    for (var i = 0; i < 4; i++) {
      if (!/^\d{1,3}$/.test(parts[i]) || Number(parts[i]) > 255) return null;
      n = n * 256 + Number(parts[i]);
    }
    return n;
  }

  function v4(n) {
    return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
  }

  function maskV4(prefix) {
    return prefix === 0 ? 0 : (0xFFFFFFFF << (32 - prefix)) >>> 0;
  }

  /* 255.255.255.0 to 24; null when the mask has holes. */
  function prefixFromMask(n) {
    for (var p = 0; p <= 32; p++) if (maskV4(p) === n) return p;
    return null;
  }

  function v4Kind(ip) {
    var a = ip >>> 24;
    var b = (ip >>> 16) & 255;
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'Private (RFC 1918)';
    if (a === 127) return 'Loopback';
    if (a === 169 && b === 254) return 'Link-local (APIPA)';
    if (a === 100 && b >= 64 && b <= 127) return 'Carrier-grade NAT (RFC 6598)';
    if (a >= 224 && a <= 239) return 'Multicast';
    if (a >= 240) return 'Reserved';
    return 'Public';
  }

  /* The 32 bits of an IPv4 address as 4 octets of { bit, net }: net is true inside the prefix. */
  function bitsV4(ip, prefix) {
    var octets = [];
    for (var o = 0; o < 4; o++) {
      var bits = [];
      for (var b = 0; b < 8; b++) {
        var pos = o * 8 + b;
        bits.push({ bit: (ip >>> (31 - pos)) & 1, net: pos < prefix });
      }
      octets.push({ value: (ip >>> (24 - o * 8)) & 255, bits: bits });
    }
    return octets;
  }

  function calcV4(ip, prefix) {
    var mask = maskV4(prefix);
    var network = (ip & mask) >>> 0;
    var broadcast = (network | (~mask >>> 0)) >>> 0;
    var size = Math.pow(2, 32 - prefix);
    var first = prefix >= 31 ? network : network + 1;
    var last = prefix >= 31 ? broadcast : broadcast - 1;
    var hosts = prefix === 32 ? 1 : prefix === 31 ? 2 : size - 2;
    return {
      version: 4,
      prefix: prefix,
      bits: bitsV4(ip, prefix),
      rows: [
        { label: 'Address', value: v4(ip) },
        { label: 'Network', value: v4(network) + '/' + prefix },
        { label: 'Netmask', value: v4(mask) },
        { label: 'Wildcard', value: v4(~mask >>> 0) },
        { label: 'Broadcast', value: v4(broadcast) },
        { label: 'First host', value: v4(first) },
        { label: 'Last host', value: v4(last) },
        { label: 'Usable hosts', value: hosts.toLocaleString('en-US') },
        { label: 'Addresses', value: size.toLocaleString('en-US') },
        { label: 'Type', value: v4Kind(ip) }
      ],
      split: function (newPrefix) {
        var out = [];
        var step = Math.pow(2, 32 - newPrefix);
        for (var n = network; n <= broadcast && out.length < MAX_SPLIT; n += step) out.push(v4(n) + '/' + newPrefix);
        return { list: out, total: Math.pow(2, newPrefix - prefix) };
      }
    };
  }

  /* ---------- IPv6 ---------- */

  function parseV6(text) {
    var t = text.toLowerCase();
    var tail = [];
    var v4Tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(t);
    if (v4Tail) {
      var n = parseV4(v4Tail[1]);
      if (n === null) return null;
      tail = [n >>> 16, n & 0xFFFF];
      t = t.slice(0, -v4Tail[1].length);
      if (/::$/.test(t)) { /* "::ffff:" style ending with "::" stays */ } else if (/:$/.test(t)) t = t.slice(0, -1);
      else return null;
    }
    var halves = t.split('::');
    if (halves.length > 2) return null;
    var head = halves[0] ? halves[0].split(':') : [];
    var rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
    var words = [];
    var all = head.concat(rest);
    for (var i = 0; i < all.length; i++) if (!/^[0-9a-f]{1,4}$/.test(all[i])) return null;
    var fill = 8 - all.length - tail.length;
    if (halves.length === 2 ? fill < 1 : fill !== 0) return null;
    head.forEach(function (w) { words.push(parseInt(w, 16)); });
    for (var f = 0; f < fill; f++) words.push(0);
    rest.forEach(function (w) { words.push(parseInt(w, 16)); });
    return words.concat(tail);
  }

  /* RFC 5952: lowercase, no leading zeros, longest run of two or more zero words becomes "::". */
  function v6(words) {
    var best = -1;
    var bestLen = 0;
    for (var i = 0; i < 8; i++) {
      var j = i;
      while (j < 8 && words[j] === 0) j++;
      if (j - i > bestLen && j - i >= 2) { best = i; bestLen = j - i; }
      if (j > i) i = j;
    }
    var hex = words.map(function (w) { return w.toString(16); });
    if (best === -1) return hex.join(':');
    return hex.slice(0, best).join(':') + '::' + hex.slice(best + bestLen).join(':');
  }

  function maskWords(prefix) {
    var out = [];
    for (var i = 0; i < 8; i++) {
      var bits = Math.max(0, Math.min(16, prefix - i * 16));
      out.push(bits === 0 ? 0 : (0xFFFF << (16 - bits)) & 0xFFFF);
    }
    return out;
  }

  function v6Kind(w) {
    if (w.every(function (x) { return x === 0; })) return 'Unspecified';
    if (w.slice(0, 7).every(function (x) { return x === 0; }) && w[7] === 1) return 'Loopback';
    if ((w[0] & 0xFFC0) === 0xFE80) return 'Link-local';
    if ((w[0] & 0xFE00) === 0xFC00) return 'Unique local (private)';
    if ((w[0] & 0xFF00) === 0xFF00) return 'Multicast';
    if (w[0] === 0x2001 && w[1] === 0x0db8) return 'Documentation';
    if ((w[0] & 0xE000) === 0x2000) return 'Global unicast';
    return 'Other';
  }

  function count(bits) {
    return bits <= 52 ? Math.pow(2, bits).toLocaleString('en-US') : '2^' + bits;
  }

  function calcV6(words, prefix) {
    var mask = maskWords(prefix);
    var network = words.map(function (w, i) { return w & mask[i]; });
    var last = network.map(function (w, i) { return (w | (~mask[i] & 0xFFFF)) & 0xFFFF; });
    return {
      version: 6,
      prefix: prefix,
      rows: [
        { label: 'Address', value: v6(words) },
        { label: 'Network', value: v6(network) + '/' + prefix },
        { label: 'First address', value: v6(network) },
        { label: 'Last address', value: v6(last) },
        { label: 'Addresses', value: count(128 - prefix) },
        { label: 'Full form', value: words.map(function (w) { return ('000' + w.toString(16)).slice(-4); }).join(':') },
        { label: 'Type', value: v6Kind(words) }
      ],
      split: function (newPrefix) {
        var out = [];
        var current = network.slice();
        var total = newPrefix - prefix;
        var n = total > 8 ? MAX_SPLIT : Math.min(MAX_SPLIT, Math.pow(2, total));
        for (var k = 0; k < n; k++) {
          out.push(v6(current) + '/' + newPrefix);
          addAtBit(current, newPrefix);
        }
        return { list: out, total: total > 52 ? '2^' + total : Math.pow(2, total) };
      }
    };
  }

  /* Add 1 at bit position `prefix` (counted from the left), carrying to the left. */
  function addAtBit(words, prefix) {
    var index = Math.floor((prefix - 1) / 16);
    var add = 1 << (15 - ((prefix - 1) % 16));
    for (var i = index; i >= 0 && add; i--) {
      var sum = words[i] + add;
      words[i] = sum & 0xFFFF;
      add = sum > 0xFFFF ? 1 : 0;
    }
  }

  /* Accepts "10.0.0.5/24", "10.0.0.5 255.255.255.0", "2001:db8::1/48" and a bare address (/32 or /128). */
  function calculate(input) {
    var text = input.trim();
    if (!text) return null;
    var m = /^(\S+?)(?:\s*\/\s*(\d{1,3})|\s+(\d+\.\d+\.\d+\.\d+))?$/.exec(text);
    if (!m) throw new Error('Use an address with a prefix, like 192.168.1.10/24 or 2001:db8::/48');
    if (m[1].indexOf(':') !== -1) {
      var words = parseV6(m[1]);
      if (!words) throw new Error('"' + m[1] + '" is not a valid IPv6 address');
      if (m[3]) throw new Error('IPv6 uses a prefix length, like /64');
      var p6 = m[2] === undefined ? 128 : Number(m[2]);
      if (p6 > 128) throw new Error('IPv6 prefix must be 0 to 128');
      return calcV6(words, p6);
    }
    var ip = parseV4(m[1]);
    if (ip === null) throw new Error('"' + m[1] + '" is not a valid IPv4 address');
    var p4 = 32;
    if (m[2] !== undefined) p4 = Number(m[2]);
    if (m[3]) {
      var mask = parseV4(m[3]);
      p4 = mask === null ? null : prefixFromMask(mask);
      if (p4 === null) throw new Error('"' + m[3] + '" is not a valid netmask');
    }
    if (p4 > 32) throw new Error('IPv4 prefix must be 0 to 32');
    return calcV4(ip, p4);
  }

  global.Toolbox.register({
    id: 'subnet',
    name: 'Subnet calculator',
    title: 'IPv4 and IPv6 subnet calculator',
    category: 'it',
    icon: 'network',
    description: 'Work out the network, hosts and mask of an IP range.',
    keywords: ['subnet', 'cidr', 'ip', 'ipv4', 'ipv6', 'netmask', 'wildcard', 'broadcast', 'network', 'prefix', 'subnetz', 'netzwerk', 'netzmaske'],
    logic: { calculate: calculate, parseV6: parseV6, v6: v6, bitsV4: bitsV4 },
    render: function (container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var state = store.read('subnet.state', { input: '192.168.1.10/24', split: '' });
      var results = h('div', { class: 'stack' });
      var input = ui.textField({ label: 'Address and prefix', value: state.input, placeholder: '192.168.1.10/24', onInput: function (v) { state.input = v; update(); } });
      var split = ui.textField({ label: 'Split into prefix (optional)', value: state.split, placeholder: '26', onInput: function (v) { state.split = v; update(); } });

      /* The address in binary, network bits coloured: why /24 means "the first three numbers". */
      function bitView(calc) {
        var hostBits = 32 - calc.prefix;
        return h('div', { class: 'bit-view', role: 'img', 'aria-label': calc.prefix + ' network bits, ' + hostBits + ' host bits' }, [
          h('div', { class: 'bit-view__octets' }, calc.bits.map(function (octet) {
            return h('div', { class: 'bit-view__octet' }, [
              h('div', { class: 'bit-view__bits' }, octet.bits.map(function (b) {
                return h('span', { class: 'bit-view__bit' + (b.net ? ' is-net' : '') }, String(b.bit));
              })),
              h('span', { class: 'bit-view__value' }, String(octet.value))
            ]);
          })),
          h('div', { class: 'bit-view__legend' }, [
            h('span', { class: 'bit-view__key is-net' }), 'Network: ' + calc.prefix + ' bits',
            h('span', { class: 'bit-view__key' }), 'Host: ' + hostBits + (hostBits === 1 ? ' bit' : ' bits')
          ])
        ]);
      }

      function update() {
        store.write('subnet.state', state);
        results.textContent = '';
        var calc;
        try {
          calc = calculate(state.input);
        } catch (e) {
          results.appendChild(h('p', { class: 'muted is-error', role: 'status' }, e.message));
          return;
        }
        if (!calc) return;
        if (calc.bits) results.appendChild(bitView(calc));
        results.appendChild(ui.keyValue(calc.rows));
        var target = state.split.trim().replace(/^\//, '');
        if (!target) return;
        var max = calc.version === 4 ? 32 : 128;
        var np = Number(target);
        if (!/^\d+$/.test(target) || np <= calc.prefix || np > max) {
          results.appendChild(h('p', { class: 'muted is-error' }, 'Split prefix must be between /' + (calc.prefix + 1) + ' and /' + max + '.'));
          return;
        }
        var parts = calc.split(np);
        var list = parts.list.join('\n');
        var shown = parts.list.length < parts.total ? ' (showing the first ' + parts.list.length + ')' : '';
        var area = ui.textarea({ readonly: true, small: true, noWrap: true, value: list, ariaLabel: 'Subnets' });
        results.appendChild(ui.panel({
          title: 'Subnets /' + np, meta: parts.total.toLocaleString('en-US') + ' subnets' + shown, fill: true, body: area,
          actions: ui.copyButton(function () { return list; })
        }).el);
      }

      container.appendChild(ui.stack([ui.fieldGrid([input.el, split.el]), results]));
      update();
      input.input.focus();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
