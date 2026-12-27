// Reads audio track names from the header of a Matroska file. AVPlay reports
// only language and codec, which is not enough to tell several dubs apart.
var Mkv = (function () {
  var SEGMENT = 0x18538067, CLUSTER = 0x1F43B675, TRACKS = 0x1654AE6B, TRACK = 0xAE;
  var TYPE = 0x83, NAME = 0x536E, LANG = 0x22B59C, LANG_BCP47 = 0x22B59D, CODEC = 0x86, AUDIO = 0xE1, CHANNELS = 0x9F, DEFAULT = 0x88;

  // Calls fn(id, start, end) for each child element; stops when fn returns false.
  function each(b, from, to, fn) {
    var p = from;
    while (p < to) {
      var len = 1, mask = 0x80, i;
      while (len <= 4 && !(b[p] & mask)) { mask >>= 1; len++; }
      if (len > 4 || p + len >= to) return;
      var id = 0;
      for (i = 0; i < len; i++) id = id * 256 + b[p + i];
      p += len;

      len = 1; mask = 0x80;
      while (len <= 8 && !(b[p] & mask)) { mask >>= 1; len++; }
      if (len > 8 || p + len > to) return;
      var size = b[p] & (mask - 1), unknown = size === mask - 1;
      for (i = 1; i < len; i++) { size = size * 256 + b[p + i]; if (b[p + i] !== 0xFF) unknown = false; }
      p += len;

      var end = unknown ? to : p + size;
      if (fn(id, p, end) === false) return;
      p = end;
    }
  }

  function uint(b, s, e) { var v = 0; while (s < e) v = v * 256 + b[s++]; return v; }
  function str(b, s, e) { return new TextDecoder('utf-8').decode(b.subarray(s, e)).replace(/\0+$/, ''); }

  function track(b, s, e) {
    var t = { type: 0, title: '', lang: 'eng', codec: '', channels: 1, isDefault: true }; // defaults from the spec
    var bcp = '';
    each(b, s, e, function (id, from, to) {
      if (id === TYPE) t.type = uint(b, from, to);
      else if (id === NAME) t.title = str(b, from, to);
      else if (id === LANG) t.lang = str(b, from, to);
      else if (id === LANG_BCP47) bcp = str(b, from, to);
      else if (id === CODEC) t.codec = str(b, from, to);
      else if (id === DEFAULT) t.isDefault = uint(b, from, to) !== 0;
      else if (id === AUDIO) each(b, from, to, function (id2, s2, e2) { if (id2 === CHANNELS) t.channels = uint(b, s2, e2); });
    });
    if (bcp) t.lang = bcp;
    return t;
  }

  return {
    // buf: first bytes of the file. Returns [] when the header is not there.
    audioTracks: function (buf) {
      var b = new Uint8Array(buf), out = [];
      each(b, 0, b.length, function (id, s, e) {
        if (id !== SEGMENT) return;
        each(b, s, Math.min(e, b.length), function (id2, s2, e2) {
          if (id2 === CLUSTER) return false;
          if (id2 !== TRACKS) return;
          if (e2 <= b.length) each(b, s2, e2, function (id3, s3, e3) {
            if (id3 !== TRACK) return;
            var t = track(b, s3, e3);
            if (t.type === 2) out.push(t);
          });
          return false;
        });
        return false;
      });
      return out;
    }
  };
})();
