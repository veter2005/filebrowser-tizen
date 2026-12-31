// Media relay: reads ahead, see Cache, and repairs headers. The Tizen 5.5 player cannot seek when both Content-Length and
// Content-Range arrive in lower case, which is how Envoy (Cilium, Istio) sends them.
// This service runs on the TV, listens on the loopback only and repeats the server's
// answer with the usual capital letters.
// Node.js is 4.4 on Tizen 5.5: ES5 only.
var http = require('http'), https = require('https'), url = require('url'), fs = require('fs'), path = require('path');
var VERSION = 2, PORT = 28471, IDLE_MS = 10 * 60 * 1000, FORGET_MS = 90 * 1000;
var server = null, key = null, open = 0, lastUse = Date.now(), timer = null;
var agent = null;

// Node.js 4.4 does not give out its own list: there only roots.pem counts (Let's Encrypt, Google).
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

function copyHeaders(from) {
  var out = {};
  Object.keys(from).forEach(function (h) {
    if (!/^(connection|keep-alive|transfer-encoding|set-cookie)$/.test(h)) out[capital(h)] = from[h];
  });
  return out;
}

function request(method, u, headers) {
  var target = url.parse(u), secure = target.protocol === 'https:';
  headers['Accept-Encoding'] = 'identity';
  return (secure ? https : http).request({
    hostname: target.hostname, port: target.port || (secure ? 443 : 80), path: target.path,
    method: method, headers: headers, agent: secure ? httpsAgent() : false
  });
}

// --- Read-ahead cache ---
// The file is kept in memory as blocks. One upstream connection fills them ahead of the
// player's position, whether or not the player is reading, so it goes on during a pause.
var BLOCK = 512 * 1024, AHEAD_SEC = 300, BACK = 8, MIN_BLOCKS = 48, MAX_BLOCKS = 1024;
var LOW_MEMORY = 220 * 1024 * 1024, STALL_MS = 3000, RETRIES = 8;
// How long the answer to a new connection may take, by attempt: a sleeping disk needs time to
// start. Before the first answer for a file these are all the attempts there are.
var ANSWER_MS = [5000, 10000, 20000];
// With asymmetric routing a firewall sees half of the traffic and drops every connection about
// 35 s old, without an error. Once that has happened, connections are replaced earlier: usually
// a fraction of a second instead of the 4 s the watchdog needs.
var ROTATE_MS = 25000, DROPPED_MS = 30000, dropped = false;
// Data comes in pieces of 16 KB. Passing on each one takes a whole core of the TV.
var FLUSH_MS = 40, PIECE = 256 * 1024;
var cache = null; // one file at a time

function freeMemory() {
  try { return Number(/MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf8'))[1]) * 1024; }
  catch (e) { return require('os').freemem(); }
}

function Cache(u) {
  var self = this, blocks = {}, count = 0, limit = MAX_BLOCKS, readers = [], position = 0;
  var up = null, upRes = null, fill = null, fillAt = 0, fillIndex = 0, held = false, failures = 0, retry = null, dead = false;
  this.u = u; this.duration = 0; this.size = 0;
  var meta = null, waiting = [], lastData = 0, connects = 0, total = 0, stalls = 0;
  var since = 0, flush = null; // since: when the connection was opened
  // A connection that went silent without an error
  var watchdog = setInterval(function () {
    var wait = upRes ? STALL_MS : ANSWER_MS[Math.min(failures, ANSWER_MS.length - 1)];
    if (up && !held && Date.now() - lastData > wait) {
      stalls++;
      if (upRes && Date.now() - since > DROPPED_MS) dropped = true;
      broken(up);
    }
  }, 1000);

  function cur() { return Math.floor(position / BLOCK); }

  // How many blocks to keep ahead: five minutes, or as much as the memory allows.
  function ahead() {
    var want = self.duration ? Math.ceil(self.size / self.duration * AHEAD_SEC / BLOCK) : MAX_BLOCKS;
    return Math.max(4, Math.min(want, limit - BACK - 2));
  }

  function victim() {
    var c = cur(), old = -1, far = -1;
    Object.keys(blocks).forEach(function (k) {
      k = Number(k);
      if (k < c - BACK) { if (old < 0 || k < old) old = k; } else if (k > far) far = k;
    });
    return old >= 0 ? old : far;
  }

  function buffer() {
    if (count % 16 === 0 && count >= MIN_BLOCKS && count < limit && freeMemory() < LOW_MEMORY) limit = count;
    if (count >= limit) {
      var v = victim(), b = blocks[v];
      delete blocks[v];
      return b;
    }
    count++;
    return Buffer.allocUnsafe ? Buffer.allocUnsafe(BLOCK) : new Buffer(BLOCK);
  }

  function blockLength(i) { return Math.min(BLOCK, self.size - i * BLOCK); }

  // First block at or after i that is not in memory
  function missing(i) { while (blocks[i]) i++; return i; }

  function dropUp() {
    var r = up;
    up = upRes = null; held = false;
    if (fill) { fill = null; count--; }
    if (r) { r.removeAllListeners('response'); r.on('error', function () {}); r.abort(); }
  }

  function broken(r) {
    if (r !== up || dead) return;
    dropUp();
    if (++failures > (meta ? RETRIES : ANSWER_MS.length - 1)) return self.close();
    if (!meta) return connect(cur());
    retry = setTimeout(function () { retry = null; pump(); }, Math.min(5000, 250 * failures * failures));
  }

  function connect(index) {
    dropUp();
    fillIndex = index; fillAt = 0;
    since = lastData = Date.now(); connects++;
    var r = up = request('GET', u, { Range: 'bytes=' + index * BLOCK + '-' });
    r.on('error', function (e) { if (r === up && !meta) fail(502, {}, String(e.code || e.message)); broken(r); });
    r.on('response', function (res) {
      if (r !== up) return;
      var m = /^bytes (\d+)-\d+\/(\d+)$/.exec(res.headers['content-range'] || '');
      if (res.statusCode !== 206 || !m || Number(m[1]) !== index * BLOCK || (meta && Number(m[2]) !== self.size)) {
        if (meta) return broken(r);
        // An error, or a server without ranges: nothing to cache, hand the request over.
        dropUp();
        return fail(0);
      }
      if (!meta) {
        self.size = Number(m[2]);
        meta = copyHeaders(res.headers);
        delete meta['Content-Range']; delete meta['Content-Length'];
        waiting.splice(0).forEach(function (w) { w.ok(); });
      }
      upRes = res;
      res.on('data', function (d) { if (r === up) store(d); });
      res.on('end', function () { if (r === up) { if (fillIndex * BLOCK + fillAt < self.size) broken(r); else dropUp(); } });
      res.on('aborted', function () { broken(r); });
      res.on('error', function () { broken(r); });
    });
    r.end();
  }

  function store(d) {
    var from = 0, whole = false;
    failures = 0;
    lastData = Date.now(); total += d.length;
    while (from < d.length) {
      if (!fill) fill = buffer();
      var n = Math.min(blockLength(fillIndex) - fillAt, d.length - from);
      d.copy(fill, fillAt, from, from + n);
      fillAt += n; from += n;
      if (fillAt < blockLength(fillIndex)) break;
      if (blocks[fillIndex]) count--; // already had it
      blocks[fillIndex++] = fill;
      fill = null; fillAt = 0; whole = true;
    }
    if (whole) {
      feed();
      pump();
      if (upRes && !held && old()) connect(missing(fillIndex));
    } else if (!flush) flush = setTimeout(feed, FLUSH_MS);
  }

  function feed() {
    clearTimeout(flush);
    flush = null;
    readers.slice().forEach(function (r) { r.go(true); });
  }

  // Keeps the upstream connection where it is needed.
  function old() { return dropped && Date.now() - since > ROTATE_MS; }
  function pump() {
    if (dead || !meta || retry) return;
    var next = missing(cur()), end = Math.ceil(self.size / BLOCK), c = cur();
    var full = next >= end || next - c >= ahead();
    if (full) {
      if (upRes && !held) { held = true; upRes.pause(); }
      return;
    }
    if (up && !upRes) { if (fillIndex === next) return; }
    else if (up && fillIndex === next && !(held && old())) { if (held) { held = false; lastData = Date.now(); upRes.resume(); } return; }
    connect(next);
  }

  function fail(code, headers, text) {
    waiting.splice(0).forEach(function (w) { w.bad(code, headers, text); });
    self.close();
  }

  this.serve = function (req, res, bypass) {
    var m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ''), start = m ? Number(m[1]) : 0;
    if (req.headers.range && !m) return bypass();
    function begin() {
      if (res.finished || req.socket.destroyed) return;
      if (start >= self.size) { res.writeHead(416, { 'Content-Range': 'bytes */' + self.size }); return res.end(); }
      var last = m && m[2] ? Math.min(Number(m[2]), self.size - 1) : self.size - 1, h = {};
      Object.keys(meta).forEach(function (k) { h[k] = meta[k]; });
      h['Accept-Ranges'] = 'bytes';
      h['Content-Length'] = last - start + 1;
      if (m) h['Content-Range'] = 'bytes ' + start + '-' + last + '/' + self.size;
      res.writeHead(m ? 206 : 200, h);
      var at = start, busy = false;
      var pumped = -1;
      var reader = {
        at: function () { return at; },
        kill: function () { req.socket.destroy(); },
        // partial: also what has arrived of the block being filled
        go: function (partial) {
          var newest = readers[readers.length - 1] === reader;
          while (!busy && at <= last) {
            var i = Math.floor(at / BLOCK), off = at - i * BLOCK, b = blocks[i], have = b ? blockLength(i) : 0;
            if (!b && partial && fill && i === fillIndex) { b = fill; have = fillAt; }
            if (off >= have) break;
            var n = Math.min(have - off, PIECE, last - at + 1);
            // A copy: the block may be reused before the socket has sent it.
            var piece = Buffer.allocUnsafe ? Buffer.allocUnsafe(n) : new Buffer(n);
            b.copy(piece, 0, off, off + n);
            at += n;
            if (newest) position = at;
            busy = !res.write(piece);
          }
          if (at > last) { remove(); res.end(); }
        }
      };
      function remove() {
        var i = readers.indexOf(reader);
        if (i < 0) return;
        readers.splice(i, 1);
        // An older request takes over.
        if (i === readers.length && i > 0) { position = readers[i - 1].at(); pump(); }
      }
      res.on('drain', function () { busy = false; reader.go(); if (cur() !== pumped) { pumped = cur(); pump(); } });
      res.on('close', remove);
      readers.push(reader);
      position = start;
      reader.go(true);
      pump();
    }
    if (meta) return begin();
    waiting.push({ ok: begin, bad: function (code, headers, text) {
      if (!code) return bypass();
      res.writeHead(code, headers); res.end(text);
    } });
    if (!up) { position = start; connect(cur()); }
  };

  this.info = function () {
    var bytes = Math.max(0, Math.min(self.size, missing(cur()) * BLOCK) - position);
    return { v: VERSION, position: position, ahead: bytes, size: self.size, memory: count * BLOCK, limit: limit * BLOCK, free: freeMemory(), readers: readers.length, connects: connects, stalls: stalls, total: total,
      full: held || missing(cur()) * BLOCK >= self.size };
  };

  this.close = function () {
    if (dead) return;
    dead = true;
    clearTimeout(retry);
    clearTimeout(flush);
    clearInterval(watchdog);
    dropUp();
    blocks = {};
    if (cache === self) cache = null;
    readers.splice(0).forEach(function (r) { r.kill(); });
    waiting.splice(0).forEach(function (w) { w.bad(502, {}, ''); });
  };
}

// --- Requests ---

function handle(req, res) {
  var q = url.parse(req.url, true).query;
  if (!key && q.init && /^[0-9a-f]{32}$/.test(q.k)) key = q.k;
  if (!key || q.k !== key) { res.writeHead(403); return res.end(); }
  lastUse = Date.now();
  // v: 2 - knows p=1. An older process may outlive an update of the app.
  if (!q.u) {
    if (q.close && cache) cache.close();
    if (q.d && cache) cache.duration = Number(q.d) || 0;
    res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(cache ? cache.info() : { v: VERSION, node: process.version, free: freeMemory() }));
  }
  if (!/^https?:/.test(q.u)) { res.writeHead(400); return res.end(); }
  var done = false;
  open++;
  function end() { if (!done) { done = true; open--; lastUse = Date.now(); } }
  res.on('close', end);
  res.on('finish', end);
  // p: a request of the page itself (folder, photo, login); it must not replace the film in the cache.
  if (q.p || req.method !== 'GET') return direct(req, res, q.u);
  if (!cache || cache.u !== q.u) {
    if (cache) cache.close();
    cache = new Cache(q.u);
  }
  cache.serve(req, res, function () { direct(req, res, q.u); });
}

// Without the cache
function direct(req, res, u) {
  var headers = {};
  ['range', 'if-range', 'user-agent', 'accept', 'authorization', 'x-password', 'x-secret'].forEach(function (h) { if (req.headers[h]) headers[capital(h)] = req.headers[h]; });
  var up = request(req.method, u, headers);
  up.on('response', function (r) {
    res.writeHead(r.statusCode, copyHeaders(r.headers));
    r.on('aborted', function () { req.socket.destroy(); });
    r.pipe(res);
  });
  up.on('error', function (e) {
    if (res.headersSent) return req.socket.destroy();
    res.writeHead(502);
    res.end(String(e.code || e.message));
  });
  // The player drops the connection on every seek.
  res.on('close', function () { up.abort(); });
  up.end();
}

function quit() { try { tizen.application.getCurrentApplication().exit(); } catch (e) {} }

function start() {
  if (server) return;
  server = http.createServer(handle);
  server.timeout = 0; // a paused film keeps its connection
  server.on('error', quit);
  server.listen(PORT, '127.0.0.1');
  timer = setInterval(function () {
    var idle = open ? 0 : Date.now() - lastUse;
    if (cache && idle > FORGET_MS) cache.close(); // the app is gone: give the memory back
    if (idle > IDLE_MS) quit();
  }, 15000);
}

module.exports.onStart = start;
// The app's key keeps everything else on the TV out. Tizen 9+ passes no data at start, see init.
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
