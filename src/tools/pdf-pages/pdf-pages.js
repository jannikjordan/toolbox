/*
 * PDF pages: merge files, pick, reorder and rotate pages, split into parts. Uses pdf-lib
 * in the browser; files are read with FileReader and never uploaded.
 * No page previews: pdf.js, the usual renderer, ships only as ES modules, which file:// blocks.
 */
(function (global) {
  'use strict';

  var PAPER = [
    { name: 'A3', w: 842, h: 1191 }, { name: 'A4', w: 595, h: 842 }, { name: 'A5', w: 420, h: 595 },
    { name: 'Letter', w: 612, h: 792 }, { name: 'Legal', w: 612, h: 1008 }
  ];

  function lib() {
    if (!global.PDFLib) throw new Error('pdf-lib (src/vendor/pdf-lib) is not loaded');
    return global.PDFLib;
  }

  /* "A4 portrait" for known paper sizes (2 pt tolerance), else the size in mm. */
  function paperLabel(width, height) {
    var portrait = height >= width;
    var short = Math.min(width, height);
    var long = Math.max(width, height);
    for (var i = 0; i < PAPER.length; i++) {
      if (Math.abs(PAPER[i].w - short) <= 2 && Math.abs(PAPER[i].h - long) <= 2) {
        return PAPER[i].name + (portrait ? ' portrait' : ' landscape');
      }
    }
    return Math.round(width * 25.4 / 72) + ' × ' + Math.round(height * 25.4 / 72) + ' mm';
  }

  function normRotation(deg) {
    return ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  }

  /*
   * "1-3, 4, 5-" into groups of 0-based positions, for count pages. Each group becomes one file.
   * An open end ("5-") runs to the last page.
   */
  function parseRanges(text, count) {
    var parts = String(text).split(/[,;]/).map(function (p) { return p.trim(); }).filter(Boolean);
    if (!parts.length) throw new Error('Enter page ranges, for example 1-3, 4-6');
    return parts.map(function (part) {
      var m = /^(\d+)\s*(?:-\s*(\d*))?$/.exec(part);
      if (!m) throw new Error('"' + part + '" is not a page or range');
      var from = Number(m[1]);
      var to = m[2] === undefined ? from : (m[2] === '' ? count : Number(m[2]));
      if (from < 1 || to > count) throw new Error('"' + part + '" is outside pages 1 to ' + count);
      if (from > to) throw new Error('"' + part + '" goes backwards');
      var group = [];
      for (var i = from; i <= to; i++) group.push(i - 1);
      return group;
    });
  }

  /* Load a PDF (ArrayBuffer or Uint8Array). Refuses encrypted files with a clear message. */
  function load(bytes) {
    return lib().PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }).then(function (doc) {
      if (doc.isEncrypted) throw new Error('is password protected or encrypted. Remove the protection first.');
      return doc;
    }, function () {
      throw new Error('is not a readable PDF.');
    });
  }

  /*
   * Build one PDF from pages [{ doc, index, rotate }], rotate being extra degrees on top of
   * the page's own rotation. Copies pages in runs per source document to keep shared resources.
   */
  function build(pages) {
    var PDFLib = lib();
    return PDFLib.PDFDocument.create().then(function (out) {
      var chain = Promise.resolve();
      var runs = [];
      pages.forEach(function (p) {
        var last = runs[runs.length - 1];
        if (last && last.doc === p.doc) last.pages.push(p);
        else runs.push({ doc: p.doc, pages: [p] });
      });
      runs.forEach(function (run) {
        chain = chain.then(function () {
          return out.copyPages(run.doc, run.pages.map(function (p) { return p.index; })).then(function (copied) {
            copied.forEach(function (page, i) {
              var own = page.getRotation().angle || 0;
              page.setRotation(PDFLib.degrees(normRotation(own + (run.pages[i].rotate || 0))));
              out.addPage(page);
            });
          });
        });
      });
      return chain.then(function () { return out.save(); });
    });
  }

  function baseName(name) {
    return String(name || 'document').replace(/\.pdf$/i, '') || 'document';
  }

  function readBytes(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(new Error('could not be read.')); };
      reader.readAsArrayBuffer(file);
    });
  }

  global.Toolbox.register({
    id: 'pdf-pages',
    name: 'Merge and split PDFs',
    title: 'Merge, split and rotate PDFs',
    category: 'files',
    icon: 'files',
    description: 'Merge PDFs, pick and reorder pages, rotate single pages, split into parts. Nothing is uploaded.',
    keywords: ['pdf pages', 'pdf', 'merge', 'combine', 'join', 'split', 'extract', 'rotate', 'pages', 'reorder', 'delete pages', 'zusammenfügen', 'teilen', 'drehen', 'seiten', 'sortieren', 'löschen'],
    logic: { parseRanges: parseRanges, paperLabel: paperLabel, normRotation: normRotation, load: load, build: build },
    render: function (container, ui) {
      var h = ui.h;
      var files = [];
      var pages = [];
      var nextId = 1;
      var busy = false;

      var msg = h('p', { class: 'muted' }, 'Drop one or more PDFs to start.');
      var fileList = h('ul', { class: 'item-list' });
      var pageList = h('ol', { class: 'item-list item-list--numbered' });
      var ranges = ui.textField({ label: 'Split into parts (page ranges)', placeholder: '1-3, 4-6, 7-' });

      function show(text, isError) {
        msg.textContent = text;
        msg.className = 'muted' + (isError ? ' is-error' : '');
      }

      function selected() {
        return pages.filter(function (p) { return p.include; });
      }

      function fileOf(page) {
        return files.filter(function (f) { return f.id === page.fileId; })[0];
      }

      function iconBtn(label, name, onClick) {
        return ui.iconButton({ label: label, icon: name, size: 'sm', onClick: onClick });
      }

      function move(i, delta) {
        var j = i + delta;
        if (j < 0 || j >= pages.length) return;
        var tmp = pages[i];
        pages[i] = pages[j];
        pages[j] = tmp;
        draw();
      }

      function draw() {
        fileList.textContent = '';
        files.forEach(function (f) {
          fileList.appendChild(h('li', { class: 'item-list__row' }, [
            ui.icon('file-text'),
            h('span', { class: 'item-list__main' }, f.name),
            h('span', { class: 'muted' }, f.doc.getPageCount() + ' pages'),
            iconBtn('Remove ' + f.name, 'trash', function () {
              files = files.filter(function (x) { return x !== f; });
              pages = pages.filter(function (p) { return p.fileId !== f.id; });
              draw();
            })
          ]));
        });
        pageList.textContent = '';
        pages.forEach(function (p, i) {
          var f = fileOf(p);
          var size = f.doc.getPage(p.index).getSize();
          var own = f.doc.getPage(p.index).getRotation().angle || 0;
          var turned = normRotation(own + p.rotate) % 180 !== 0;
          var check = ui.checkbox({
            label: (files.length > 1 ? f.name + ', page ' : 'Page ') + (p.index + 1),
            checked: p.include,
            onChange: function (v) { p.include = v; summary(); }
          });
          pageList.appendChild(h('li', { class: 'item-list__row' + (p.include ? '' : ' is-off') }, [
            h('span', { class: 'item-list__main' }, check.el),
            h('span', { class: 'muted' }, paperLabel(turned ? size.height : size.width, turned ? size.width : size.height) +
              (p.rotate ? ', turned ' + p.rotate + '°' : '')),
            iconBtn('Rotate left', 'rotate-ccw', function () { p.rotate = normRotation(p.rotate - 90); draw(); }),
            iconBtn('Rotate right', 'rotate-cw', function () { p.rotate = normRotation(p.rotate + 90); draw(); }),
            iconBtn('Move up', 'arrow-up', function () { move(i, -1); }),
            iconBtn('Move down', 'arrow-down', function () { move(i, 1); })
          ]));
        });
        actions.hidden = !pages.length;
        summary();
      }

      function summary() {
        var n = selected().length;
        pagePanel.setMeta(pages.length ? n + ' of ' + pages.length + ' pages selected' : '');
        Array.prototype.forEach.call(pageList.children, function (li, i) {
          li.classList.toggle('is-off', !pages[i].include);
        });
        if (!busy && files.length) show('Output keeps the order and rotation shown above.');
      }

      function addFile(file) {
        busy = true;
        show('Reading ' + file.name + ' ...');
        readBytes(file).then(load).then(function (doc) {
          var entry = { id: nextId++, name: file.name, doc: doc };
          files.push(entry);
          for (var i = 0; i < doc.getPageCount(); i++) pages.push({ fileId: entry.id, index: i, rotate: 0, include: true });
          busy = false;
          draw();
        }).catch(function (err) {
          busy = false;
          show(file.name + ' ' + err.message, true);
        });
      }

      function outName(suffix) {
        var name = files.length === 1 ? baseName(files[0].name) : 'merged';
        return name + suffix + '.pdf';
      }

      function asBuildPages(list) {
        return list.map(function (p) { return { doc: fileOf(p).doc, index: p.index, rotate: p.rotate }; });
      }

      function save(list, name) {
        return build(asBuildPages(list)).then(function (bytes) {
          ui.download(name, new Blob([bytes], { type: 'application/pdf' }));
        });
      }

      function run(label, task) {
        if (busy) return;
        busy = true;
        show(label + ' ...');
        task().then(function (note) {
          busy = false;
          show(note || 'Done.');
        }).catch(function (err) {
          busy = false;
          show('Could not create the PDF: ' + err.message, true);
        });
      }

      function downloadSelected() {
        var list = selected();
        if (!list.length) { show('Select at least one page.', true); return; }
        run('Building the PDF', function () {
          return save(list, outName(files.length === 1 ? '-edited' : '')).then(function () {
            return 'Saved ' + list.length + ' pages.';
          });
        });
      }

      /* Several downloads in a row; browsers may ask once to allow multiple downloads. */
      function downloadParts(groups) {
        run('Building ' + groups.length + ' files', function () {
          var chain = Promise.resolve();
          groups.forEach(function (group, i) {
            chain = chain.then(function () { return save(group, outName('-part' + (i + 1))); });
          });
          return chain.then(function () { return 'Saved ' + groups.length + ' files. If only one arrived, allow multiple downloads for this page.'; });
        });
      }

      function splitByRanges() {
        var list = selected();
        var groups;
        try {
          groups = parseRanges(ranges.value(), list.length);
        } catch (err) {
          show(err.message + ' (numbers count the selected pages in the order shown).', true);
          return;
        }
        downloadParts(groups.map(function (g) { return g.map(function (i) { return list[i]; }); }));
      }

      function splitEach() {
        var list = selected();
        if (!list.length) { show('Select at least one page.', true); return; }
        downloadParts(list.map(function (p) { return [p]; }));
      }

      function setAll(include) {
        pages.forEach(function (p) { p.include = include; });
        draw();
      }

      var zone = ui.dropZone({
        label: 'Drop PDF files here',
        hint: 'or click to pick them. Files are added in the order you drop them.',
        accept: 'application/pdf,.pdf',
        multiple: true,
        onFile: addFile,
        onError: function (m) { show(m, true); }
      });

      var actions = ui.stack([
        ui.toolbar([
          ui.button({ label: 'Download PDF', icon: 'download', variant: 'accent', onClick: downloadSelected }),
          ui.button({ label: 'One PDF per page', icon: 'scissors', onClick: splitEach })
        ]),
        h('div', { class: 'toolbar toolbar--end' }, [ranges.el, ui.button({ label: 'Split', icon: 'scissors', onClick: splitByRanges })])
      ]);
      actions.hidden = true;

      var filePanel = ui.panel({ title: 'Files', padded: true, body: [zone.el, fileList, actions, msg] });
      var pagePanel = ui.panel({
        title: 'Pages', padded: true, body: pageList,
        actions: ui.toolbar([
          ui.button({ label: 'All', variant: 'ghost', size: 'sm', onClick: function () { setAll(true); } }),
          ui.button({ label: 'None', variant: 'ghost', size: 'sm', onClick: function () { setAll(false); } }),
          ui.button({ label: 'Rotate all', icon: 'rotate-cw', variant: 'ghost', size: 'sm', onClick: function () {
            pages.forEach(function (p) { p.rotate = normRotation(p.rotate + 90); });
            draw();
          } })
        ])
      });
      container.appendChild(h('div', { class: 'grid-2 grid-2--wide-right' }, [filePanel.el, pagePanel.el]));
      draw();
      return zone.destroy;
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
