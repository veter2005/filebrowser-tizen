// FileBrowser Quantum API client. Contracts taken from
// gtsteffaniak/filebrowser backend/swagger/docs/swagger.json (see docs/API.md).
// Auth: "Authorization: Bearer <token>" — either a long-lived API token
// (created in UI / POST /api/auth/token) or a JWT returned by /api/auth/login.
var Api = (function () {
  var base = '', token = '', user = {};
  var LIST_MS = 10000, LIST_RETRY_MS = 30000, LOGIN_MS = 15000;

  function qs(params) {
    var out = [];
    for (var k in params) {
      if (params[k] !== undefined && params[k] !== null && params[k] !== '') {
        out.push(encodeURIComponent(k) + '=' + encodeURIComponent(params[k]));
      }
    }
    return out.length ? '?' + out.join('&') : '';
  }

  function req(path, opts) {
    opts = opts || {};
    var headers = opts.headers || {};
    if (token && !opts.noAuth) headers['Authorization'] = 'Bearer ' + token;
    return Relay.start().then(function () {
      return fetch(Relay.page(base + path), { method: opts.method || 'GET', headers: headers, signal: opts.signal });
    }).then(function (r) {
        if (!r.ok) {
          var err = new Error('HTTP ' + r.status + ' ' + path);
          err.status = r.status;
          throw err;
        }
        if (opts.binary) return r.arrayBuffer();
        var ct = r.headers.get('content-type') || '';
        return ct.indexOf('json') >= 0 ? r.json() : r.text();
      });
  }

  // req with a time limit. retryMs: limit of the second try, 0 for a single one.
  function limited(path, opts, ms, retryMs) {
    return new Promise(function (resolve, reject) {
      var ctl = new AbortController();
      var timer = setTimeout(function () {
        ctl.abort();
        if (retryMs) resolve(limited(path, opts, retryMs, 0));
        else reject(new Error('сервер не отвечает'));
      }, ms);
      function end(fn) { return function (x) { clearTimeout(timer); fn(x); }; } // does nothing after the time is out
      req(path, { method: opts.method, headers: opts.headers, noAuth: opts.noAuth, signal: ctl.signal }).then(end(resolve), end(reject));
    });
  }

  // Media URLs are consumed by <img>/<video>/AVPlay which can't send headers,
  // so the token is passed as ?auth=.
  // Supported in backend/internal/web/auth.go; alternative: /api/resources/view-token.
  function mediaUrl(path, params) {
    params.auth = token;
    return base + path + qs(params);
  }

  return {
    configure: function (url, t) { base = (url || '').replace(/\/+$/, ''); token = t || ''; },
    getToken: function () { return token; },

    health: function () { return limited('/health', { noAuth: true }, LIST_MS, LIST_MS); },

    // POST /api/auth/login?username=..  X-Password: urlencoded password. Returns JWT string.
    login: function (username, password, otp) {
      var h = { 'X-Password': encodeURIComponent(password) };
      if (otp) h['X-Secret'] = otp;
      return limited('/api/auth/login' + qs({ username: username }), { method: 'POST', headers: h, noAuth: true }, LOGIN_MS, 0)
        .then(function (jwt) { token = String(jwt).trim(); return token; });
    },

    // GET /api/users?username=self -> user with scopes[] (scope.name = source name)
    self: function () { return limited('/api/users' + qs({ username: 'self' }), {}, LOGIN_MS, 0); },

    sources: function () {
      return this.self().then(function (u) {
        user = u;
        return (u.scopes || []).map(function (s) { return s.name; });
      });
    },

    // Preview switches from the user's profile: {image, video, audio, office, folder, ...}
    preview: function () { return user.preview || {}; },
    showHidden: function () { return !!user.showHidden; },

    // GET /api/resources?source=&path= -> FileInfo {folders[], files[], ...}
    // A connection may go silent without an error: the first try is dropped and repeated.
    list: function (source, path) {
      return limited('/api/resources' + qs({ source: source, path: path || '/' }), {}, LIST_MS, LIST_RETRY_MS);
    },

    // GET /api/tools/search?query=&scope=<source>:<path>&limit= -> SearchResult[]
    // The server rejects queries shorter than SEARCH_MIN with HTTP 400.
    SEARCH_MIN: 3,
    search: function (query, source, path, limit) {
      return req('/api/tools/search' + qs({ query: query, scope: source + ':' + (path || '/'), limit: limit }));
    },

    // Tracks inside the container: [{name, language, title, codec, embedded, index}]
    embeddedSubtitles: function (source, path) {
      return req('/api/resources' + qs({ source: source, path: path, metadata: 'true' })).then(function (f) {
        return (f.subtitles || []).filter(function (s) { return s.embedded; });
      });
    },

    // Embedded track converted to WebVTT by the server -> ArrayBuffer
    embeddedSubtitle: function (source, path, name) {
      return req('/api/media/subtitles' + qs({ source: source, path: path, name: name, embedded: 'true' }), { binary: true });
    },

    // Raw file bytes -> ArrayBuffer
    file: function (source, path, signal) {
      return req('/api/resources/download' + qs({ source: source, file: path }), { binary: true, signal: signal });
    },

    // First bytes of a file -> ArrayBuffer. Aborts if the server ignores Range:
    // otherwise the whole movie would be downloaded into memory.
    // ctl: optional AbortController of the caller.
    head: function (source, path, bytes, ctl) {
      ctl = ctl || new AbortController();
      return Relay.start().then(function () {
        return fetch(Relay.page(base + '/api/resources/download' + qs({ source: source, file: path })), {
          headers: { Authorization: 'Bearer ' + token, Range: 'bytes=0-' + (bytes - 1) }, signal: ctl.signal
        });
      }).then(function (r) {
        if (r.status !== 206) { ctl.abort(); throw new Error('HTTP ' + r.status); }
        return r.arrayBuffer();
      });
    },

    // Audio/video. Must NOT set inline=true: the server answers 403 for media.
    // /api/media/stream needs a view token, which API tokens cannot obtain,
    // so plain download (supports Range, i.e. seeking) is used for both auth types.
    playUrl: function (source, file) {
      return mediaUrl('/api/resources/download', { source: source, file: file });
    },

    // inline=true is for images and documents only, see playUrl.
    downloadUrl: function (source, file, inline) {
      return Relay.page(mediaUrl('/api/resources/download', { source: source, file: file, inline: inline ? 'true' : '' }));
    },

    // size: small (256) | large (640) | xlarge (1024) | original (HEIC/RAW rendered by server)
    previewUrl: function (source, path, size) {
      return Relay.page(mediaUrl('/api/resources/preview', { source: source, path: path, size: size || 'small' }));
    }
  };
})();
