// Photo orientation: EXIF for browsers that ignore it, plus manual rotation.
var Orientation = (function () {
  var KEY = 'fbq.rotation', MAX_SAVED = 500, HEAD_BYTES = 131072;
  // EXIF value -> clockwise turn; 2, 4, 5 and 7 are mirrored as well.
  var TURN = { 1: 0, 2: 0, 3: 180, 4: 180, 5: 270, 6: 90, 7: 90, 8: 270 };

  // Orientation (1-8) from the first bytes of a JPEG, 1 when there is none.
  function parse(buf) {
    var v = new DataView(buf), p = 2;
    try {
      if (v.getUint16(0) !== 0xFFD8) return 1;
      while (v.getUint8(p) === 0xFF) {
        var marker = v.getUint8(p + 1);
        if (marker === 0xDA) return 1; // picture data starts here
        if (marker === 0xE1 && v.getUint32(p + 4) === 0x45786966) { // "Exif"
          var t = p + 10, le = v.getUint16(t) === 0x4949;
          var dir = t + v.getUint32(t + 4, le), n = v.getUint16(dir, le);
          for (var i = 0; i < n; i++) {
            var e = dir + 2 + i * 12;
            if (v.getUint16(e, le) === 0x0112) { var o = v.getUint16(e + 8, le); return TURN[o] === undefined ? 1 : o; }
          }
          return 1;
        }
        p += 2 + v.getUint16(p + 2);
      }
    } catch (err) {} // truncated or damaged header
    return 1;
  }

  function saved() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } }
  function id(item) { return item.source + ':' + item.path; }

  return {
    // Resolves to the EXIF orientation still to be applied to the full picture.
    // Chromium 81+ applies it by itself, Tizen 5.5 and 6.0 do not.
    pending: function (item, img, ctl) {
      if (getComputedStyle(img).imageOrientation === 'from-image' || !/\.jpe?g$/i.test(item.name)) return Promise.resolve(1);
      return Api.head(item.source, item.path, HEAD_BYTES, ctl).then(parse).catch(function () { return 1; });
    },

    // Manual rotation of a file in degrees, remembered on the TV; the file is not changed.
    get: function (item) {
      var hit = saved().filter(function (r) { return r[0] === id(item); })[0];
      return hit ? hit[1] : 0;
    },
    turn: function (item, d) {
      var angle = (this.get(item) + d + 360) % 360, key = id(item);
      var list = saved().filter(function (r) { return r[0] !== key; });
      if (angle) list.push([key, angle]);
      try { localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX_SAVED))); } catch (e) {}
      return angle;
    },

    // Rotates img inside the 1920x1080 screen and fits it.
    apply: function (img, exif, angle) {
      var turn = (TURN[exif] + angle) % 360, side = turn % 180 !== 0;
      img.style.width = side ? '1080px' : '1920px';
      img.style.height = side ? '1920px' : '1080px';
      img.style.transform = 'translate(-50%, -50%) rotate(' + turn + 'deg)' + (/[2457]/.test(exif) ? ' scaleX(-1)' : '');
    }
  };
})();
