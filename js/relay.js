// Client side of service/relay.js. Used only on Tizen 5.5; it also reads ahead. Elsewhere, and whenever
// the service does not answer, media is opened directly.
var Relay = (function () {
  var BASE = 'http://127.0.0.1:28471/', PING_MS = 60000;
  var needed = typeof tizen !== 'undefined' && /Tizen 5\.5/.test(navigator.userAgent);
  var key = '', ready = false, starting = null;

  function ping() {
    return fetch(BASE + '?k=' + key).then(function (r) { ready = r.ok; }, function () { ready = false; });
  }

  function launch() {
    return new Promise(function (resolve) {
      var id = tizen.application.getCurrentApplication().appInfo.packageId + '.Relay', tries = 0;
      function check() {
        ping().then(function () { if (ready || ++tries > 20) resolve(); else setTimeout(check, 250); });
      }
      try {
        tizen.application.launchAppControl(new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/pick',
          null, null, null, [new tizen.ApplicationControlData('relay-key', [key])]), id, check, function () { resolve(); });
      } catch (e) { resolve(); }
    });
  }

  return {
    // Resolves when media can be opened; never rejects.
    start: function () {
      if (!needed) return Promise.resolve();
      if (!key) {
        key = Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(16)), function (b) { return (b + 256).toString(16).slice(1); }).join('');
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
    url: function (u) { return ready ? BASE + '?k=' + key + '&u=' + encodeURIComponent(u) : u; }
  };
})();
