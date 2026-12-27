(function () {
  var state = { source: '', path: '/', history: [], screen: 'connect' };
  var $ = function (id) { return document.getElementById(id); };

  function registerKeys() {
    try {
      if (window.tizen && tizen.tvinputdevice) {
        ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop'].forEach(function (k) {
          try { tizen.tvinputdevice.registerKey(k); } catch (e) {}
        });
      }
    } catch (e) {}
  }

  function show(name) {
    state.screen = name;
    $('screen-connect').classList.toggle('hidden', name !== 'connect');
    $('screen-browse').classList.toggle('hidden', name !== 'browse');
    if (name === 'connect') Nav.setItems(document.querySelectorAll('#screen-connect .focusable'));
  }

  function connect() {
    var url = $('server-url').value.trim(), token = $('api-token').value.trim();
    $('connect-status').textContent = 'Проверка…';
    var user = $('username').value.trim();
    Api.configure(url, token);
    Api.health().then(function () {
      return (!token && user) ? Api.login(user, $('password').value) : null;
    }).then(function () {
      return Api.sources();
    }).then(function (sources) {
      if (!sources.length) throw new Error('у пользователя нет источников');
      state.source = sources[0]; // TODO task 7: source picker
      Storage.save({ url: url, token: Api.getToken(), source: state.source });
      open('/');
    }).catch(function (e) { $('connect-status').textContent = 'Ошибка: ' + e.message; });
  }

  function open(path, isBack) {
    Api.list(state.source, path).then(function (data) {
      if (!isBack && state.screen === 'browse') state.history.push(state.path);
      state.path = path;
      $('path').textContent = path;
      var entries = (data.folders || []).map(function (f) { f.isDir = true; return f; })
        .concat(data.files || []);
      var ul = $('file-list'); ul.innerHTML = '';
      entries.forEach(function (e) {
        var li = document.createElement('li');
        li.textContent = e.name;
        if (e.isDir) li.className = 'dir';
        li.dataset.path = (path.replace(/\/$/, '') + '/' + e.name);
        ul.appendChild(li);
      });
      show('browse');
      Nav.setItems(ul.children);
    }).catch(function (e) { alert(e.message); });
  }

  function onEnter() {
    var el = Nav.current(); if (!el) return;
    if (state.screen === 'connect') { if (el.id === 'btn-connect') connect(); else el.focus(); return; }
    if (el.classList.contains('dir')) open(el.dataset.path);
    // TODO task 8: preview/playback for files
  }

  function onBack() {
    if (state.screen === 'browse' && state.history.length) return open(state.history.pop(), true);
    if (state.screen === 'browse') return show('connect');
    try { tizen.application.getCurrentApplication().exit(); } catch (e) {}
  }

  document.addEventListener('keydown', function (ev) {
    var inInput = document.activeElement && document.activeElement.tagName === 'INPUT';
    switch (ev.keyCode) {
      case Keys.UP: Nav.move(-1); ev.preventDefault(); break;
      case Keys.DOWN: Nav.move(1); ev.preventDefault(); break;
      case Keys.ENTER: if (!inInput || state.screen !== 'connect') onEnter(); break;
      case Keys.BACK: case Keys.ESC: onBack(); ev.preventDefault(); break;
      case Keys.BACKSPACE: if (!inInput) onBack(); break;
    }
  });

  window.onload = function () {
    registerKeys();
    var s = Storage.load();
    if (s.url) { $('server-url').value = s.url; $('api-token').value = s.token || ''; state.source = s.source || ''; }
    show('connect');
    $('btn-connect').addEventListener('click', connect);
  };
})();
