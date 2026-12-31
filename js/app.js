(function () {
  // source === null means the list of sources is shown.
  var state = { sources: [], source: null, path: '/', entries: [], history: [], screen: 'connect' };
  var loading = 0, goingBack = 0, toastTimer = null, connecting = false;
  var $ = function (id) { return document.getElementById(id); };

  function registerKeys() {
    ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaRewind', 'MediaFastForward',
      'MediaTrackPrevious', 'MediaTrackNext', 'Caption'].forEach(function (k) {
      try { tizen.tvinputdevice.registerKey(k); } catch (e) {} // absent in browser / on some remotes
    });
  }

  // stay: shown until the next message or hideToast()
  function toast(text, stay) {
    clearTimeout(toastTimer);
    $('toast').textContent = text;
    $('toast').classList.remove('hidden');
    if (!stay) toastTimer = setTimeout(hideToast, 4000);
  }

  function hideToast() { clearTimeout(toastTimer); $('toast').classList.add('hidden'); }

  function show(name) {
    state.screen = name;
    $('screen-connect').classList.toggle('hidden', name !== 'connect');
    $('screen-browse').classList.toggle('hidden', name !== 'browse');
    if (name === 'connect') {
      Grid.pause();
      $('path').innerHTML = '';
      Nav.setItems(document.querySelectorAll('#screen-connect .focusable'));
    }
  }

  function connect() {
    var url = $('server-url').value.trim(), token = $('api-token').value.trim();
    var user = $('username').value.trim(), password = $('password').value;
    if (connecting) return;
    if (!url) { $('connect-status').textContent = 'Введите адрес сервера'; return; }
    if (!/^https?:\/\//i.test(url)) $('server-url').value = url = 'https://' + url;
    connecting = true;
    if (user && password) token = ''; // a saved token may have expired
    $('connect-status').textContent = 'Проверка…';
    Api.configure(url, token);
    Api.health().then(function () {
      return (!token && user) ? Api.login(user, password) : null;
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
    }).catch(function (e) {
      var expired = e.status === 401 && token;
      if (expired) $('api-token').value = '';
      $('connect-status').textContent = expired ? 'Вход больше не действует: введите имя и пароль' :
        e.status === 401 ? 'Неверное имя или пароль' : 'Ошибка: ' + e.message;
    }).then(function () { connecting = false; });
  }

  function breadcrumbs(parts) {
    var box = $('path');
    box.innerHTML = '';
    ['home'].concat(parts).forEach(function (p, i) {
      if (i) box.appendChild(icon('chevron_right'));
      if (!i) return box.appendChild(icon(p));
      var s = document.createElement('span');
      s.textContent = p;
      box.appendChild(s);
    });
    box.scrollLeft = box.scrollWidth; // the current folder is the last one
  }

  function icon(name) {
    var i = document.createElement('i');
    i.className = 'icon';
    i.textContent = name;
    return i;
  }

  // sections: [{title, items}], parts: breadcrumbs
  function render(sections, parts, focus) {
    state.entries = sections.reduce(function (all, s) { return all.concat(s.items); }, []);
    $('list-empty').classList.toggle('hidden', state.entries.length > 0);
    show('browse');
    breadcrumbs(parts);
    Grid.show(sections, focus);
  }

  function showSources(focus) {
    loading++;
    state.source = null;
    render([{ title: 'Источники', items: state.sources.map(function (s) {
      return { name: s, source: s, path: '/', isDir: true, icon: 'storage' };
    }) }], [], focus);
  }

  // Resolves to true when the folder was opened.
  function open(source, path, focus) {
    var my = ++loading;
    Grid.pause(); // thumbnails must not hold the connections the list needs
    var slow = setTimeout(function () { if (my === loading) toast('Загрузка…', true); }, 500);
    return Api.list(source, path).then(function (data) {
      clearTimeout(slow);
      if (my !== loading) return false;
      hideToast();
      var prefix = path.replace(/\/$/, '') + '/';
      function map(isDir) {
        return function (f) { return { name: f.name, type: f.type, source: source, path: prefix + f.name, isDir: isDir,
          size: f.size, modified: f.modified, hasPreview: f.hasPreview }; };
      }
      state.source = source;
      state.path = path;
      function visible(f) { return !f.hidden || Api.showHidden(); }
      render([{ title: 'Папки', items: (data.folders || []).filter(visible).map(map(true)) },
        { title: 'Файлы', items: (data.files || []).filter(visible).map(map(false)) }],
        [source].concat(path.split('/').filter(Boolean)), focus);
      return true;
    }).catch(function (e) {
      clearTimeout(slow);
      if (my !== loading) return false;
      if (state.screen === 'browse') Grid.resume();
      toast('Не удалось открыть папку: ' + (e.status ? 'HTTP ' + e.status : e.message));
      return false;
    });
  }

  function onEnter() {
    if (state.screen === 'connect') {
      if (Nav.current().tagName === 'INPUT') Nav.current().focus(); // opens the keyboard
      else connect();
      return;
    }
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
    hideToast();
    var subs = state.entries.filter(function (x) { return !x.isDir && Subtitles.isFile(x.name); });
    Grid.pause();
    Viewer.open(items, items.indexOf(e), subs, function (last) { Grid.resume(); Nav.setIndex(state.entries.indexOf(last)); });
  }

  function onBack() {
    if (state.screen === 'connect') {
      try { tizen.application.getCurrentApplication().exit(); } catch (e) {}
      return;
    }
    var prev = state.history[state.history.length - 1];
    if (goingBack && goingBack === loading) return; // pressing again must not restart the request
    if (!prev) { loading++; hideToast(); return show('connect'); }
    if (prev.source === null) { hideToast(); state.history.pop(); return showSources(prev.focus); }
    var opened = open(prev.source, prev.path, prev.focus), my = goingBack = loading;
    opened.then(function (ok) {
      if (goingBack === my) goingBack = 0;
      if (ok) state.history.pop();
    });
  }

  document.addEventListener('keydown', function (ev) {
    if (Viewer.isOpen()) {
      // a held Enter would start a track and pause it at once
      if ((ev.repeat && ev.keyCode === Keys.ENTER) || Viewer.key(ev.keyCode)) ev.preventDefault();
      return;
    }
    var inInput = document.activeElement && document.activeElement.tagName === 'INPUT';
    // Leaving a text field closes the keyboard; Back must not exit the app here.
    if (inInput && !ev.repeat && [Keys.ENTER, Keys.IME_DONE, Keys.IME_CANCEL, Keys.BACK, Keys.ESC].indexOf(ev.keyCode) >= 0) {
      document.activeElement.blur();
      ev.preventDefault();
      return;
    }
    switch (ev.keyCode) {
      case Keys.UP: Nav.move(-1); ev.preventDefault(); break;
      case Keys.DOWN: Nav.move(1); ev.preventDefault(); break;
      case Keys.LEFT: case Keys.RIGHT:
        if (!inInput) { Nav.side(ev.keyCode === Keys.LEFT ? -1 : 1); ev.preventDefault(); }
        break;
      // preventDefault: otherwise the focused button also gets a click and connects twice
      case Keys.ENTER: if (!inInput) { ev.preventDefault(); if (!ev.repeat) onEnter(); } break;
      case Keys.BACK: case Keys.ESC: if (!ev.repeat) onBack(); ev.preventDefault(); break;
      case Keys.BACKSPACE: if (!inInput) onBack(); break;
    }
  });

  window.onload = function () {
    registerKeys();
    Viewer.init();
    Relay.start();
    var s = Storage.load();
    if (s.url) { $('server-url').value = s.url; $('api-token').value = s.token || ''; }
    show('connect');
    $('btn-connect').addEventListener('click', connect);
    // A field can also be entered with a mouse or the pointer remote.
    Array.prototype.forEach.call(document.querySelectorAll('#screen-connect .focusable'), function (el, i) {
      el.addEventListener('focus', function () { if (state.screen === 'connect' && Nav.current() !== el) Nav.setIndex(i); });
    });
  };
})();
