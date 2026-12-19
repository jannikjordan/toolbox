/*
 * PDF pages: merge files, pick, reorder and rotate pages, split into parts. Uses pdf-lib
 * in the browser; files are read with FileReader and never uploaded.
 * Page previews come from pdf.js (src/vendor/pdfjs), rewrapped as plain scripts and loaded only when
 * this tool opens. It runs without a web worker, so it works on file://.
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

  /* Move one item of list from index from to index to (both 0-based); returns a new array. */
  function moveItem(list, from, to) {
    var out = list.slice();
    if (from < 0 || from >= out.length) return out;
    var item = out.splice(from, 1)[0];
    out.splice(Math.max(0, Math.min(to, out.length)), 0, item);
    return out;
  }

  /* Scale that fits a width x height page into a box x box square (preview canvas). */
  function fitScale(width, height, box) {
    if (!(width > 0) || !(height > 0)) return 1;
    return box / Math.max(width, height);
  }

  var THUMB_BOX = 360; // canvas pixels for the long side: sharp at about 180 CSS px on a 2x screen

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
    description: 'Combine PDFs, reorder, rotate or split their pages.',
    keywords: ['pdf pages', 'pdf', 'merge', 'combine', 'join', 'split', 'extract', 'rotate', 'pages', 'reorder', 'delete pages', 'zusammenfügen', 'teilen', 'drehen', 'seiten', 'sortieren', 'löschen'],
    logic: { parseRanges: parseRanges, paperLabel: paperLabel, normRotation: normRotation, moveItem: moveItem, fitScale: fitScale, load: load, build: build },
    render: function (container, ui) {
      var h = ui.h;
      var files = [];
      var pages = [];
      var nextId = 1;
      var busy = false;
      var alive = true;
      var thumbs = {};
      var renderQueue = Promise.resolve();
      var dragFrom = -1;

      var msg = h('p', { class: 'muted' }, 'Drop one or more PDFs to start.');
      var fileList = h('ul', { class: 'item-list' });
      var pageGrid = h('ol', { class: 'page-grid', 'aria-label': 'Pages' });
      var emptyPages = h('p', { class: 'muted' }, 'Page previews show up here.');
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

      function moveTo(from, to) {
        if (to < 0 || to >= pages.length || from === to) return;
        pages = moveItem(pages, from, to);
        draw();
        var card = pageGrid.children[to];
        if (card) card.querySelector('.page-card__thumb').focus();
      }

      /* Shown rotation: the page's own rotation plus what the user added. */
      function shownRotation(p) {
        var own = fileOf(p).doc.getPage(p.index).getRotation().angle || 0;
        return normRotation(own + p.rotate);
      }

      /*
       * One preview per page and rotation, rendered once and kept, so redraws (reorder, select) only
       * move existing canvases. Pages render one after another to keep the page responsive.
       */
      function thumbFor(p, f) {
        var rotation = shownRotation(p);
        var key = f.id + ':' + p.index + ':' + rotation;
        if (thumbs[key]) return thumbs[key];
        var box = h('span', { class: 'page-card__placeholder' }, f.view ? 'Rendering ...' : 'No preview');
        var holder = h('span', { class: 'page-card__canvas' }, box);
        thumbs[key] = holder;
        if (!f.view) return holder;
        renderQueue = renderQueue.then(function () {
          if (!alive || !f.view) return null;
          return f.view.then(function (view) {
            if (!view) throw new Error('no preview');
            return view.getPage(p.index + 1);
          }).then(function (page) {
            var base = page.getViewport({ scale: 1, rotation: rotation });
            var viewport = page.getViewport({ scale: fitScale(base.width, base.height, THUMB_BOX), rotation: rotation });
            var canvas = h('canvas', { width: Math.ceil(viewport.width), height: Math.ceil(viewport.height), 'aria-hidden': 'true' });
            return page.render({ canvas: canvas, canvasContext: canvas.getContext('2d'), viewport: viewport }).promise.then(function () {
              holder.textContent = '';
              holder.appendChild(canvas);
            });
          }).catch(function () {
            box.textContent = 'No preview';
          });
        });
        return holder;
      }

      /* Large view of the page at position i, sharp on high density screens. Arrow keys step through pages. */
      var lightbox = ui.lightbox();
      var zoomAt = -1;
      var zoomTicket = 0;
      function zoom(i) {
        if (i < 0 || i >= pages.length) return;
        zoomAt = i;
        var p = pages[i];
        var f = fileOf(p);
        var ticket = ++zoomTicket;
        var label = (files.length > 1 ? f.name + ', page ' : 'Page ') + (p.index + 1) + ' (' + (i + 1) + ' of ' + pages.length + ')';
        var nav = [
          iconBtn('Previous page', 'arrow-left', function () { zoom(zoomAt - 1); }),
          iconBtn('Next page', 'arrow-right', function () { zoom(zoomAt + 1); })
        ];
        nav[0].disabled = i === 0;
        nav[1].disabled = i === pages.length - 1;
        lightbox.show(label, h('p', { class: 'muted' }, f.view ? 'Rendering ...' : 'No preview for this file.'), nav);
        if (!f.view) return;
        var box = lightbox.body.getBoundingClientRect();
        var dpr = global.devicePixelRatio || 1;
        var rotation = shownRotation(p);
        f.view.then(function (view) {
          if (!view) throw new Error('no preview');
          return view.getPage(p.index + 1);
        }).then(function (page) {
          var base = page.getViewport({ scale: 1, rotation: rotation });
          var scale = Math.min((Math.max(200, box.width) - 40) / base.width, (Math.max(200, box.height) - 40) / base.height);
          var viewport = page.getViewport({ scale: scale * dpr, rotation: rotation });
          var canvas = h('canvas', { width: Math.ceil(viewport.width), height: Math.ceil(viewport.height), 'aria-label': label, role: 'img' });
          return page.render({ canvas: canvas, canvasContext: canvas.getContext('2d'), viewport: viewport }).promise.then(function () {
            if (ticket !== zoomTicket || !lightbox.isOpen()) return;
            lightbox.body.textContent = '';
            lightbox.body.appendChild(canvas);
          });
        }).catch(function () {
          if (ticket === zoomTicket) lightbox.body.textContent = 'No preview for this page.';
        });
      }
      lightbox.el.addEventListener('keydown', function (event) {
        if (event.key === 'ArrowLeft') { event.preventDefault(); zoom(zoomAt - 1); }
        if (event.key === 'ArrowRight') { event.preventDefault(); zoom(zoomAt + 1); }
      });

      function openView(entry, bytes) {
        entry.view = ui.openPdf(bytes).catch(function () { return null; });
      }

      function closeView(entry) {
        if (entry.view) entry.view.then(function (view) { if (view) view.loadingTask.destroy(); });
        entry.view = null;
      }

      function clearDropMarks() {
        Array.prototype.forEach.call(pageGrid.children, function (li) { li.classList.remove('is-drop-before', 'is-drop-after'); });
      }

      /* Drop position: before or after the card under the pointer, by which half it is in. */
      function dropIndex(li, i, event) {
        var rect = li.getBoundingClientRect();
        var after = event.clientX > rect.left + rect.width / 2;
        return { after: after, index: i + (after ? 1 : 0) };
      }

      function pageCard(p, i) {
        var f = fileOf(p);
        var size = f.doc.getPage(p.index).getSize();
        var turned = shownRotation(p) % 180 !== 0;
        var name = (files.length > 1 ? f.name + ', page ' : 'Page ') + (p.index + 1);
        var check = ui.checkbox({
          label: name,
          checked: p.include,
          onChange: function (v) { p.include = v; summary(); }
        });
        var thumb = h('button', {
          type: 'button', class: 'page-card__thumb', title: name + '. Click to include or leave out, drag to reorder.',
          'aria-label': name + (p.include ? ', included' : ', left out') + '. Press to toggle.',
          onClick: function () { p.include = !p.include; draw(); }
        }, thumbFor(p, f));
        var li = h('li', {
          class: 'page-card' + (p.include ? '' : ' is-off'), draggable: 'true',
          onDragstart: function (event) {
            dragFrom = i;
            li.classList.add('is-dragging');
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', String(i));
          },
          onDragend: function () { dragFrom = -1; li.classList.remove('is-dragging'); clearDropMarks(); },
          onDragover: function (event) {
            if (dragFrom < 0) return;
            event.preventDefault();
            var spot = dropIndex(li, i, event);
            clearDropMarks();
            li.classList.add(spot.after ? 'is-drop-after' : 'is-drop-before');
          },
          onDrop: function (event) {
            if (dragFrom < 0) return;
            event.preventDefault();
            var to = dropIndex(li, i, event).index;
            var from = dragFrom;
            dragFrom = -1;
            moveTo(from, to > from ? to - 1 : to);
          }
        }, [
          h('div', { class: 'page-card__frame' }, [thumb, h('span', { class: 'page-card__zoom' },
            iconBtn('Show ' + name + ' large', 'zoom-in', function () { zoom(i); }))]),
          h('div', { class: 'page-card__meta' }, [
            h('span', { class: 'muted', title: 'Position in the output' }, String(i + 1)),
            check.el
          ]),
          h('div', { class: 'page-card__meta' }, h('span', { class: 'page-card__size' },
            paperLabel(turned ? size.height : size.width, turned ? size.width : size.height) + (p.rotate ? ', turned ' + p.rotate + '°' : ''))),
          h('div', { class: 'page-card__actions' }, [
            iconBtn('Rotate left', 'rotate-ccw', function () { p.rotate = normRotation(p.rotate - 90); draw(); }),
            iconBtn('Rotate right', 'rotate-cw', function () { p.rotate = normRotation(p.rotate + 90); draw(); }),
            iconBtn('Move earlier', 'arrow-left', function () { moveTo(i, i - 1); }),
            iconBtn('Move later', 'arrow-right', function () { moveTo(i, i + 1); })
          ])
        ]);
        return li;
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
              closeView(f);
              draw();
            })
          ]));
        });
        pageGrid.textContent = '';
        pages.forEach(function (p, i) { pageGrid.appendChild(pageCard(p, i)); });
        emptyPages.hidden = pages.length > 0;
        actions.hidden = !pages.length;
        summary();
      }

      function summary() {
        var n = selected().length;
        pagePanel.setMeta(pages.length ? n + ' of ' + pages.length + ' pages selected' : '');
        Array.prototype.forEach.call(pageGrid.children, function (li, i) {
          li.classList.toggle('is-off', !pages[i].include);
        });
        if (!busy && files.length) show('Output keeps the order and rotation shown. Drag pages to reorder.');
      }

      function addFile(file) {
        busy = true;
        show('Reading ' + file.name + ' ...');
        readBytes(file).then(function (bytes) {
          return load(bytes).then(function (doc) { return { doc: doc, bytes: bytes }; });
        }).then(function (read) {
          if (!alive) return;
          var entry = { id: nextId++, name: file.name, doc: read.doc };
          openView(entry, read.bytes);
          files.push(entry);
          for (var i = 0; i < read.doc.getPageCount(); i++) pages.push({ fileId: entry.id, index: i, rotate: 0, include: true });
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
      var addInput = h('input', { type: 'file', class: 'visually-hidden', accept: 'application/pdf,.pdf', multiple: true, tabindex: '-1', 'aria-hidden': 'true' });
      addInput.addEventListener('change', function () {
        Array.prototype.forEach.call(addInput.files || [], addFile);
        addInput.value = '';
      });
      var pagePanel = ui.panel({
        title: 'Pages', padded: true, body: [emptyPages, pageGrid],
        actions: ui.toolbar([
          addInput,
          ui.button({ label: 'Add PDF', icon: 'plus', variant: 'ghost', size: 'sm', onClick: function () { addInput.click(); } }),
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
      return function () {
        alive = false;
        files.forEach(closeView);
        lightbox.destroy();
        zone.destroy();
      };
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
