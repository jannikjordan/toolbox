/*
 * Mail header analyzer: paste the raw headers (or a whole .eml) and see who sent it, whether SPF,
 * DKIM and DMARC passed, the route through the mail servers with the delay at each hop, and warnings.
 * Runs fully offline: nothing is looked up, IPs are only classified (private, public).
 */
(function (global) {
  'use strict';

  var SAMPLE = [
    'Delivered-To: anna@example.org',
    'Received: by 2002:a05:6a10:8f0d:b0:5c3:1a2b with SMTP id x13csp1201234pxb;',
    '        Mon, 14 Dec 2026 09:15:42 -0800 (PST)',
    'Received: from mail.shop.example (mail.shop.example. [203.0.113.25])',
    '        by mx.example.org with ESMTPS id k7si1234567qtp.88.2026.12.14.09.15.40',
    '        for <anna@example.org>',
    '        (version=TLS1_3 cipher=TLS_AES_256_GCM_SHA384 bits=256/256);',
    '        Mon, 14 Dec 2026 09:15:40 -0800 (PST)',
    'Received: from app01.internal (unknown [10.0.4.17])',
    '        by mail.shop.example (Postfix) with ESMTP id 4F1A2B3C4D',
    '        for <anna@example.org>; Mon, 14 Dec 2026 18:14:58 +0100 (CET)',
    'Authentication-Results: mx.example.org;',
    '       dkim=pass header.i=@shop.example header.s=s1 header.b=AbC123;',
    '       spf=pass (example.org: domain of bounce@shop.example designates 203.0.113.25 as permitted sender) smtp.mailfrom=bounce@shop.example;',
    '       dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=shop.example',
    'Return-Path: <bounce@shop.example>',
    'DKIM-Signature: v=1; a=rsa-sha256; c=relaxed/relaxed; d=shop.example; s=s1;',
    '        h=from:to:subject:date:message-id; bh=47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=; b=AbC123',
    'From: =?UTF-8?Q?Shop_M=C3=BCller?= <orders@shop.example>',
    'Reply-To: support@helpdesk.example',
    'To: Anna <anna@example.org>',
    'Subject: =?UTF-8?B?SWhyZSBCZXN0ZWxsdW5nIGlzdCB1bnRlcndlZ3M=?=',
    'Date: Mon, 14 Dec 2026 18:14:57 +0100',
    'Message-ID: <20261214171457.4F1A2B3C4D@mail.shop.example>',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    '',
    'Hello Anna, your order is on its way.'
  ].join('\n');

  /* Header block only: everything up to the first empty line. Folded lines are joined. */
  function parseHeaders(raw) {
    var text = String(raw).replace(/\r\n?/g, '\n').replace(/^\s+/, '');
    var end = text.search(/\n[ \t]*\n/);
    if (end >= 0) text = text.slice(0, end);
    var headers = [];
    text.split('\n').forEach(function (line) {
      if (/^[ \t]/.test(line) && headers.length) {
        headers[headers.length - 1].value += ' ' + line.trim();
      } else {
        var m = /^([!-9;-~]+):[ \t]*(.*)$/.exec(line);
        if (m) headers.push({ name: m[1], value: m[2].trim() });
      }
    });
    return headers;
  }

  function all(headers, name) {
    var key = name.toLowerCase();
    return headers.filter(function (hd) { return hd.name.toLowerCase() === key; }).map(function (hd) { return hd.value; });
  }
  function first(headers, name) { return all(headers, name)[0] || ''; }

  function bytesToText(bytes, charset) {
    try { return new TextDecoder(charset || 'utf-8').decode(new Uint8Array(bytes)); } catch (err) {
      return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
    }
  }

  /* RFC 2047 encoded words: =?charset?B|Q?text?= (spaces between two encoded words are dropped). */
  function decodeWords(value) {
    return String(value).replace(/(=\?[^?]+\?[bBqQ]\?[^?]*\?=)\s+(?==\?)/g, '$1').replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, function (all, charset, enc, data) {
      var bytes = [];
      if (enc.toUpperCase() === 'B') {
        try { var bin = atob(data); for (var i = 0; i < bin.length; i++) bytes.push(bin.charCodeAt(i)); } catch (err) { return all; }
      } else {
        var q = data.replace(/_/g, ' ');
        for (var k = 0; k < q.length; k++) {
          if (q[k] === '=' && /^[0-9a-f]{2}$/i.test(q.substr(k + 1, 2))) { bytes.push(parseInt(q.substr(k + 1, 2), 16)); k += 2; }
          else bytes.push(q.charCodeAt(k) & 255);
        }
      }
      return bytesToText(bytes, charset.replace(/\*.*$/, ''));
    });
  }

  /* "Name <a@b.c>" or "a@b.c" to { name, address, domain }. */
  function parseAddress(value) {
    var text = decodeWords(value || '').trim();
    var m = /^(.*?)<([^>]*)>/.exec(text);
    var address = (m ? m[2] : text).trim();
    var name = m ? m[1].trim().replace(/^"|"$/g, '') : '';
    var at = address.lastIndexOf('@');
    return { name: name, address: address, domain: at >= 0 ? address.slice(at + 1).toLowerCase() : '' };
  }

  /* Parses an RFC 5322 date; returns a Date or null. */
  function parseDate(value) {
    var clean = String(value || '').replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
    if (!clean) return null;
    var d = new Date(clean);
    return isNaN(d.getTime()) ? null : d;
  }

  function ipKind(ip) {
    if (/:/.test(ip)) {
      if (/^(::1|fe80:|fc|fd)/i.test(ip)) return 'private';
      return 'public';
    }
    var p = ip.split('.').map(Number);
    if (p.length !== 4 || p.some(function (n) { return isNaN(n) || n > 255; })) return 'unknown';
    if (p[0] === 10 || p[0] === 127 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 169 && p[1] === 254) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127)) return 'private';
    return 'public';
  }

  /*
   * One Received header to { from, by, with, ip, date }. Received headers are added on top, so the
   * list is reversed to read from the sender to the recipient; delay is the time since the hop before.
   */
  function parseReceived(value) {
    var semi = value.lastIndexOf(';');
    var route = semi >= 0 ? value.slice(0, semi) : value;
    var date = semi >= 0 ? parseDate(value.slice(semi + 1)) : null;
    function part(word) {
      var m = new RegExp('(?:^|\\s)' + word + '\\s+(\\S+)', 'i').exec(route);
      return m ? m[1].replace(/[;,]$/, '') : '';
    }
    var ipMatch = /\[(?:IPv6:)?([0-9a-f.:]+)\]/i.exec(route) || /\(([0-9]{1,3}(?:\.[0-9]{1,3}){3})\)/.exec(route);
    return { from: part('from'), by: part('by'), with: part('with'), ip: ipMatch ? ipMatch[1] : '', date: date, raw: value };
  }

  function hops(headers) {
    var list = all(headers, 'Received').map(parseReceived).reverse();
    list.forEach(function (hop, i) {
      var prev = list[i - 1];
      hop.delay = prev && prev.date && hop.date ? Math.round((hop.date - prev.date) / 1000) : null;
    });
    return list;
  }

  /* Authentication-Results: "spf=pass ...; dkim=fail ..." to [{ method, result, details }]. */
  function authResults(headers) {
    var out = [];
    all(headers, 'Authentication-Results').concat(all(headers, 'ARC-Authentication-Results')).forEach(function (value) {
      value.replace(/\([^)]*\)/g, ' ').split(';').forEach(function (part) {
        var m = /^\s*(spf|dkim|dmarc|arc|bimi|dkim-atps|auth|iprev|compauth)\s*=\s*([a-z]+)\s*(.*)$/i.exec(part);
        if (m) out.push({ method: m[1].toLowerCase(), result: m[2].toLowerCase(), details: m[3].trim() });
      });
    });
    all(headers, 'Received-SPF').forEach(function (value) {
      var m = /^\s*([a-z]+)/i.exec(value);
      if (m) out.push({ method: 'spf', result: m[1].toLowerCase(), details: 'Received-SPF' });
    });
    return out;
  }

  /* Best result per method: one pass is enough to count, as receivers do. */
  function authSummary(results) {
    var rank = { pass: 3, neutral: 1, none: 1, softfail: 0, fail: 0, permerror: 0, temperror: 0, policy: 0 };
    var out = {};
    results.forEach(function (r) {
      if (r.method !== 'spf' && r.method !== 'dkim' && r.method !== 'dmarc') return;
      if (!out[r.method] || (rank[r.result] || 0) > (rank[out[r.method]] || 0)) out[r.method] = r.result;
    });
    return out;
  }

  function dkimSignatures(headers) {
    return all(headers, 'DKIM-Signature').map(function (value) {
      var tags = {};
      value.split(';').forEach(function (part) {
        var m = /^\s*([a-z]+)\s*=\s*(.*)$/i.exec(part);
        if (m) tags[m[1].toLowerCase()] = m[2].replace(/\s+/g, '');
      });
      return { domain: tags.d || '', selector: tags.s || '', algorithm: tags.a || '' };
    });
  }

  /* Everything the page shows, from the raw text. */
  function analyze(raw) {
    var headers = parseHeaders(raw);
    var from = parseAddress(first(headers, 'From'));
    var replyTo = first(headers, 'Reply-To') ? parseAddress(first(headers, 'Reply-To')) : null;
    var returnPath = first(headers, 'Return-Path') ? parseAddress(first(headers, 'Return-Path')) : null;
    var route = hops(headers);
    var results = authResults(headers);
    var auth = authSummary(results);
    var dkim = dkimSignatures(headers);
    var warnings = [];
    if (!headers.length) return { headers: headers, empty: true };
    if (replyTo && replyTo.domain && from.domain && replyTo.domain !== from.domain) warnings.push('Replies go to ' + replyTo.domain + ', not to the sender domain ' + from.domain + '.');
    if (returnPath && returnPath.domain && from.domain && !sameOrg(returnPath.domain, from.domain)) warnings.push('Bounce address (Return-Path) is at ' + returnPath.domain + ', the visible sender is ' + from.domain + '.');
    ['spf', 'dkim', 'dmarc'].forEach(function (m) {
      if (auth[m] && auth[m] !== 'pass') warnings.push(m.toUpperCase() + ' result is ' + auth[m] + '.');
    });
    if (!results.length) warnings.push('No Authentication-Results header: the receiving server did not record SPF, DKIM or DMARC results.');
    if (dkim.length && from.domain && !dkim.some(function (s) { return sameOrg(s.domain, from.domain); })) warnings.push('DKIM signature is from ' + dkim.map(function (s) { return s.domain; }).join(', ') + ', not from the sender domain.');
    route.forEach(function (hop) { if (hop.delay !== null && hop.delay < -60) warnings.push('A server clock looks wrong: hop to ' + (hop.by || '?') + ' is dated before the hop before it.'); });
    var sent = parseDate(first(headers, 'Date'));
    var lastHop = route.length ? route[route.length - 1].date : null;
    return {
      headers: headers, empty: false,
      from: from, replyTo: replyTo, returnPath: returnPath,
      to: decodeWords(first(headers, 'To')), subject: decodeWords(first(headers, 'Subject')),
      date: sent, messageId: first(headers, 'Message-ID'),
      totalDelay: sent && lastHop ? Math.round((lastHop - sent) / 1000) : null,
      hops: route, results: results, auth: auth, dkim: dkim, warnings: warnings
    };
  }

  /* Part (0 to 1) of the whole delivery time one hop took; clock skew and unknown times count as 0. */
  function delayShare(delay, total) {
    if (delay === null || !(total > 0) || delay <= 0) return 0;
    return Math.min(1, delay / total);
  }

  /* shop.example and mail.shop.example count as one sender (simple check, no public suffix list). */
  function sameOrg(a, b) {
    var base = function (d) { return d.split('.').slice(-2).join('.'); };
    return base(a) === base(b);
  }

  function duration(seconds) {
    if (seconds === null || seconds === undefined) return '';
    var s = Math.abs(seconds);
    var text = s < 60 ? s + ' s' : s < 3600 ? Math.round(s / 60) + ' min' : (s / 3600).toFixed(1) + ' h';
    return seconds < 0 ? '-' + text : text;
  }

  global.Toolbox.register({
    id: 'mail-headers',
    name: 'Mail header analyzer',
    title: 'Mail header analyzer',
    category: 'it',
    icon: 'mail-search',
    description: 'Check email headers: sender, SPF, DKIM, DMARC and the server route.',
    keywords: ['email', 'mail', 'header', 'headers', 'spf', 'dkim', 'dmarc', 'received', 'phishing', 'spam', 'eml', 'delay', 'e-mail', 'kopfzeilen'],
    logic: { parseHeaders: parseHeaders, decodeWords: decodeWords, parseAddress: parseAddress, parseReceived: parseReceived, analyze: analyze, ipKind: ipKind, duration: duration, delayShare: delayShare },
    render: function (container, ui) {
      var h = ui.h;
      var input = ui.textarea({ small: true, noWrap: true, ariaLabel: 'Email headers', placeholder: 'Paste the headers here. Outlook: File > Properties > Internet headers. Gmail: ... > Show original.', onInput: schedule });
      var result = h('div', { class: 'stack' });
      var timer = null;
      var example = ui.exampleButton(function () { input.value = SAMPLE; run(); });
      var open = ui.fileButton({ label: 'Open .eml', accept: '.eml,.txt,message/rfc822,text/plain', size: 'sm', onText: function (text) { input.value = text; run(); } });

      function schedule() { clearTimeout(timer); timer = setTimeout(run, 200); }

      var TONES = { pass: 'success', fail: 'danger', softfail: 'warn', permerror: 'danger', temperror: 'warn', neutral: 'warn', none: 'warn', policy: 'warn' };

      /* Share of the delivery time spent on one hop, as a bar: where the time went, at a glance. */
      function delayBar(share, slow) {
        var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'hop__bar' + (slow ? ' is-slow' : ''));
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('preserveAspectRatio', 'none');
        ['hop__track', 'hop__fill'].forEach(function (cls, i) {
          var rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
          rect.setAttribute('class', cls);
          rect.setAttribute('width', i ? Math.max(share * 100, share > 0 ? 1 : 0) + '%' : '100%');
          rect.setAttribute('height', '100%');
          rect.setAttribute('rx', '2');
          svg.appendChild(rect);
        });
        return svg;
      }

      function section(title, body) {
        return h('section', { class: 'stack' }, [h('h3', { class: 'section-title' }, title), body]);
      }

      function run() {
        example.hidden = !!input.value.trim();
        result.textContent = '';
        if (!input.value.trim()) {
          result.appendChild(h('p', { class: 'muted' }, 'Paste the headers of an email on the left. Nothing is sent anywhere.'));
          return;
        }
        var a = analyze(input.value);
        if (a.empty) {
          result.appendChild(h('p', { class: 'muted is-error' }, 'No headers found. Headers are lines like "From: ..." and "Received: ...", before the first empty line.'));
          return;
        }
        result.appendChild(h('div', { class: 'toolbar mail-badges' }, ['spf', 'dkim', 'dmarc'].map(function (m) {
          var r = a.auth[m];
          return ui.badge(m.toUpperCase() + ': ' + (r || 'not checked'), r ? (TONES[r] || 'warn') : null);
        })));
        if (a.warnings.length) {
          result.appendChild(h('ul', { class: 'item-list mail-warnings' }, a.warnings.map(function (w) { return h('li', {}, [ui.icon('triangle-exclamation-point'), w]); })));
        }
        var rows = [
          { label: 'From', value: (a.from.name ? a.from.name + ' ' : '') + '<' + a.from.address + '>' },
          a.replyTo ? { label: 'Reply-To', value: a.replyTo.address } : null,
          a.returnPath ? { label: 'Return-Path', value: a.returnPath.address } : null,
          { label: 'To', value: a.to },
          { label: 'Subject', value: a.subject },
          { label: 'Date', value: a.date ? a.date.toLocaleString() : first(a.headers, 'Date') },
          a.totalDelay !== null ? { label: 'Delivery time', value: duration(a.totalDelay) } : null,
          { label: 'Message-ID', value: a.messageId }
        ].filter(function (r) { return r && r.value; });
        result.appendChild(section('Summary', ui.keyValue(rows)));
        if (a.hops.length) {
          result.appendChild(section('Route (' + a.hops.length + ' hops, sender first)', h('ol', { class: 'hop-list' }, a.hops.map(function (hop, i) {
            var kind = hop.ip ? ipKind(hop.ip) : '';
            return h('li', { class: 'hop' }, [
              h('span', { class: 'hop__num' }, String(i + 1)),
              h('div', { class: 'hop__main' }, [
                h('div', {}, [h('strong', {}, hop.from || '?'), h('span', { class: 'muted' }, ' to '), h('strong', {}, hop.by || '?')]),
                h('div', { class: 'muted' }, [
                  hop.ip ? hop.ip + (kind ? ' (' + kind + ')' : '') : null,
                  hop.with ? (hop.ip ? ', ' : '') + 'via ' + hop.with : null,
                  hop.date ? (hop.ip || hop.with ? ', ' : '') + hop.date.toLocaleString() : null
                ]),
                i > 0 ? delayBar(delayShare(hop.delay, a.totalDelay), hop.delay > 300) : null
              ]),
              hop.delay !== null ? ui.badge(i === 0 ? 'start' : '+' + duration(hop.delay), hop.delay > 300 ? 'warn' : (hop.delay < -60 ? 'danger' : null)) : null
            ]);
          }))));
        }
        if (a.results.length || a.dkim.length) {
          var authRows = a.results.map(function (r) { return { label: r.method.toUpperCase() + ' ' + r.result, value: r.details || '-' }; })
            .concat(a.dkim.map(function (s) { return { label: 'DKIM signature', value: 'd=' + s.domain + ' s=' + s.selector + (s.algorithm ? ' a=' + s.algorithm : '') }; }));
          result.appendChild(section('Authentication details', ui.keyValue(authRows)));
        }
        result.appendChild(section('All headers (' + a.headers.length + ')', ui.keyValue(a.headers.map(function (hd) {
          return { label: hd.name, value: /^(subject|from|to|cc|reply-to)$/i.test(hd.name) ? decodeWords(hd.value) : hd.value };
        }))));
      }

      container.appendChild(h('div', { class: 'grid-2 grid-2--wide-right' }, [
        ui.panel({ title: 'Headers', fill: true, body: input, actions: [example, ui.wrapToggle([input]), open] }).el,
        ui.panel({ title: 'Analysis', padded: true, body: result }).el
      ]));
      run();
      input.focus();
      return function () { clearTimeout(timer); };
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
