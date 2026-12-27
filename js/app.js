(function () {
  // source === null means the list of sources is shown.
  var state = { sources: [], source: null, path: '/', entries: [], history: [], screen: 'connect' };
  var loading = 0, toastTimer = null;
  var $ = function (id) { return document.getElementById(id); };

  function registerKeys() {
    ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaRewind', 'MediaFastForward',
      'MediaTrackPrevious', 'MediaTrackNext', 'Caption'].forEach(function (k) {
      try { tizen.tvinputdevice.registerKey(k); } catch (e) {} // absent in browser / on some remotes
    });
  }

  function toast(text) {
    clearTimeout(toastTimer);
    $('toast').textContent = text;
    $('toast').classList.remove('hidden');
    toastTimer = setTimeout(function () { $('toast').classList.add('hidden'); }, 4000);
  }

  function show(name) {
    state.screen = name;
    $('screen-connect').classList.toggle('hidden', name !== 'connect');
    $('screen-browse').classList.toggle('hidden', name !== 'browse');
    if (name === 'connect') {
      $('path').textContent = '';
      Nav.setItems(document.querySelectorAll('#screen-connect .focusable'));
    }
  }

  function connect() {
    var url = $('server-url').value.trim(), token = $('api-token').value.trim();
    var user = $('username').value.trim();
    $('connect-status').textContent = 'Проверка…';
    Api.configure(url, token);
    Api.health().then(function () {
      return (!token && user) ? Api.login(user, $('password').value) : null;
    }).then(function () {
      return Api.sources();
    }).then(function (sources) {
      if (!sources.length) throw new Error('у пользователя нет источников');
      state.sources = sources;
      state.history = [];
      Storage.save({ url: url, token: Api.getToken() });
      $('connect-status').textContent = '';
      if (sources.length === 1) return open(sources[0], '/', 0);
      showSources(0);
    }).catch(function (e) { $('connect-status').textContent = 'Ошибка: ' + e.message; });
  }

  function render(entries, title, focus) {
    var ul = $('file-list');
    state.entries = entries;
    ul.innerHTML = '';
    entries.forEach(function (e) {
      var li = document.createElement('li');
      li.textContent = e.name;
      li.className = e.isDir ? 'dir' : Viewer.kindOf(e);
      ul.appendChild(li);
    });
    $('path').textContent = title;
    $('list-empty').classList.toggle('hidden', entries.length > 0);
    show('browse');
    Nav.setItems(ul.children, Math.min(focus || 0, Math.max(0, entries.length - 1)));
  }

  function showSources(focus) {
    loading++;
    state.source = null;
    render(state.sources.map(function (s) { return { name: s, source: s, path: '/', isDir: true }; }), 'Источники', focus);
  }

  // Resolves to true when the folder was opened.
  function open(source, path, focus) {
    var my = ++loading;
    return Api.list(source, path).then(function (data) {
      if (my !== loading) return false;
      var prefix = path.replace(/\/$/, '') + '/';
      function map(isDir) {
        return function (f) { return { name: f.name, type: f.type, source: source, path: prefix + f.name, isDir: isDir }; };
      }
      state.source = source;
      state.path = path;
      render((data.folders || []).map(map(true)).concat((data.files || []).map(map(false))), source + ': ' + path, focus);
      return true;
    }).catch(function (e) {
      if (my === loading) toast('Не удалось открыть папку: ' + (e.status ? 'HTTP ' + e.status : e.message));
      return false;
    });
  }

  function onEnter() {
    if (state.screen === 'connect') { if (Nav.current().id === 'btn-connect') connect(); return; }
    var e = state.entries[Nav.index()];
    if (!e) return;
    if (e.isDir) {
      var from = { source: state.source, path: state.path, focus: Nav.index() };
      open(e.source, e.path, 0).then(function (ok) { if (ok) state.history.push(from); });
      return;
    }
    var kind = Viewer.kindOf(e);
    if (!kind) return toast('Этот тип файла пока не поддерживается');
    var items = state.entries.filter(function (x) { return Viewer.kindOf(x) === kind; });
    loading++; // a folder still being loaded must not replace the list under the viewer
    $('toast').classList.add('hidden');
    var subs = state.entries.filter(function (x) { return !x.isDir && Subtitles.isFile(x.name); });
    Viewer.open(items, items.indexOf(e), subs, function (last) { Nav.setIndex(state.entries.indexOf(last)); });
  }

  function onBack() {
    if (state.screen === 'connect') {
      try { tizen.application.getCurrentApplication().exit(); } catch (e) {}
      return;
    }
    var prev = state.history[state.history.length - 1];
    if (!prev) { loading++; return show('connect'); }
    if (prev.source === null) { state.history.pop(); return showSources(prev.focus); }
    open(prev.source, prev.path, prev.focus).then(function (ok) { if (ok) state.history.pop(); });
  }

  document.addEventListener('keydown', function (ev) {
    if (Viewer.isOpen()) { if (Viewer.key(ev.keyCode)) ev.preventDefault(); return; }
    var inInput = document.activeElement && document.activeElement.tagName === 'INPUT';
    switch (ev.keyCode) {
      case Keys.UP: Nav.move(-1); ev.preventDefault(); break;
      case Keys.DOWN: Nav.move(1); ev.preventDefault(); break;
      // preventDefault: otherwise the focused button also gets a click and connects twice
      case Keys.ENTER: if (!inInput) { ev.preventDefault(); if (!ev.repeat) onEnter(); } break;
      case Keys.BACK: case Keys.ESC: onBack(); ev.preventDefault(); break;
      case Keys.BACKSPACE: if (!inInput) onBack(); break;
    }
  });

  window.onload = function () {
    registerKeys();
    Viewer.init();
    var s = Storage.load();
    if (s.url) { $('server-url').value = s.url; $('api-token').value = s.token || ''; }
    show('connect');
    $('btn-connect').addEventListener('click', connect);
  };
})();
