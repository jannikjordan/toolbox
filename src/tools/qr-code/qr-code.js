/*
 * QR code: create one from text (qrcode-generator) and read one from a dropped or pasted image (jsQR).
 * Both run on a local canvas; images never leave the browser.
 */
(function (global) {
  'use strict';

  var LEVELS = ['L', 'M', 'Q', 'H'];
  var MARGIN = 4; // quiet zone in modules, as the QR spec asks for

  function lib(name) {
    var found = global[name];
    if (!found) throw new Error(name + ' (src/vendor) is not loaded');
    return found;
  }

  /* Text to a square boolean matrix (true = dark). Encodes as UTF-8 bytes so umlauts and emoji survive. */
  function matrix(text, level) {
    var qrcode = lib('qrcode');
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    var qr = qrcode(0, LEVELS.indexOf(level) >= 0 ? level : 'M');
    qr.addData(text, 'Byte');
    try {
      qr.make();
    } catch (e) {
      throw new Error('Text is too long for a QR code. Use less text or a lower error correction level.');
    }
    var n = qr.getModuleCount();
    var rows = [];
    for (var r = 0; r < n; r++) {
      var row = [];
      for (var c = 0; c < n; c++) row.push(qr.isDark(r, c));
      rows.push(row);
    }
    return rows;
  }

  /* QR version from the module count: 21 modules is version 1, each version adds 4. */
  function version(rows) {
    return (rows.length - 17) / 4;
  }

  function toSvg(rows) {
    var size = rows.length + MARGIN * 2;
    var path = [];
    rows.forEach(function (row, r) {
      row.forEach(function (dark, c) {
        if (dark) path.push('M' + (c + MARGIN) + ' ' + (r + MARGIN) + 'h1v1h-1z');
      });
    });
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size + '" shape-rendering="crispEdges">' +
      '<rect width="' + size + '" height="' + size + '" fill="#ffffff"/>' +
      '<path d="' + path.join('') + '" fill="#000000"/></svg>\n';
  }

  /* RGBA pixels (black on white) with scale pixels per module, ready for putImageData or a decoder. */
  function toPixels(rows, scale) {
    var modules = rows.length + MARGIN * 2;
    var width = modules * scale;
    var data = new Uint8ClampedArray(width * width * 4).fill(255);
    rows.forEach(function (row, r) {
      row.forEach(function (dark, c) {
        if (!dark) return;
        for (var y = (r + MARGIN) * scale; y < (r + MARGIN + 1) * scale; y++) {
          for (var x = (c + MARGIN) * scale; x < (c + MARGIN + 1) * scale; x++) {
            var i = (y * width + x) * 4;
            data[i] = data[i + 1] = data[i + 2] = 0;
          }
        }
      });
    });
    return { data: data, width: width, height: width };
  }

  /* pixels: { data (RGBA), width, height }. Returns the text, or null when no QR code is found. */
  function decode(pixels) {
    var found = lib('jsQR')(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'attemptBoth' });
    return found ? found.data : null;
  }

  function isLink(text) {
    return /^https?:\/\/[^\s]+$/i.test(text.trim());
  }

  /* Scale an image so the decoder sees enough pixels per module but not a huge photo. */
  function decodeSize(width, height) {
    var longest = Math.max(width, height);
    var factor = 1;
    if (longest > 1600) factor = 1600 / longest;
    else if (longest < 400) factor = Math.ceil(400 / longest);
    return { width: Math.max(1, Math.round(width * factor)), height: Math.max(1, Math.round(height * factor)), smooth: factor < 1 };
  }

  /*
   * QR content types. Formats follow what phone cameras and ZXing based scanners read
   * (https://github.com/zxing/zxing/wiki/Barcode-Contents): plain URLs, mailto:, tel:, SMSTO:,
   * WIFI:, vCard 3.0, VEVENT and geo:. Wi-Fi uses T:WPA also for WPA3, which phones accept.
   */
  var TYPES = [
    { id: 'text', label: 'Text', fields: [{ key: 'text', label: 'Text', multiline: true }] },
    { id: 'url', label: 'Link', fields: [{ key: 'url', label: 'Link', type: 'url', placeholder: 'https://example.com' }] },
    { id: 'email', label: 'Email', fields: [
      { key: 'to', label: 'To', type: 'email', placeholder: 'name@example.com' }, { key: 'cc', label: 'CC', type: 'email' },
      { key: 'subject', label: 'Subject' }, { key: 'body', label: 'Message', multiline: true }] },
    { id: 'tel', label: 'Phone call', fields: [{ key: 'number', label: 'Phone number', type: 'tel', placeholder: '+49 431 1234567' }] },
    { id: 'sms', label: 'SMS', fields: [{ key: 'number', label: 'Phone number', type: 'tel' }, { key: 'message', label: 'Message', multiline: true }] },
    { id: 'whatsapp', label: 'WhatsApp', fields: [
      { key: 'number', label: 'Phone number (optional)', type: 'tel', placeholder: '+49 151 1234567' }, { key: 'message', label: 'Message', multiline: true }] },
    { id: 'wifi', label: 'Wi-Fi', fields: [
      { key: 'ssid', label: 'Network name (SSID)' }, { key: 'password', label: 'Password' },
      { key: 'security', label: 'Security', options: [['WPA', 'WPA, WPA2 or WPA3'], ['WEP', 'WEP (old)'], ['nopass', 'None (open)']] },
      { key: 'hidden', label: 'Hidden network', checkbox: true }] },
    { id: 'vcard', label: 'Contact', fields: [
      { key: 'first', label: 'First name' }, { key: 'last', label: 'Last name' }, { key: 'org', label: 'Company' }, { key: 'title', label: 'Job title' },
      { key: 'phone', label: 'Phone', type: 'tel' }, { key: 'mobile', label: 'Mobile', type: 'tel' }, { key: 'email', label: 'Email', type: 'email' },
      { key: 'website', label: 'Website', type: 'url' }, { key: 'street', label: 'Street' }, { key: 'zip', label: 'Postcode' },
      { key: 'city', label: 'City' }, { key: 'country', label: 'Country' }, { key: 'note', label: 'Note', multiline: true }] },
    { id: 'event', label: 'Calendar event', fields: [
      { key: 'title', label: 'Title' }, { key: 'start', label: 'Start', type: 'datetime-local' }, { key: 'end', label: 'End', type: 'datetime-local' },
      { key: 'location', label: 'Location' }, { key: 'description', label: 'Description', multiline: true }] },
    { id: 'geo', label: 'Location', fields: [
      { key: 'lat', label: 'Latitude', placeholder: '54.3233' }, { key: 'lon', label: 'Longitude', placeholder: '10.1228' }] }
  ];

  function typeById(id) {
    return TYPES.filter(function (t) { return t.id === id; })[0] || TYPES[0];
  }

  function trim(v) {
    return String(v === undefined || v === null ? '' : v).trim();
  }

  /* WIFI and MECARD: backslash before \ ; , " : (ZXing rules). */
  function escapeMe(v) {
    return String(v).replace(/([\\;,":])/g, '\\$1');
  }

  /* vCard and iCalendar text values: backslash before \ ; , and newlines as \n. */
  function escapeIcs(v) {
    return String(v).replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
  }

  function unescapeIcs(v) {
    return String(v).replace(/\\n/gi, '\n').replace(/\\([\\;,:])/g, '$1');
  }

  function phone(v) {
    return trim(v).replace(/[^\d+]/g, '');
  }

  function icsTime(local) {
    var d = new Date(local);
    if (isNaN(d.getTime())) throw new Error('Pick a start date and time.');
    return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  }

  function query(params) {
    var parts = [];
    Object.keys(params).forEach(function (k) {
      if (trim(params[k])) parts.push(k + '=' + encodeURIComponent(params[k]));
    });
    return parts.length ? '?' + parts.join('&') : '';
  }

  /* Build the QR text for one type. Throws with a readable message when something required is missing. */
  function buildPayload(type, f) {
    f = f || {};
    if (type === 'text') return String(f.text || '');
    if (type === 'url') {
      var url = trim(f.url);
      if (!url) return '';
      return /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : 'https://' + url;
    }
    if (type === 'email') {
      if (!trim(f.to) && !trim(f.subject) && !trim(f.body)) return '';
      return 'mailto:' + trim(f.to) + query({ cc: trim(f.cc), subject: f.subject, body: f.body });
    }
    if (type === 'tel') return phone(f.number) ? 'tel:' + phone(f.number) : '';
    if (type === 'sms') {
      if (!phone(f.number)) return '';
      return 'SMSTO:' + phone(f.number) + ':' + String(f.message || '');
    }
    if (type === 'whatsapp') {
      var digits = phone(f.number).replace(/^\+/, '').replace(/^00/, '');
      if (!digits && !trim(f.message)) return '';
      return 'https://wa.me/' + digits + query({ text: f.message });
    }
    if (type === 'wifi') {
      if (!trim(f.ssid)) return '';
      var sec = f.security === 'WEP' || f.security === 'nopass' ? f.security : 'WPA';
      var out = 'WIFI:T:' + sec + ';S:' + escapeMe(f.ssid) + ';';
      if (sec !== 'nopass') out += 'P:' + escapeMe(f.password || '') + ';';
      if (f.hidden) out += 'H:true;';
      return out + ';';
    }
    if (type === 'vcard') {
      var name = [trim(f.first), trim(f.last)].filter(Boolean).join(' ');
      if (!name && !trim(f.org)) return '';
      var lines = ['BEGIN:VCARD', 'VERSION:3.0', 'N:' + escapeIcs(trim(f.last)) + ';' + escapeIcs(trim(f.first)) + ';;;', 'FN:' + escapeIcs(name || trim(f.org))];
      if (trim(f.org)) lines.push('ORG:' + escapeIcs(trim(f.org)));
      if (trim(f.title)) lines.push('TITLE:' + escapeIcs(trim(f.title)));
      if (trim(f.phone)) lines.push('TEL;TYPE=WORK,VOICE:' + trim(f.phone));
      if (trim(f.mobile)) lines.push('TEL;TYPE=CELL:' + trim(f.mobile));
      if (trim(f.email)) lines.push('EMAIL:' + trim(f.email));
      if (trim(f.website)) lines.push('URL:' + trim(f.website));
      if (trim(f.street) || trim(f.city) || trim(f.zip) || trim(f.country)) {
        lines.push('ADR;TYPE=WORK:;;' + [f.street, f.city, '', f.zip, f.country].map(function (v) { return escapeIcs(trim(v)); }).join(';'));
      }
      if (trim(f.note)) lines.push('NOTE:' + escapeIcs(trim(f.note)));
      lines.push('END:VCARD');
      return lines.join('\n');
    }
    if (type === 'event') {
      if (!trim(f.title) && !trim(f.start)) return '';
      var start = icsTime(f.start);
      var lines2 = ['BEGIN:VEVENT', 'SUMMARY:' + escapeIcs(trim(f.title)), 'DTSTART:' + start];
      if (trim(f.end)) {
        var end = icsTime(f.end);
        if (end < start) throw new Error('The end is before the start.');
        lines2.push('DTEND:' + end);
      }
      if (trim(f.location)) lines2.push('LOCATION:' + escapeIcs(trim(f.location)));
      if (trim(f.description)) lines2.push('DESCRIPTION:' + escapeIcs(trim(f.description)));
      lines2.push('END:VEVENT');
      return lines2.join('\n');
    }
    if (type === 'geo') {
      if (!trim(f.lat) && !trim(f.lon)) return '';
      var lat = Number(trim(f.lat).replace(',', '.'));
      var lon = Number(trim(f.lon).replace(',', '.'));
      if (!isFinite(lat) || Math.abs(lat) > 90 || trim(f.lat) === '') throw new Error('Latitude must be a number from -90 to 90.');
      if (!isFinite(lon) || Math.abs(lon) > 180 || trim(f.lon) === '') throw new Error('Longitude must be a number from -180 to 180.');
      return 'geo:' + lat + ',' + lon;
    }
    throw new Error('Unknown QR type ' + type);
  }

  function splitEscaped(text, sep) {
    var parts = [];
    var cur = '';
    for (var i = 0; i < text.length; i++) {
      if (text[i] === '\\' && i + 1 < text.length) { cur += text[i + 1]; i++; }
      else if (text[i] === sep) { parts.push(cur); cur = ''; }
      else cur += text[i];
    }
    parts.push(cur);
    return parts;
  }

  /* KEY:value;KEY:value;; bodies of WIFI: and MECARD: into { KEY: [values] }. */
  function meFields(body) {
    var out = {};
    splitEscaped(body, ';').forEach(function (part) {
      var at = part.indexOf(':');
      if (at < 1) return;
      var key = part.slice(0, at).toUpperCase();
      (out[key] = out[key] || []).push(part.slice(at + 1));
    });
    return out;
  }

  /* Raw text of the line(s) for a vCard / iCalendar property (unfolded, parameters ignored). */
  function icsProps(text) {
    var out = {};
    text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/).forEach(function (line) {
      var m = /^([A-Za-z-]+)(;[^:]*)?:(.*)$/.exec(line);
      if (m) (out[m[1].toUpperCase()] = out[m[1].toUpperCase()] || []).push(unescapeIcs(m[3]));
    });
    return out;
  }

  function icsDate(v) {
    var m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v || '');
    if (!m) return v || '';
    if (!m[4]) return m[1] + '-' + m[2] + '-' + m[3];
    var date = m[7] ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)))
      : new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    return date.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  }

  function decodeParam(v) {
    try { return decodeURIComponent(String(v).replace(/\+/g, '%20')); } catch (e) { return v; }
  }

  function params(qs) {
    var out = {};
    (qs || '').split('&').forEach(function (kv) {
      if (!kv) return;
      var at = kv.indexOf('=');
      out[(at < 0 ? kv : kv.slice(0, at)).toLowerCase()] = at < 0 ? '' : decodeParam(kv.slice(at + 1));
    });
    return out;
  }

  function rows(list) {
    return list.filter(function (r) { return trim(r[1]) !== ''; }).map(function (r) { return { label: r[0], value: String(r[1]) }; });
  }

  /*
   * What a scanned QR text is and what a phone would do with it.
   * Returns { type, label, fields: [{ label, value }], href?, action?, file? { name, mime, text } }.
   * href is only ever http(s), mailto, tel or sms, never javascript: or similar.
   */
  function describePayload(raw) {
    var text = String(raw);
    var t = text.trim();
    var m;
    if ((m = /^https?:\/\/(?:www\.)?(?:wa\.me|api\.whatsapp\.com\/send)\/?(\d*)\/?(?:\?(.*))?$/i.exec(t))) {
      var wp = params(m[2]);
      return { type: 'whatsapp', label: 'WhatsApp message', fields: rows([['To', m[1] ? '+' + m[1] : 'pick a chat'], ['Message', wp.text]]), href: t, action: 'Open in WhatsApp' };
    }
    if (/^https?:\/\/\S+$/i.test(t)) return { type: 'url', label: 'Link', fields: rows([['Link', t]]), href: t, action: 'Open link' };
    if ((m = /^mailto:([^?]*)(?:\?(.*))?$/i.exec(t))) {
      var mp = params(m[2]);
      return { type: 'email', label: 'Email', fields: rows([['To', decodeParam(m[1])], ['CC', mp.cc], ['Subject', mp.subject], ['Message', mp.body]]), href: t, action: 'Write email' };
    }
    if ((m = /^MATMSG:(.*)$/i.exec(t))) {
      var mm = meFields(m[1]);
      var to = (mm.TO || [''])[0];
      return {
        type: 'email', label: 'Email', fields: rows([['To', to], ['Subject', (mm.SUB || [''])[0]], ['Message', (mm.BODY || [''])[0]]]),
        href: 'mailto:' + to + query({ subject: (mm.SUB || [''])[0], body: (mm.BODY || [''])[0] }), action: 'Write email'
      };
    }
    if ((m = /^tel:([+\d\s().\/-]+)$/i.exec(t))) return { type: 'tel', label: 'Phone call', fields: rows([['Number', m[1]]]), href: 'tel:' + phone(m[1]), action: 'Call' };
    if ((m = /^(?:SMSTO|sms):([+\d\s().-]*)(?::([\s\S]*)|\?(.*))?$/i.exec(t))) {
      var msg = m[2] !== undefined ? m[2] : params(m[3]).body;
      return { type: 'sms', label: 'SMS', fields: rows([['To', m[1]], ['Message', msg]]), href: 'sms:' + phone(m[1]) + (msg ? '?body=' + encodeURIComponent(msg) : ''), action: 'Write SMS' };
    }
    if ((m = /^WIFI:([\s\S]*)$/i.exec(t))) {
      var w = meFields(m[1]);
      var sec = (w.T || ['nopass'])[0] || 'nopass';
      return {
        type: 'wifi', label: 'Wi-Fi network',
        fields: rows([['Network (SSID)', (w.S || [''])[0]], ['Password', sec.toLowerCase() === 'nopass' ? '' : (w.P || [''])[0]],
          ['Security', sec.toLowerCase() === 'nopass' ? 'none (open)' : sec], ['Hidden', (w.H || [''])[0] === 'true' ? 'yes' : '']])
      };
    }
    if (/^BEGIN:VCARD/i.test(t)) {
      var v = icsProps(t);
      var name = (v.FN || [''])[0] || (v.N || [''])[0].split(';').reverse().join(' ').trim();
      var adr = (v.ADR || [''])[0].split(';').filter(Boolean).join(', ');
      return {
        type: 'vcard', label: 'Contact',
        fields: rows([['Name', name], ['Company', (v.ORG || [''])[0]], ['Job title', (v.TITLE || [''])[0]], ['Phone', (v.TEL || []).join(', ')],
          ['Email', (v.EMAIL || []).join(', ')], ['Website', (v.URL || [''])[0]], ['Address', adr], ['Note', (v.NOTE || [''])[0]]]),
        file: { name: (name || 'contact').replace(/[^\w\- ]+/g, '').trim() + '.vcf', mime: 'text/vcard', text: t.replace(/\r?\n/g, '\r\n') + '\r\n' },
        action: 'Save contact (.vcf)'
      };
    }
    if ((m = /^MECARD:([\s\S]*)$/i.exec(t))) {
      var c = meFields(m[1]);
      var n = (c.N || [''])[0].split(',').reverse().join(' ').trim();
      return {
        type: 'vcard', label: 'Contact',
        fields: rows([['Name', n], ['Phone', (c.TEL || []).join(', ')], ['Email', (c.EMAIL || []).join(', ')], ['Website', (c.URL || [''])[0]],
          ['Address', (c.ADR || [''])[0]], ['Note', (c.NOTE || [''])[0]]])
      };
    }
    if (/^BEGIN:(VEVENT|VCALENDAR)/i.test(t)) {
      var e = icsProps(t);
      var body = /BEGIN:VCALENDAR/i.test(t) ? t : 'BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//Toolbox//QR//EN\n' + t + '\nEND:VCALENDAR';
      return {
        type: 'event', label: 'Calendar event',
        fields: rows([['Title', (e.SUMMARY || [''])[0]], ['Start', icsDate((e.DTSTART || [''])[0])], ['End', icsDate((e.DTEND || [''])[0])],
          ['Location', (e.LOCATION || [''])[0]], ['Description', (e.DESCRIPTION || [''])[0]]]),
        file: { name: 'event.ics', mime: 'text/calendar', text: body.replace(/\r?\n/g, '\r\n') + '\r\n' },
        action: 'Add to calendar (.ics)'
      };
    }
    if ((m = /^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i.exec(t))) {
      return {
        type: 'geo', label: 'Location', fields: rows([['Latitude', m[1]], ['Longitude', m[2]]]),
        href: 'https://www.openstreetmap.org/?mlat=' + m[1] + '&mlon=' + m[2] + '#map=17/' + m[1] + '/' + m[2], action: 'Show on OpenStreetMap'
      };
    }
    if (/^otpauth:\/\//i.test(t)) {
      var o = /^otpauth:\/\/(totp|hotp)\/([^?]*)(?:\?(.*))?$/i.exec(t) || [];
      var op = params(o[3]);
      return {
        type: 'otp', label: 'Two-factor login setup', note: 'Scan this with an authenticator app. Keep it private: it contains the secret.',
        fields: rows([['Account', decodeParam(o[2] || '')], ['Issuer', op.issuer], ['Kind', (o[1] || '').toUpperCase()]])
      };
    }
    return { type: 'text', label: 'Text', fields: [] };
  }

  function canvasBlob(canvas) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) { if (blob) resolve(blob); else reject(new Error('Could not create the PNG.')); }, 'image/png');
    });
  }

  global.Toolbox.register({
    id: 'qr-code',
    name: 'QR code',
    title: 'QR code: create and read',
    category: 'generators',
    icon: 'qr-code',
    description: 'Make a QR code for a link, Wi-Fi or contact, or read one.',
    keywords: ['qr', 'qrcode', 'barcode', 'scan', 'read', 'decode', 'generate', 'link', 'wifi', 'vcard', 'contact', 'event', 'mailto', 'sms', 'whatsapp', 'geo', 'paste', 'create', 'wlan', 'kontakt', 'lesen', 'scannen', 'erstellen'],
    logic: { matrix: matrix, version: version, toSvg: toSvg, toPixels: toPixels, decode: decode, isLink: isLink, decodeSize: decodeSize, buildPayload: buildPayload, describePayload: describePayload, TYPES: TYPES },
    render: function (container, ui) {
      var h = ui.h;
      var store = global.Toolbox.storage;
      var opts = store.read('qr-code.options', { level: 'M', scale: 8 });
      var current = null;

      /* Create */
      var kind = typeById(opts.type || 'text');
      var values = {};
      var formSlot = h('div', { class: 'stack' });
      var payloadView = h('code', { class: 'qr-payload' });
      var typeSelect = ui.select({
        label: 'Type',
        options: TYPES.map(function (t) { return { value: t.id, label: t.label }; }),
        value: kind.id,
        onChange: function (id) { kind = typeById(id); opts.type = id; store.write('qr-code.options', opts); buildForm(); draw(); }
      });

      /* One input per field of the chosen type; values stay in memory only (Wi-Fi passwords are not stored). */
      function buildForm() {
        formSlot.textContent = '';
        var plain = [];
        kind.fields.forEach(function (f) {
          var set = function (v) { values[f.key] = v; draw(); };
          if (f.multiline) {
            var area = ui.textarea({ small: true, ariaLabel: f.label, placeholder: f.label, value: values[f.key] || '', onInput: function () { set(area.value); } });
            formSlot.appendChild(h('div', { class: 'field' }, [h('span', { class: 'field__label' }, f.label), area]));
          } else if (f.options) {
            if (values[f.key] === undefined) values[f.key] = f.options[0][0];
            plain.push(ui.select({ label: f.label, value: values[f.key], options: f.options.map(function (o) { return { value: o[0], label: o[1] }; }), onChange: set }).el);
          } else if (f.checkbox) {
            plain.push(ui.checkbox({ label: f.label, checked: !!values[f.key], onChange: set }).el);
          } else {
            var field = ui.textField({ label: f.label, type: f.type, placeholder: f.placeholder, value: values[f.key] || '', onInput: set });
            plain.push(field.el);
          }
        });
        if (plain.length) formSlot.insertBefore(ui.fieldGrid(plain), formSlot.firstChild);
      }

      function payload() {
        return buildPayload(kind.id, values);
      }
      var canvas = h('canvas', { width: '1', height: '1', 'aria-label': 'QR code preview', role: 'img' });
      var preview = h('div', { class: 'image-preview image-preview--pixel image-preview--fit' }, canvas);
      var createMsg = h('p', { class: 'muted' }, 'Fill in the fields to create a QR code.');
      var downloads = ui.toolbar([
        ui.button({ label: 'Download PNG', variant: 'accent', size: 'sm', onClick: function () {
          canvasBlob(canvas).then(function (blob) { ui.download('qr-code.png', blob); }, showCreateError);
        } }),
        ui.button({ label: 'Download SVG', size: 'sm', onClick: function () {
          ui.download('qr-code.svg', toSvg(current), 'image/svg+xml');
        } }),
        ui.button({ label: 'Copy image', size: 'sm', onClick: copyImage })
      ]);
      downloads.hidden = true;

      function showCreateError(err) {
        createMsg.textContent = err.message;
        createMsg.className = 'muted is-error';
      }

      function copyImage() {
        if (!navigator.clipboard || !global.ClipboardItem) {
          showCreateError(new Error('This browser cannot copy images. Use Download PNG.'));
          return;
        }
        navigator.clipboard.write([new global.ClipboardItem({ 'image/png': canvasBlob(canvas) })]).then(function () {
          createMsg.textContent = 'Image copied.';
          createMsg.className = 'muted';
        }, function () { showCreateError(new Error('Copy was blocked. Use Download PNG.')); });
      }

      /* A faded sample fills the preview while there is nothing to encode yet. */
      var SAMPLE = matrix('Toolbox', 'M');
      function paint(m, sample) {
        var pixels = toPixels(m, opts.scale);
        canvas.width = pixels.width;
        canvas.height = pixels.height;
        canvas.getContext('2d').putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
        preview.classList.toggle('is-sample', sample);
        return pixels;
      }

      function draw() {
        var value;
        current = null;
        payloadView.textContent = '';
        preview.classList.remove('is-sample');
        downloads.hidden = true;
        codePanel.setMeta('');
        try {
          value = payload();
        } catch (err) {
          paint(SAMPLE, true);
          showCreateError(err);
          return;
        }
        if (kind.id !== 'text') payloadView.textContent = value;
        if (!value) {
          paint(SAMPLE, true);
          createMsg.textContent = 'Fill in the fields to create your QR code.';
          createMsg.className = 'muted';
          return;
        }
        try {
          current = matrix(value, opts.level);
        } catch (err) {
          showCreateError(err);
          return;
        }
        var pixels = paint(current, false);
        downloads.hidden = false;
        createMsg.textContent = pixels.width + ' × ' + pixels.height + ' px';
        createMsg.className = 'muted';
        codePanel.setMeta('Version ' + version(current) + ', ' + current.length + ' × ' + current.length + ' modules');
      }

      function onOption(key) {
        return function (value) { opts[key] = value; store.write('qr-code.options', opts); draw(); };
      }

      var level = ui.select({
        label: 'Error correction',
        options: [{ value: 'L', label: 'Low (7%)' }, { value: 'M', label: 'Medium (15%)' }, { value: 'Q', label: 'Quartile (25%)' }, { value: 'H', label: 'High (30%)' }],
        value: opts.level,
        onChange: onOption('level')
      });
      var scale = ui.slider({ label: 'Pixels per module', min: 2, max: 20, value: opts.scale, onInput: onOption('scale') });

      var createPanel = ui.panel({
        title: 'Create', padded: true,
        body: [typeSelect.el, formSlot, payloadView,
          level.el, scale.el,
          h('p', { class: 'muted' }, 'A QR code holds about 2,900 bytes at most, so images or files do not fit. Put them online and use a Link.')]
      });
      var codePanel = ui.panel({ title: 'QR code', padded: true, body: [preview, downloads, createMsg] });

      /* Read */
      var readCanvas = h('canvas', { width: '1', height: '1', 'aria-label': 'Image that was read', role: 'img' });
      var readPreview = h('div', { class: 'image-preview image-preview--thumb', hidden: true }, readCanvas);
      var result = ui.textarea({ small: true, readonly: true, ariaLabel: 'Text in the QR code' });
      var detail = h('div', { class: 'stack' });
      var resultBar = h('div', { class: 'toolbar' });
      var readMsg = h('p', { class: 'muted' }, 'Nothing read yet.');
      result.hidden = true;
      resultBar.hidden = true;

      function showRead(message, isError) {
        readMsg.textContent = message;
        readMsg.className = 'muted' + (isError ? ' is-error' : '');
      }

      /* Type badge, parsed fields with Copy, and the action a phone would offer. */
      function showDetail(value) {
        var info = describePayload(value);
        detail.textContent = '';
        resultBar.textContent = '';
        detail.appendChild(h('div', {}, ui.badge(info.label, info.type === 'text' ? null : 'success')));
        if (info.note) detail.appendChild(h('p', { class: 'muted' }, info.note));
        if (info.fields.length) detail.appendChild(ui.keyValue(info.fields));
        resultBar.appendChild(ui.copyButton(function () { return value; }, { label: 'Copy text' }));
        if (info.href) {
          var web = /^https?:/i.test(info.href);
          resultBar.appendChild(h('a', { class: 'btn btn--secondary btn--sm', href: info.href, target: web ? '_blank' : null, rel: web ? 'noopener noreferrer' : null }, info.action));
        }
        if (info.file) {
          resultBar.appendChild(ui.button({ label: info.action, icon: 'download', size: 'sm', onClick: function () { ui.download(info.file.name, info.file.text, info.file.mime); } }));
        }
        detail.hidden = false;
      }

      function readFile(file) {
        result.hidden = true;
        resultBar.hidden = true;
        detail.hidden = true;
        showRead('Reading ' + (file.name || 'pasted image') + ' ...');
        if (!global.createImageBitmap) {
          showRead('This browser cannot read images here.', true);
          return;
        }
        global.createImageBitmap(file).then(function (bitmap) {
          var size = decodeSize(bitmap.width, bitmap.height);
          readCanvas.width = size.width;
          readCanvas.height = size.height;
          var ctx = readCanvas.getContext('2d');
          ctx.imageSmoothingEnabled = size.smooth;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, size.width, size.height);
          ctx.drawImage(bitmap, 0, 0, size.width, size.height);
          readPreview.hidden = false;
          var value = decode(ctx.getImageData(0, 0, size.width, size.height));
          if (value === null) {
            showRead('No QR code found. Try a sharper or larger screenshot with the whole code in view.', true);
            return;
          }
          result.value = value;
          result.hidden = false;
          resultBar.hidden = false;
          showDetail(value);
          showRead('Found ' + value.length + ' characters.');
        }).catch(function () {
          showRead('This file could not be opened as an image.', true);
        });
      }

      var zone = ui.dropZone({
        label: 'Drop a QR code image here',
        hint: 'or paste a screenshot with Ctrl+V / Cmd+V, or click to pick a file',
        accept: 'image/*',
        onFile: readFile,
        onError: function (message) { showRead(message, true); }
      });

      var readPanel = ui.panel({ title: 'Read', padded: true, body: [zone.el, readPreview, detail, result, resultBar, readMsg] });

      container.appendChild(h('div', { class: 'grid-3' }, [createPanel.el, codePanel.el, readPanel.el]));
      buildForm();
      draw();
      container.appendChild(h('p', { class: 'muted' }, 'QR Code is a registered trademark of DENSO WAVE INCORPORATED.'));
      return zone.destroy;
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
