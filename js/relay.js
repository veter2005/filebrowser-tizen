// Client side of service/relay.js: it reads ahead, and on Tizen 5.5 it also makes seeking work.
// In a desktop browser, and whenever the service does not answer, media is opened directly.
var Relay = (function () {
  var BASE = 'http://127.0.0.1:28471/', PING_MS = 60000;
  var needed = typeof tizen !== 'undefined';
  // Chromium 69 loses every second HTTP/2 request to Cloudflare (the connection breaks after the
  // first answer), and the page cannot switch HTTP/2 off. The service speaks HTTP/1.1.
  var oldBrowser = Number((/Chrome\/(\d+)/.exec(navigator.userAgent) || / (\d+)\.\d+\.\d+\.\d+\//.exec(navigator.userAgent) || [])[1]) < 100;
  var key = '', ready = false, pages = false, starting = null;

  // init: a service that has just started takes the key of its first caller
  function ping() {
    return fetch(BASE + '?init=1&k=' + key).then(function (r) {
      if (!r.ok) throw new Error();
      return r.json();
    }).then(function (s) { ready = true; pages = oldBrowser && s.v >= 2; }, function () { ready = pages = false; });
  }

  // Tizen 9+ reports success for launchAppControl but starts nothing; the Service class works there.
  // The module cannot be written as an import in a plain script for Chromium 69, hence the module tag.
  function startByModule(id, done) {
    window.relayStarted = done;
    var s = document.createElement('script');
    s.type = 'module';
    s.textContent = "import * as m from 'wrt:service'; window.relayService = new m.Service('" + id + "');" +
      "window.relayService.start(); window.relayStarted();";
    s.onerror = done;
    document.head.appendChild(s);
  }

  function launch() {
    return new Promise(function (resolve) {
      var id = tizen.application.getCurrentApplication().appInfo.packageId + '.Relay', tries = 0, checking = false;
      function check() {
        ping().then(function () { if (ready || ++tries > 20) resolve(); else setTimeout(check, 250); });
      }
      function started() { if (!checking) { checking = true; check(); } }
      try {
        if (Number((/Tizen (\d+)/.exec(navigator.userAgent) || [])[1]) >= 9) {
          startByModule(id, started);
          setTimeout(started, 2000);
          return;
        }
        tizen.application.launchAppControl(new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/pick',
          null, null, null, [new tizen.ApplicationControlData('relay-key', [key])]), id, started, function () { resolve(); });
      } catch (e) { resolve(); }
    });
  }

  // Kept between runs: the service may outlive the app.
  function loadKey() {
    key = localStorage.getItem('fbq.relay') || '';
    if (key) return;
    key = Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(16)), function (b) { return (b + 256).toString(16).slice(1); }).join('');
    localStorage.setItem('fbq.relay', key);
  }

  return {
    // Resolves when media can be opened; never rejects.
    start: function () {
      if (!needed) return Promise.resolve();
      if (!key) {
        loadKey();
        setInterval(function () { if (!document.hidden) ping(); }, PING_MS);
      }
      if (!starting) {
        starting = ping().then(function () { return ready ? null : launch(); }).then(function () { starting = null; });
      }
      return starting;
    },
    // Read-ahead state: {position, ahead, size, full} in bytes, or null. duration: seconds, for the five minutes.
    status: function (duration) {
      if (!ready) return Promise.resolve(null);
      return fetch(BASE + '?k=' + key + (duration > 0 ? '&d=' + Math.round(duration) : ''))
        .then(function (r) { return r.json(); }).then(function (s) { return s.size ? s : null; }, function () { return null; });
    },
    release: function () { if (ready) fetch(BASE + '?close=1&k=' + key).catch(function () {}); },
    // For requests of the page itself: folders, photos, login.
    page: function (u) { return pages ? BASE + '?p=1&k=' + key + '&u=' + encodeURIComponent(u) : u; },
    url: function (u) { return ready ? BASE + '?k=' + key + '&u=' + encodeURIComponent(u) : u; }
  };
})();
