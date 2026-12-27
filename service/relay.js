// Media relay for TVs with Tizen 5.5. Their player cannot seek when both Content-Length and
// Content-Range arrive in lower case, which is how Envoy (Cilium, Istio) sends them.
// This service runs on the TV, listens on the loopback only and repeats the server's
// answer with the usual capital letters. Old Node.js: ES5 only.
var http = require('http'), https = require('https'), url = require('url'), fs = require('fs'), path = require('path');
var PORT = 28471, IDLE_MS = 10 * 60 * 1000;
var server = null, key = null, open = 0, lastUse = Date.now(), timer = null;
var agent = null;

// The TV's own list is older than the Let's Encrypt root.
function httpsAgent() {
  if (!agent) agent = new https.Agent({ ca: roots(), keepAlive: false });
  return agent;
}
function roots() {
  var own = fs.readFileSync(path.join(__dirname, 'roots.pem'), 'utf8').match(/-----BEGIN[\s\S]+?-----END CERTIFICATE-----/g);
  var tls = require('tls'), system = tls.rootCertificates;
  if (!system) try { system = process.binding('natives') && process.binding('crypto').getRootCertificates(); } catch (e) {}
  return own.concat(system || []);
}

function capital(name) { return name.replace(/(^|-)([a-z])/g, function (s) { return s.toUpperCase(); }); }

function handle(req, res) {
  var q = url.parse(req.url, true).query;
  if (!key || q.k !== key) { res.writeHead(403); return res.end(); }
  lastUse = Date.now();
  if (!q.u) { res.writeHead(200, { 'Access-Control-Allow-Origin': '*' }); return res.end('relay ' + process.version); }
  var target = url.parse(q.u), secure = target.protocol === 'https:';
  if (!secure && target.protocol !== 'http:') { res.writeHead(400); return res.end(); }
  var headers = { 'Accept-Encoding': 'identity' };
  ['range', 'if-range', 'user-agent', 'accept'].forEach(function (h) { if (req.headers[h]) headers[capital(h)] = req.headers[h]; });
  var done = false;
  open++;
  function end() { if (!done) { done = true; open--; lastUse = Date.now(); } }
  var up;
  try {
    up = (secure ? https : http).request({
      hostname: target.hostname, port: target.port || (secure ? 443 : 80), path: target.path,
      method: req.method, headers: headers, agent: secure ? httpsAgent() : false
    });
  } catch (e) { end(); res.writeHead(502); return res.end(); }
  up.on('response', function (r) {
    var out = {};
    Object.keys(r.headers).forEach(function (h) {
      if (!/^(connection|keep-alive|transfer-encoding|set-cookie)$/.test(h)) out[capital(h)] = r.headers[h];
    });
    res.writeHead(r.statusCode, out);
    r.on('aborted', function () { req.socket.destroy(); });
    r.pipe(res);
  });
  up.on('error', function (e) {
    if (res.headersSent) return req.socket.destroy();
    res.writeHead(502, { 'Access-Control-Allow-Origin': '*' });
    res.end(String(e.code || e.message));
  });
  // The player drops the connection on every seek.
  res.on('close', function () { up.abort(); end(); });
  res.on('finish', end);
  up.end();
}

function quit() { try { tizen.application.getCurrentApplication().exit(); } catch (e) {} }

function start() {
  if (server) return;
  server = http.createServer(handle);
  server.timeout = 0; // a paused film keeps its connection
  server.on('error', quit);
  server.listen(PORT, '127.0.0.1');
  timer = setInterval(function () { if (!open && Date.now() - lastUse > IDLE_MS) quit(); }, 60000);
}

module.exports.onStart = start;
// Every start of the app brings a new key, so nothing else on the TV can use the relay.
module.exports.onRequest = function () {
  try {
    tizen.application.getCurrentApplication().getRequestedAppControl().appControl.data.forEach(function (d) {
      if (d.key === 'relay-key') key = d.value[0];
    });
  } catch (e) {}
  lastUse = Date.now();
  start();
};
module.exports.onExit = module.exports.onStop = function () { clearInterval(timer); if (server) server.close(); };
module.exports.setKey = function (k) { key = k; }; // for tests on a computer
