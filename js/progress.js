// Where each video was stopped. Kept on the TV, for the last MAX_SAVED videos.
var Progress = (function () {
  var KEY = 'fbq.progress', MAX_SAVED = 300, MIN_SEC = 10, SAVE_MS = 5000;
  var lastSave = 0, item = null, moved = false, floor = 0;

  var cache = null;
  function all() {
    if (!cache) try { cache = JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { cache = []; }
    return cache;
  }
  function id(i) { return i.source + ':' + i.path; }

  // seconds: 0 forgets the video
  function put(i, seconds, duration) {
    var key = id(i), list = all().filter(function (r) { return r[0] !== key; });
    if (seconds) list.push([key, Math.round(seconds), Math.round(duration)]);
    cache = list.slice(-MAX_SAVED);
    try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (e) {}
  }

  return {
    // -> {time, duration} or null
    get: function (i) {
      var r = all().filter(function (x) { return x[0] === id(i); })[0];
      return r ? { time: r[1], duration: r[2] } : null;
    },
    forget: function (i) { put(i, 0); },

    watch: function (i) { item = i; moved = false; floor = 0; lastSave = Date.now(); },
    // Called on every time change; writes every few seconds, so that switching the TV off
    // loses little. force: on pause and on closing.
    update: function (player, force) {
      if (!item || !player || (!force && Date.now() - lastSave < SAVE_MS)) return;
      var t = player.currentTime, d = player.duration;
      if (!(d > 0) || !isFinite(d)) return;
      if (t >= MIN_SEC) moved = true;
      if (!moved || t < floor) return; // not started yet: keep what was saved before
      lastSave = Date.now();
      // The credits count as the end.
      put(item, t < MIN_SEC || t > d - Math.min(300, Math.max(15, d * 0.04)) ? 0 : t, d);
    },
    // A seek failed: an earlier position must not replace the saved one.
    keep: function () { var r = item && this.get(item); floor = r ? r.time : 0; },
    stop: function (player) { this.update(player, true); item = null; },
    finish: function () { if (item) put(item, 0); item = null; }
  };
})();
