// Folder contents as tiles with thumbnails, like the "icons" view of the web UI.
var Grid = (function () {
  var COLS = 7, PARALLEL = 4, LOAD_DELAY = 150, LOAD_MS = 30000, KEEP = 2500; // KEEP: px around the screen where images stay loaded
  var box = null, tiles = [], entries = [], loading = [], timer = null, paused = false;

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  // Same rules as in the web UI: the user can switch previews off by type.
  function hasPreview(entry) {
    if (!entry.hasPreview) return false;
    var p = Api.preview(), type = Icons.of(entry).type;
    var key = { directory: 'folder', ebook: 'image', document: 'office', text: 'office', '3d-model': 'models' }[type] || type;
    return p[key] !== false;
  }

  function tile(entry) {
    var icon = Icons.of(entry), t = el('div', 'tile' + (entry.isDir ? ' dir' : ''));
    var preview = el('div', 'preview');
    preview.appendChild(el('i', 'icon ' + icon.color + '-icon', icon.symbol));
    t.appendChild(preview);
    t.appendChild(el('p', 'name', entry.name));
    return t;
  }

  // Watched part of a video, updated after the player is closed.
  function mark(i) {
    var entry = entries[i], saved = Icons.of(entry).type === 'video' && Progress.get(entry);
    var bar = tiles[i].el.querySelector('.watched');
    if (bar) bar.parentNode.removeChild(bar);
    if (!saved) return;
    bar = el('div', 'watched');
    bar.appendChild(el('div', ''));
    bar.firstChild.style.width = saved.time / saved.duration * 100 + '%';
    tiles[i].el.appendChild(bar);
  }

  function drop(job) {
    clearTimeout(job.timer);
    job.img.onload = job.img.onerror = null;
    job.img.src = '';
    tiles[job.index].state = '';
  }

  function stop() {
    clearTimeout(timer);
    loading.forEach(drop);
    loading = [];
  }

  function load(i) {
    var t = tiles[i], entry = entries[i], img = new Image(), job = { index: i, img: img };
    function done(state) {
      clearTimeout(job.timer);
      loading.splice(loading.indexOf(job), 1);
      t.state = state;
      next();
    }
    t.state = 'loading';
    loading.push(job);
    img.onload = function () {
      var preview = t.el.firstChild;
      preview.appendChild(img);
      preview.appendChild(el('i', 'icon overlay', entry.isDir ? 'folder' : Icons.of(entry).type === 'video' ? 'animation' : ''));
      t.el.classList.add('has-image');
      done('loaded');
    };
    img.onerror = function () { done('error'); }; // the type icon stays
    img.src = Api.previewUrl(entry.source, entry.path, 'small');
    // A silent connection must not hold the queue forever.
    job.timer = setTimeout(function () { drop(job); done('error'); }, LOAD_MS);
  }

  function unload(t) {
    var preview = t.el.firstChild;
    while (preview.children.length > 1) preview.removeChild(preview.lastChild);
    t.el.classList.remove('has-image');
    t.state = '';
  }

  // Loads tiles on the screen first, then one screen below.
  function next() {
    if (paused) return;
    var top = box.scrollTop, h = box.clientHeight, near = [];
    tiles.forEach(function (t, i) {
      var y = t.el.offsetTop - top;
      if (t.state === 'loaded' && (y < -KEEP || y > h + KEEP)) unload(t);
      if (!t.state && t.wanted && y > -t.el.offsetHeight && y < 2 * h) near.push(i);
    });
    while (loading.length < PARALLEL && near.length) load(near.shift());
  }

  function refresh() {
    clearTimeout(timer);
    timer = setTimeout(function () {
      // Tiles scrolled away must not hold the queue.
      var top = box.scrollTop, h = box.clientHeight;
      loading = loading.filter(function (job) {
        var y = tiles[job.index].el.offsetTop - top;
        if (y > -h && y < 2 * h) return true;
        drop(job);
        return false;
      });
      next();
    }, LOAD_DELAY);
  }

  function size(n) {
    var units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'], u = 0;
    while (n >= 1024 && u < units.length - 1) { n /= 1024; u++; }
    return (u && n < 10 ? n.toFixed(1).replace('.', ',') : Math.round(n)) + ' ' + units[u];
  }

  // Bottom line: full name, size and date of the focused item.
  function status(i) {
    var e = entries[i], info = [];
    if (e && e.size !== undefined) info.push(size(e.size));
    if (e && e.modified) info.push(e.modified.slice(0, 10).split('-').reverse().join('.'));
    if (e) info.push((i + 1) + ' / ' + entries.length);
    document.getElementById('status-name').textContent = e ? e.name : '';
    document.getElementById('status-info').textContent = info.join('   ');
  }

  function onFocus(i) {
    var t = tiles[i].el, top = t.offsetTop, bottom = top + t.offsetHeight + 16;
    if (tiles[i].firstRow) top -= 80; // keep the section title visible
    if (top - 16 < box.scrollTop) box.scrollTop = Math.max(0, top - 16);
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
    status(i);
    refresh();
  }

  return {
    // sections: [{title, items: [entry]}]; focus: index in the joined list
    show: function (sections, focus) {
      stop();
      paused = false;
      box = document.getElementById('file-list');
      box.innerHTML = '';
      box.scrollTop = 0;
      tiles = []; entries = [];
      sections = sections.filter(function (s) { return s.items.length; });
      sections.forEach(function (s) {
        box.appendChild(el('h2', '', s.title));
        var g = el('div', 'tiles');
        s.items.forEach(function (entry, i) {
          var t = tile(entry);
          g.appendChild(t);
          tiles.push({ el: t, state: '', wanted: hasPreview(entry), firstRow: i < COLS });
          entries.push(entry);
        });
        box.appendChild(g);
      });
      entries.forEach(function (e, i) { mark(i); });
      status(-1);
      Nav.setItems(tiles.map(function (t) { return t.el; }), Math.max(0, Math.min(focus || 0, tiles.length - 1)),
        { cols: COLS, groups: sections.map(function (s) { return s.items.length; }), onFocus: onFocus });
    },
    // Thumbnails must not compete with a video for bandwidth.
    pause: function () { paused = true; stop(); },
    resume: function () { paused = false; entries.forEach(function (e, i) { mark(i); }); refresh(); }
  };
})();
