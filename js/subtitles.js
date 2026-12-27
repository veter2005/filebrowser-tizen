// Subtitles: parsing (SRT, WebVTT, ASS/SSA) and rendering over the video.
// Own renderer instead of <track>: ASS is not supported by browsers and
// cross-origin <track> needs CORS.
var Subtitles = (function () {
  var FILE_EXT = /\.(srt|vtt|ass|ssa)$/i;
  var TICK_MS = 100;
  var cues = [], timer = null, shown = '';

  function stem(name) { return name.replace(/\.[^.]+$/, '').toLowerCase(); }

  // "Movie.mkv" matches "Movie.srt" and "Movie.ru.srt"
  function matches(video, sub) {
    var v = stem(video), s = stem(sub);
    return s === v || s.indexOf(v + '.') === 0;
  }

  // UTF-8, UTF-16 with BOM, otherwise windows-1251 (common for Russian .srt)
  function decode(buf) {
    var b = new Uint8Array(buf);
    if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(buf);
    if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(buf);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
    catch (e) { return new TextDecoder('windows-1251').decode(buf); }
  }

  // "1:02:03,450", "02:03.450", "0:00:01.50" -> seconds
  function time(s) {
    var p = s.trim().replace(',', '.').split(':'), t = 0;
    for (var i = 0; i < p.length; i++) t = t * 60 + parseFloat(p[i]);
    return t;
  }

  function plain(s) {
    return s.replace(/<[^>]*>/g, '').replace(/\{\\[^}]*\}/g, '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
      .replace(/&(lrm|rlm);/g, '').replace(/&amp;/g, '&').trim();
  }

  function parseText(text) { // SRT and WebVTT
    var out = [], lines = text.split('\n');
    for (var i = 0; i < lines.length; i++) {
      var m = /^\s*([\d:.,]+)\s*-->\s*([\d:.,]+)/.exec(lines[i]);
      if (!m) continue;
      var body = [];
      while (i + 1 < lines.length && lines[i + 1].trim()) body.push(lines[++i]);
      out.push({ start: time(m[1]), end: time(m[2]), text: plain(body.join('\n')) });
    }
    return out;
  }

  function parseAss(text) {
    var out = [], fields = null, events = false;
    text.split('\n').forEach(function (line) {
      if (/^\s*\[/.test(line)) { events = /^\s*\[events\]/i.test(line); return; }
      if (!events) return;
      var m = /^(Format|Dialogue):\s*(.*)$/i.exec(line);
      if (!m) return;
      if (m[1].toLowerCase() === 'format') {
        fields = m[2].split(',').map(function (f) { return f.trim().toLowerCase(); });
        return;
      }
      if (!fields) return;
      // Text is the last field and may itself contain commas.
      var p = m[2].split(','), n = fields.length - 1, body = p.slice(n).join(',');
      if (/\{[^}]*\\p[1-9]/.test(body)) return; // vector drawing, not text
      out.push({
        start: time(p[fields.indexOf('start')] || ''), end: time(p[fields.indexOf('end')] || ''),
        text: body.replace(/\{[^}]*\}/g, '').replace(/\\[Nn]/g, '\n').replace(/\\h/g, ' ').trim()
      });
    });
    return out;
  }

  function parse(text) {
    text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    return (/^\s*\[(script info|events)\]/im.test(text) ? parseAss(text) : parseText(text))
      .filter(function (c) { return c.text && c.end > c.start; })
      .sort(function (a, b) { return a.start - b.start; });
  }

  // Overlapping cues are stacked; ASS often repeats a line on several layers.
  function at(t) {
    var out = [];
    for (var i = 0; i < cues.length && cues[i].start <= t; i++) {
      if (cues[i].end > t && out.indexOf(cues[i].text) < 0) out.push(cues[i].text);
    }
    return out.join('\n');
  }

  function draw(box, text) {
    if (text === shown) return;
    shown = text;
    box.textContent = text;
    box.classList.toggle('hidden', !text);
  }

  return {
    isFile: function (name) { return FILE_EXT.test(name); },
    matches: matches,
    decode: decode,
    parse: parse,
    start: function (list, video, box) {
      this.stop(box);
      cues = list;
      timer = setInterval(function () { draw(box, at(video.currentTime)); }, TICK_MS);
    },
    stop: function (box) {
      clearInterval(timer);
      timer = null;
      cues = [];
      draw(box, '');
    }
  };
})();
