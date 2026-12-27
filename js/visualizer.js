// Spectrum bars for the music player.
// On Samsung TVs audio goes through the hardware player and Web Audio's analyser gets
// only zeros, so the file is downloaded once more and decoded here piece by piece.
// The bars follow the playback position. MP3 and FLAC are cut at frame boundaries,
// other formats are decoded whole.
var Visualizer = (function () {
  var RATE = 22050, FFT = 2048, SEGMENT = 15, BARS = 48, LOW = 40, HIGH = 10000, RANGE_DB = 45;
  var MAX_CUT = 157286400, MAX_WHOLE = 31457280; // bytes: 150 MB in pieces, 30 MB whole
  var gen = 0, frame = 0, abort = null;
  var ctx2d, player, segments, decoded, busy;
  var bars, peaks, ref, lastTime, lastTick, clock;

  // --- Cutting a file into pieces: [{time, parts: [Uint8Array]}] ---

  function id3(b) { // size of the ID3v2 tag
    return b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33 ? 10 + (b[6] << 21 | b[7] << 14 | b[8] << 7 | b[9]) : 0;
  }

  var KBPS = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
    2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
  function mp3Frame(b, p) {
    if (b[p] !== 0xFF || (b[p + 1] & 0xE6) !== 0xE2) return null; // sync, layer III
    var v = b[p + 1] >> 3 & 3, kbps = KBPS[v === 3 ? 1 : 2][b[p + 2] >> 4], rate = [44100, 48000, 32000][b[p + 2] >> 2 & 3];
    if (v === 1 || !kbps || !rate) return null;
    rate = v === 3 ? rate : v === 2 ? rate / 2 : rate / 4;
    var samples = v === 3 ? 1152 : 576;
    return { size: Math.floor(samples / 8 * kbps * 1000 / rate) + (b[p + 2] >> 1 & 1), length: samples / rate };
  }

  function cutMp3(b) {
    var p = id3(b), time = 0, out = [], start = -1, startTime = 0, first = true;
    while (p < b.length - 4) {
      var f = mp3Frame(b, p);
      if (!f || (first && !mp3Frame(b, p + f.size))) { p++; continue; }
      if (first) {
        first = false;
        var tag = String.fromCharCode.apply(null, b.subarray(p, p + 64));
        if (/Xing|Info|VBRI/.test(tag)) { p += f.size; continue; } // service frame without sound
      }
      if (start < 0) { start = p; startTime = time; }
      p += f.size;
      time += f.length;
      if (time - startTime >= SEGMENT) { out.push({ time: startTime, parts: [b.subarray(start, p)] }); start = -1; }
    }
    if (start >= 0) out.push({ time: startTime, parts: [b.subarray(start)] });
    return out;
  }

  function crc8(b, from, to) {
    var c = 0;
    for (; from < to; from++) { c ^= b[from]; for (var k = 0; k < 8; k++) c = c & 0x80 ? (c << 1 ^ 7) & 255 : c << 1; }
    return c;
  }

  // First sample of the FLAC frame at p, or -1 when it is not a frame header.
  function flacSample(b, p, block) {
    if (b[p] !== 0xFF || (b[p + 1] & 0xFE) !== 0xF8 || b[p + 3] & 1) return -1;
    var q = p + 4, n = b[q++], extra = 0, size = b[p + 2] >> 4, rate = b[p + 2] & 15;
    if (n >= 0xC0) { while (n << extra + 1 & 0x80) extra++; n &= 0x3F >> extra; }
    while (extra--) n = n * 64 + (b[q++] & 0x3F);
    q += size === 6 ? 1 : size === 7 ? 2 : 0;
    q += rate === 12 ? 1 : rate === 13 || rate === 14 ? 2 : 0;
    if (crc8(b, p, q) !== b[q]) return -1;
    return b[p + 1] & 1 ? n : n * block; // variable block size: sample number, fixed: frame number
  }

  function cutFlac(b) {
    var p = id3(b);
    if (String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]) !== 'fLaC') return [];
    var info = p + 8, block = b[info] << 8 | b[info + 1];
    var rate = b[info + 10] << 12 | b[info + 11] << 4 | b[info + 12] >> 4;
    var total = (b[info + 13] & 15) * 4294967296 + (b[info + 14] << 24 >>> 0) + (b[info + 15] << 16 | b[info + 16] << 8 | b[info + 17]);
    var last;
    p += 4;
    do { last = b[p] & 0x80; p += 4 + (b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]); } while (!last && p < b.length);
    if (!rate || !total) return [];
    // Short header for every piece: STREAMINFO only, length and checksum unknown.
    var head = new Uint8Array(42);
    head.set([0x66, 0x4C, 0x61, 0x43, 0x80, 0, 0, 34]);
    head.set(b.subarray(info, info + 34), 8);
    head[21] &= 0xF0;
    head.fill(0, 22);
    var step = Math.floor((b.length - p) / Math.max(1, Math.round(total / rate / SEGMENT))), marks = [];
    function mark(from) { // the first frame after a position: [offset, seconds]
      for (var q = from; q < b.length - 16; q++) {
        var s = flacSample(b, q, block);
        if (s >= 0 && s <= total) return [q, s / rate];
      }
      return [b.length, total / rate];
    }
    for (var at = p; at < b.length - 16; at += step) marks.push(mark(at));
    return marks.filter(function (m) { return m[0] < b.length; }).map(function (m) {
      // Tizen 5.5 loses the last second of a piece, so pieces overlap.
      return { time: m[1], parts: [head, b.subarray(m[0], mark(m[0] + Math.floor(step * 1.2))[0])] };
    });
  }

  function cut(b, name) {
    var out = /\.mp3$/i.test(name) ? cutMp3(b) : /\.flac$/i.test(name) ? cutFlac(b) : [];
    return out.length || b.length > MAX_WHOLE ? out : [{ time: 0, parts: [b] }];
  }

  // --- Decoding ---

  function decode(segment) {
    var size = segment.parts.reduce(function (n, p) { return n + p.length; }, 0), all = new Uint8Array(size), at = 0;
    segment.parts.forEach(function (p) { all.set(p, at); at += p.length; });
    return new Promise(function (resolve, reject) {
      new OfflineAudioContext(1, 1, RATE).decodeAudioData(all.buffer, resolve, reject);
    }).then(function (audio) {
      var mono = audio.getChannelData(0);
      if (audio.numberOfChannels > 1) {
        var right = audio.getChannelData(1);
        for (var i = 0; i < mono.length; i++) mono[i] = (mono[i] + right[i]) / 2;
      }
      return mono;
    });
  }

  function indexAt(t) {
    var i = segments.length - 1;
    while (i > 0 && segments[i].time > t) i--;
    return i;
  }

  // Keeps the current and the next piece decoded.
  function prepare(i) {
    if (busy) return;
    var need = decoded[i] === undefined ? i : i + 1 < segments.length && decoded[i + 1] === undefined ? i + 1 : -1, my = gen;
    if (need < 0) return;
    busy = true;
    decode(segments[need]).catch(function () { return null; }).then(function (mono) {
      if (my !== gen) return;
      busy = false;
      for (var k in decoded) if (k < i || k > i + 1) delete decoded[k];
      decoded[need] = mono;
    });
  }

  // --- Spectrum ---

  var re = new Float32Array(FFT), im = new Float32Array(FFT), win = new Float32Array(FFT), cos = [], sin = [], rev = [];
  (function () {
    for (var i = 0; i < FFT; i++) {
      win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / FFT);
      cos[i] = Math.cos(2 * Math.PI * i / FFT);
      sin[i] = Math.sin(2 * Math.PI * i / FFT);
      for (var r = 0, n = FFT >> 1, x = i; n; n >>= 1, x >>= 1) if (x & 1) r |= n;
      rev[i] = r;
    }
  })();

  function fft() {
    for (var size = 2; size <= FFT; size *= 2) {
      var half = size / 2, step = FFT / size;
      for (var i = 0; i < FFT; i += size) for (var j = 0; j < half; j++) {
        var a = i + j, b = a + half, c = cos[j * step], s = sin[j * step];
        var tr = re[b] * c + im[b] * s, ti = im[b] * c - re[b] * s;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }

  // Loudness of every band in dB; higher bands are raised because music has less energy there.
  function bands(mono, at) {
    var out = [], from = at - FFT / 2;
    for (var i = 0; i < FFT; i++) { re[rev[i]] = (mono[from + i] || 0) * win[i]; im[i] = 0; }
    fft();
    for (var k = 0; k < BARS; k++) {
      var f1 = LOW * Math.pow(HIGH / LOW, k / BARS), f2 = LOW * Math.pow(HIGH / LOW, (k + 1) / BARS), max = 1e-9;
      var b1 = Math.round(f1 * FFT / RATE), b2 = Math.max(b1 + 1, Math.round(f2 * FFT / RATE));
      for (var b = b1; b < b2; b++) max = Math.max(max, re[b] * re[b] + im[b] * im[b]);
      out.push(10 * Math.log(max) / Math.LN10 - 20 * Math.log(FFT / 4) / Math.LN10 + 3 * Math.max(0, Math.log(f1 / 200) / Math.LN2));
    }
    return out;
  }

  // currentTime moves in steps on a TV, so it is continued by the system clock.
  function now(tick) {
    var t = player.currentTime;
    if (player.paused || t !== lastTime) { lastTime = t; lastTick = tick; }
    var next = t + Math.min(1, (tick - lastTick) / 1000);
    if (next < clock && clock - next < 0.3 && !player.paused) next = clock; // never a small step back
    return clock = next;
  }

  function draw(tick) {
    frame = requestAnimationFrame(draw);
    var t = now(tick), db = null;
    if (segments && segments.length) {
      var i = indexAt(t), mono = decoded[i];
      prepare(i);
      if (mono && !player.paused) db = bands(mono, Math.round((t - segments[i].time) * RATE));
    }
    if (db) ref = Math.max(-45, ref - 0.03, Math.max.apply(null, db)); // adapts to quiet recordings
    var w = ctx2d.canvas.width, h = ctx2d.canvas.height, cell = w / BARS, base = h - 6;
    ctx2d.clearRect(0, 0, w, h);
    for (var k = 0; k < BARS; k++) {
      var level = db ? Math.max(0, Math.min(1, (db[k] - ref + RANGE_DB) / RANGE_DB)) : 0;
      bars[k] = level > bars[k] ? bars[k] + (level - bars[k]) * 0.6 : Math.max(level, bars[k] - 0.03);
      peaks[k] = Math.max(bars[k], peaks[k] - 0.007);
      ctx2d.fillStyle = 'hsl(' + (207 + k * 1.6) + ', 90%, 58%)';
      ctx2d.fillRect(k * cell + 4, base - bars[k] * (base - 12), cell - 8, bars[k] * (base - 12) + 4);
      ctx2d.fillStyle = 'rgba(255, 255, 255, .75)';
      if (peaks[k] > 0.01) ctx2d.fillRect(k * cell + 4, base - peaks[k] * (base - 12) - 8, cell - 8, 4);
    }
  }

  function stop() {
    gen++;
    cancelAnimationFrame(frame);
    if (abort) abort.abort();
    abort = segments = null;
    decoded = {};
    busy = false;
  }

  return {
    cut: cut,
    decode: decode,
    stop: stop,
    start: function (canvas, p, item) {
      stop();
      var my = gen;
      ctx2d = canvas.getContext('2d');
      player = p;
      bars = []; peaks = [];
      for (var i = 0; i < BARS; i++) bars[i] = peaks[i] = 0;
      ref = -45; lastTime = -1; lastTick = 0; clock = 0;
      frame = requestAnimationFrame(draw);
      if (!window.OfflineAudioContext || item.size > (/\.(mp3|flac)$/i.test(item.name) ? MAX_CUT : MAX_WHOLE)) return;
      abort = new AbortController();
      Api.file(item.source, item.path, abort.signal).then(function (buf) {
        if (my === gen) segments = cut(new Uint8Array(buf), item.name);
      }).catch(function () {}); // music plays without the bars
    }
  };
})();
