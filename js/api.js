// Minimal FileBrowser Quantum API client (task 6). Auth: Bearer API token.
// TODO: verify endpoint params against /swagger/ of a real instance (task 3).
var Api = (function () {
  var base = '', token = '';
  function req(path, opts) {
    opts = opts || {};
    var headers = opts.headers || {};
    if (token) headers['Authorization'] = 'Bearer ' + token;
    return fetch(base + path, { method: opts.method || 'GET', headers: headers })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + path);
        var ct = r.headers.get('content-type') || '';
        return ct.indexOf('json') >= 0 ? r.json() : r.text();
      });
  }
  return {
    configure: function (url, t) { base = url.replace(/\/+$/, ''); token = t || ''; },
    health: function () { return req('/health'); },
    list: function (path, source) {
      var q = '?path=' + encodeURIComponent(path || '/');
      if (source) q += '&source=' + encodeURIComponent(source);
      return req('/api/resources' + q);
    },
    downloadUrl: function (path, source) {
      var q = '?files=' + encodeURIComponent(path);
      if (source) q += '&source=' + encodeURIComponent(source);
      return base + '/api/resources/download' + q;
    }
  };
})();
