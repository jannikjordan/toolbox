/*
 * DNS lookup with drill-down, plus IP owner lookup (ASN, network, country).
 * This tool needs internet: it asks public services, and only when you press Look up or click a result.
 * - DNS: Cloudflare DNS over HTTPS, JSON format (cloudflare-dns.com).
 * - IP owner and country: RIPEstat Data API (stat.ripe.net), which covers all regions, not only RIPE.
 * The names and IPs you look up are sent to these services; nothing else is.
 */
(function (global) {
  'use strict';

  var DOH = 'https://cloudflare-dns.com/dns-query';
  var RIPESTAT = 'https://stat.ripe.net/data/';
  var TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT', 'SOA', 'CAA', 'SRV', 'PTR'];
  var TYPE_IDS = { 1: 'A', 2: 'NS', 5: 'CNAME', 6: 'SOA', 12: 'PTR', 15: 'MX', 16: 'TXT', 28: 'AAAA', 33: 'SRV', 257: 'CAA', 43: 'DS', 48: 'DNSKEY', 65: 'HTTPS' };
  var RCODES = { 0: 'OK', 1: 'Format error', 2: 'Server failure', 3: 'Name does not exist (NXDOMAIN)', 5: 'Refused' };

  /* What the user typed to a name to look up: URLs and e-mail addresses are reduced to the host. */
  function cleanName(value) {
    var text = String(value || '').trim().toLowerCase();
    text = text.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '').replace(/^.*@/, '').replace(/:\d+$/, '').replace(/\.$/, '');
    return text;
  }

  function isIPv4(text) {
    return /^(\d{1,3})(\.\d{1,3}){3}$/.test(text) && text.split('.').every(function (n) { return Number(n) <= 255; });
  }
  function isIPv6(text) { return /^[0-9a-f:]+$/i.test(text) && text.indexOf(':') >= 0 && text.split('::').length <= 2; }
  function isIP(text) { return isIPv4(text) || isIPv6(text); }

  function validName(text) {
    return text.length > 0 && text.length <= 253 && /^([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\.)*[a-z0-9_]([a-z0-9-]{0,61}[a-z0-9])?$/i.test(text);
  }

  function expandIPv6(ip) {
    var halves = ip.split('::');
    var head = halves[0] ? halves[0].split(':') : [];
    var tail = halves.length > 1 && halves[1] ? halves[1].split(':') : [];
    var fill = halves.length > 1 ? 8 - head.length - tail.length : 0;
    var words = head.concat(new Array(fill + 1).join('0:').split(':').slice(0, fill), tail);
    return words.map(function (w) { return ('0000' + w).slice(-4); }).join('');
  }

  /* 1.2.3.4 to 4.3.2.1.in-addr.arpa (and the nibble form for IPv6), for PTR lookups. */
  function reverseName(ip) {
    if (isIPv4(ip)) return ip.split('.').reverse().join('.') + '.in-addr.arpa';
    return expandIPv6(ip).split('').reverse().join('.') + '.ip6.arpa';
  }

  /* Record data to display parts; host names and IPs become drill-down links. */
  function parseRecord(type, data) {
    var text = String(data);
    var host = function (h) { return { text: h.replace(/\.$/, ''), link: 'name' }; };
    if (type === 'A' || type === 'AAAA') return [{ text: text, link: 'ip' }];
    if (type === 'CNAME' || type === 'NS' || type === 'PTR') return [host(text)];
    if (type === 'MX') {
      var mx = /^(\d+)\s+(\S+)$/.exec(text);
      return mx ? [{ text: 'priority ' + mx[1] + ' ' }, host(mx[2])] : [{ text: text }];
    }
    if (type === 'SRV') {
      var srv = /^(\d+)\s+(\d+)\s+(\d+)\s+(\S+)$/.exec(text);
      return srv ? [{ text: 'priority ' + srv[1] + ', weight ' + srv[2] + ', port ' + srv[3] + ' ' }, host(srv[4])] : [{ text: text }];
    }
    if (type === 'SOA') {
      var soa = text.split(/\s+/);
      return soa.length >= 7 ? [{ text: 'primary ' }, host(soa[0]), { text: ', contact ' + soa[1].replace(/\.$/, '').replace('.', '@') + ', serial ' + soa[2] }] : [{ text: text }];
    }
    if (type === 'TXT') return [{ text: text.replace(/^"|"$/g, '').replace(/"\s+"/g, '') }];
    return [{ text: text }];
  }

  /* Hints for well-known TXT records, so SPF and DMARC are recognised at a glance. */
  function txtKind(value) {
    if (/^v=spf1\b/i.test(value)) return 'SPF';
    if (/^v=DMARC1\b/i.test(value)) return 'DMARC';
    if (/^v=DKIM1\b/i.test(value)) return 'DKIM';
    if (/^v=STSv1\b/i.test(value)) return 'MTA-STS';
    if (/verification|verify|site-verification/i.test(value)) return 'Verification';
    return '';
  }

  function getJson(url, headers) {
    return fetch(url, { headers: headers || {}, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }

  function resolve(name, type) {
    return getJson(DOH + '?name=' + encodeURIComponent(name) + '&type=' + type, { accept: 'application/dns-json' }).then(function (json) {
      return {
        type: type,
        status: json.Status,
        dnssec: !!json.AD,
        answers: (json.Answer || []).map(function (a) { return { name: a.name, type: TYPE_IDS[a.type] || String(a.type), ttl: a.TTL, data: a.data }; })
      };
    });
  }

  function ipInfo(ip) {
    var q = encodeURIComponent(ip);
    return Promise.all([
      getJson(RIPESTAT + 'network-info/data.json?resource=' + q).catch(function () { return null; }),
      getJson(RIPESTAT + 'maxmind-geo-lite/data.json?resource=' + q).catch(function () { return null; }),
      resolve(reverseName(ip), 'PTR').catch(function () { return null; })
    ]).then(function (res) {
      var net = res[0] && res[0].data;
      var asn = net && net.asns && net.asns[0];
      var geo = res[1] && res[1].data && res[1].data.located_resources && res[1].data.located_resources[0];
      var loc = geo && geo.locations && geo.locations[0];
      var info = {
        ip: ip, prefix: net ? net.prefix : '', asn: asn || '',
        country: loc ? loc.country : '', city: loc ? loc.city : '',
        ptr: res[2] ? res[2].answers.filter(function (a) { return a.type === 'PTR'; }).map(function (a) { return a.data.replace(/\.$/, ''); }) : []
      };
      if (!asn) return info;
      return getJson(RIPESTAT + 'as-overview/data.json?resource=AS' + asn).then(function (json) {
        info.holder = json.data && json.data.holder;
        return info;
      }).catch(function () { return info; });
    });
  }

  function countryName(code) {
    try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) + ' (' + code + ')'; } catch (err) { return code; }
  }

  global.Toolbox.register({
    id: 'dns-lookup',
    name: 'DNS and IP lookup',
    title: 'DNS and IP lookup',
    category: 'it',
    icon: 'globe',
    online: ['cloudflare-dns.com', 'stat.ripe.net'],
    description: 'Look up DNS records, follow them, and see who owns an IP.',
    keywords: ['dns', 'lookup', 'nslookup', 'dig', 'mx', 'txt', 'spf', 'dmarc', 'cname', 'ns', 'whois', 'ip', 'asn', 'country', 'reverse dns', 'ptr', 'domain'],
    logic: { cleanName: cleanName, isIP: isIP, validName: validName, reverseName: reverseName, parseRecord: parseRecord, txtKind: txtKind, countryName: countryName },
    render: function (container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var trail = [];
      var runId = 0;
      var field = ui.textField({ label: 'Domain, host or IP', placeholder: 'example.com or 1.1.1.1', value: '' });
      var type = ui.select({
        label: 'Records', value: store.read('dns-lookup.type', 'ALL'),
        options: [{ value: 'ALL', label: 'Common records' }].concat(TYPES.map(function (t) { return { value: t, label: t }; })),
        onChange: function (v) { store.write('dns-lookup.type', v); }
      });
      var go = ui.button({ label: 'Look up', icon: 'search', variant: 'primary', onClick: function () { start(field.value()); } });
      field.input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); start(field.value()); } });
      var crumbs = h('nav', { class: 'dns-trail', 'aria-label': 'Lookup history' });
      var result = h('div', { class: 'stack' });
      var meta = h('span', { class: 'muted' });

      function setStatus(text, isError) {
        result.textContent = '';
        result.appendChild(h('p', { class: 'muted' + (isError ? ' is-error' : '') }, text));
      }

      function drawTrail() {
        crumbs.textContent = '';
        trail.forEach(function (item, i) {
          if (i) crumbs.appendChild(h('span', { class: 'muted', 'aria-hidden': 'true' }, ' › '));
          crumbs.appendChild(i === trail.length - 1 ? h('strong', {}, item) : h('button', { type: 'button', class: 'link-btn', onClick: function () { trail = trail.slice(0, i); start(item); } }, item));
        });
      }

      function linkTo(part) {
        return h('button', { type: 'button', class: 'link-btn', title: 'Look up ' + part.text, onClick: function () { start(part.text, true); } }, part.text);
      }

      function recordTable(rows) {
        return h('table', { class: 'dns-table' }, [
          h('thead', {}, h('tr', {}, [h('th', {}, 'Type'), h('th', {}, 'Value'), h('th', {}, 'TTL')])),
          h('tbody', {}, rows.map(function (r) {
            var kind = r.type === 'TXT' ? txtKind(parseRecord('TXT', r.data)[0].text) : '';
            return h('tr', {}, [
              h('td', {}, h('code', {}, r.type)),
              h('td', { class: 'dns-table__value' }, parseRecord(r.type, r.data).map(function (part) { return part.link ? linkTo(part) : h('span', {}, part.text); }).concat(kind ? [' ', ui.badge(kind)] : [])),
              h('td', { class: 'muted' }, String(r.ttl) + ' s')
            ]);
          }))
        ]);
      }

      function lookupName(name, id) {
        var types = type.value() === 'ALL' ? ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT', 'SOA', 'CAA'] : [type.value()];
        return Promise.all(types.map(function (t) { return resolve(name, t); })).then(function (answers) {
          if (id !== runId) return;
          result.textContent = '';
          var status = answers[0].status;
          if (status !== 0) { setStatus(name + ': ' + (RCODES[status] || 'DNS error ' + status), status !== 3); return; }
          var seen = {};
          var rows = [];
          answers.forEach(function (a) {
            a.answers.forEach(function (r) {
              var key = r.type + ' ' + r.data;
              if (!seen[key]) { seen[key] = true; rows.push(r); }
            });
          });
          var dnssec = answers.some(function (a) { return a.dnssec; });
          meta.textContent = rows.length + (rows.length === 1 ? ' record' : ' records');
          result.appendChild(h('div', { class: 'toolbar mail-badges' }, [
            ui.badge(dnssec ? 'DNSSEC signed' : 'Not DNSSEC signed', dnssec ? 'success' : null),
            h('span', { class: 'muted' }, 'Click a host name or IP to follow it.')
          ]));
          result.appendChild(rows.length ? recordTable(rows) : h('p', { class: 'muted' }, 'No records of this type.'));
        });
      }

      function lookupIp(ip, id) {
        return ipInfo(ip).then(function (info) {
          if (id !== runId) return;
          result.textContent = '';
          meta.textContent = 'IP address';
          var rows = [
            { label: 'IP', value: info.ip },
            info.ptr.length ? { label: 'Reverse DNS (PTR)', value: info.ptr.join(', ') } : null,
            info.asn ? { label: 'ASN', value: 'AS' + info.asn } : null,
            info.holder ? { label: 'Network owner', value: info.holder } : null,
            info.prefix ? { label: 'Network', value: info.prefix } : null,
            info.country ? { label: 'Country', value: countryName(info.country) + (info.city ? ', ' + info.city : '') } : null
          ].filter(Boolean);
          result.appendChild(ui.keyValue(rows));
          if (info.ptr.length) result.appendChild(h('p', { class: 'muted' }, ['Follow the reverse name: '].concat(info.ptr.map(function (p) { return linkTo({ text: p }); }))));
          if (!info.asn) result.appendChild(h('p', { class: 'muted' }, 'No owner found. Private and reserved addresses (10.x, 192.168.x, ...) are not on the internet.'));
          result.appendChild(h('p', { class: 'muted' }, 'Country comes from a GeoLite location database: a good guess, not a guarantee.'));
        });
      }

      /*
       * The empty result shows something to click: the last lookups (kept in this browser only)
       * and a few examples, so a first visit is one click from a real answer.
       */
      function showStart() {
        setStatus('Results appear here. Lookups ask cloudflare-dns.com (DNS) and stat.ripe.net (IP owner); nothing is sent before you press Look up.');
        var recent = store.read('dns-lookup.recent', []);
        function chips(title, names) {
          return h('div', { class: 'toolbar' }, [h('span', { class: 'muted' }, title)].concat(names.map(function (n) {
            return ui.button({ label: n, size: 'sm', onClick: function () { start(n); } });
          })));
        }
        if (recent.length) result.appendChild(chips('Recent:', recent));
        result.appendChild(chips('Try:', ['example.com', 'github.com', '1.1.1.1']));
      }

      function remember(name) {
        var recent = store.read('dns-lookup.recent', []).filter(function (n) { return n !== name; });
        recent.unshift(name);
        store.write('dns-lookup.recent', recent.slice(0, 6));
      }

      function start(value, deeper) {
        var name = cleanName(value);
        if (!name) { setStatus('Type a domain, host name or IP address.', true); return; }
        if (!isIP(name) && !validName(name)) { setStatus('"' + name + '" is not a valid domain name or IP address.', true); return; }
        field.set(name);
        if (!deeper) { trail = []; remember(name); }
        if (trail[trail.length - 1] !== name) trail.push(name);
        drawTrail();
        var id = ++runId;
        meta.textContent = '';
        setStatus('Looking up ' + name + ' ...');
        (isIP(name) ? lookupIp(name, id) : lookupName(name, id)).catch(function (err) {
          if (id !== runId) return;
          setStatus('Lookup failed (' + err.message + '). Check the internet connection; a firewall or browser extension may block ' + (isIP(name) ? 'stat.ripe.net' : 'cloudflare-dns.com') + '.', true);
        });
      }

      container.appendChild(h('div', { class: 'toolbar toolbar--end' }, [field.el, type.el, go]));
      var panel = ui.panel({ title: 'Result', padded: true, fill: true, body: [crumbs, result], actions: meta });
      panel.el.classList.add('panel--scroll');
      container.appendChild(panel.el);
      showStart();
      field.input.focus();
      return function () { runId++; };
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
