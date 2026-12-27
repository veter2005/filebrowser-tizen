// Full-screen photo viewer and audio/video player (task 8).
// Uses HTML5 <img>/<video>; the file list is a playlist of same-kind files.
var Viewer = (function () {
  var IMAGE_EXT = /\.(jpe?g|png|gif|webp|bmp|svg|hei[cf]|avif|tiff?|dng|cr2|cr3|nef|arw|orf|rw2|raf)$/i;
  var NATIVE_IMAGE_EXT = /\.(jpe?g|png|gif|webp|bmp|svg)$/i;
  var VIDEO_EXT = /\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts|mts|mpe?g|wmv|flv|3gp)$/i;
  var AUDIO_EXT = /\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|wma)$/i;
  var SEEK_STEP = 10, SEEK_DELAY = 350, OSD_MS = 4000;

  var $ = function (id) { return document.getElementById(id); };
  var list = [], pos = 0, kind = '', onClose = null;
  var gen = 0; // bumped on every open/close so that late events are ignored
  var subFiles = [], tracks = [], track = null, subsOff = false, menuIdx = -1; // menuIdx < 0: menu closed
  var loader = null, seekTarget = null, seekTimer = null, osdTimer = null;

  // Extension first: the server may report a generic type for some containers.
  function kindOf(entry) {
    if (entry.isDir) return '';
    if (VIDEO_EXT.test(entry.name)) return 'video';
    if (AUDIO_EXT.test(entry.name)) return 'audio';
    if (IMAGE_EXT.test(entry.name)) return 'image';
    var t = (entry.type || '').split('/')[0];
    return t === 'image' || t === 'video' || t === 'audio' ? t : '';
  }

  function fmt(sec) {
    if (!isFinite(sec) || sec < 0) return '--:--';
    sec = Math.floor(sec);
    var h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  // Throws NotSupportedError on some Tizen 6.0 TVs, must never break playback.
  function screenSaver(on) {
    try {
      var st = webapis.appcommon.AppCommonScreenSaverState;
      webapis.appcommon.setScreenSaver(on ? st.SCREEN_SAVER_ON : st.SCREEN_SAVER_OFF, function () {}, function () {});
    } catch (e) {}
  }

  function message(text) {
    $('viewer-message').textContent = text || '';
    $('viewer-message').classList.toggle('hidden', !text);
  }

  function showOsd() {
    clearTimeout(osdTimer);
    $('viewer-osd').classList.remove('hidden');
    osdTimer = setTimeout(function () {
      if (kind === 'image' || (kind === 'video' && !$('viewer-video').paused)) $('viewer-osd').classList.add('hidden');
    }, OSD_MS);
  }

  function updateProgress() {
    var v = $('viewer-video');
    var t = seekTarget === null ? v.currentTime : seekTarget;
    $('viewer-time').textContent = (v.paused ? 'Пауза  ' : '') + fmt(t) + ' / ' + fmt(v.duration);
    $('viewer-bar').style.width = (v.duration > 0 && isFinite(v.duration) ? Math.min(100, t / v.duration * 100) : 0) + '%';
  }

  // Dropping src and calling load() frees the TV's hardware decoder.
  function reset() {
    gen++;
    clearTimeout(seekTimer);
    seekTarget = null;
    closeMenu();
    tracks = []; track = null;
    Subtitles.stop($('viewer-subs'));
    subStatus('');
    if (loader) { loader.onload = loader.onerror = null; loader.src = ''; loader = null; }
    var v = $('viewer-video');
    if (v.hasAttribute('src')) { v.pause(); v.removeAttribute('src'); v.load(); }
    v.removeAttribute('poster');
    $('viewer-image').removeAttribute('src');
    message('');
  }

  // --- Subtitles ---

  function isRussian(t) { return /^(ru|rus)$/i.test(t.lang || ''); }

  // Tracks: files next to the video (matching name first), then embedded ones.
  function findTracks(item) {
    var my = gen;
    tracks = subFiles.map(function (f) {
      var lang = /\.([a-z]{2,3})\.[^.]+$/i.exec(f.name);
      return { label: f.name, lang: lang && lang[1], auto: Subtitles.matches(item.name, f.name) || list.length === 1,
        load: function () { return Api.file(f.source, f.path); } };
    }).sort(function (a, b) { return b.auto - a.auto; });
    autoSelect();
    Api.embeddedSubtitles(item.source, item.path).then(function (found) {
      if (my !== gen) return;
      found.forEach(function (s) {
        var label = [s.language, s.title || s.name].filter(Boolean).join(' · ');
        tracks.push({ label: label + ' (в файле)', lang: s.language, auto: true,
          load: function () { return Api.embeddedSubtitle(item.source, item.path, s.name); } });
      });
      if (!track) autoSelect();
      if (menuIdx >= 0) drawMenu();
    }).catch(function () {}); // the video plays without embedded tracks
  }

  function autoSelect() {
    if (subsOff) return;
    var fit = tracks.filter(function (t) { return t.auto; });
    var best = fit.filter(isRussian)[0] || fit[0];
    if (best) selectTrack(best);
  }

  function selectTrack(t) {
    var my = gen, box = $('viewer-subs');
    track = t;
    Subtitles.stop(box);
    subStatus('');
    if (!t) return;
    subStatus('Загрузка субтитров…');
    t.load().then(function (buf) {
      if (my !== gen || track !== t) return;
      var cues = Subtitles.parse(Subtitles.decode(buf));
      if (!cues.length) throw new Error('empty');
      subStatus('');
      Subtitles.start(cues, $('viewer-video'), box);
    }).catch(function () {
      if (my !== gen || track !== t) return;
      track = null;
      subStatus('Не удалось загрузить субтитры');
      showOsd();
      if (menuIdx >= 0) drawMenu();
    });
  }

  function subStatus(text) { $('viewer-substatus').textContent = text; }

  function drawMenu() {
    var ul = $('viewer-menu-list');
    ul.innerHTML = '';
    [{ label: 'Выключены' }].concat(tracks).forEach(function (t, i) {
      var li = document.createElement('li');
      li.textContent = ((i ? t === track : !track) ? '\u2713 ' : '') + t.label;
      if (i === menuIdx) li.className = 'focused';
      ul.appendChild(li);
    });
    $('viewer-menu-empty').classList.toggle('hidden', tracks.length > 0);
    $('viewer-menu').classList.remove('hidden');
    ul.children[menuIdx].scrollIntoView({ block: 'nearest' });
  }

  function openMenu() { menuIdx = track ? tracks.indexOf(track) + 1 : 0; drawMenu(); }
  function closeMenu() { menuIdx = -1; $('viewer-menu').classList.add('hidden'); }

  function menuKey(code) {
    switch (code) {
      case Keys.UP: menuIdx = Math.max(0, menuIdx - 1); drawMenu(); return true;
      case Keys.DOWN: menuIdx = Math.min(tracks.length, menuIdx + 1); drawMenu(); return true;
      case Keys.ENTER:
        subsOff = menuIdx === 0; // remembered for the next videos
        selectTrack(menuIdx ? tracks[menuIdx - 1] : null);
        closeMenu();
        return true;
      case Keys.BACK: case Keys.ESC: case Keys.BACKSPACE: case Keys.CAPTION: closeMenu(); return true;
      case Keys.LEFT: case Keys.RIGHT: return true;
    }
    return false;
  }

  function showImage(item) {
    var my = gen, native = NATIVE_IMAGE_EXT.test(item.name), full = false;
    message('Загрузка…');

    function set(src, isFull) {
      if (my !== gen || (full && !isFull)) return;
      full = full || isFull;
      $('viewer-image').src = src;
      message('');
    }

    // Quick preview (max 1024 px) first, the full picture replaces it when loaded.
    if (native) {
      var quick = new Image(), quickUrl = Api.previewUrl(item.source, item.path, 'xlarge');
      quick.onload = function () { set(quickUrl, false); };
      quick.src = quickUrl;
    }
    // HEIC and RAW are converted by the server ("original" preview).
    var url = native ? Api.downloadUrl(item.source, item.path, true)
                     : Api.previewUrl(item.source, item.path, 'original');
    loader = new Image();
    loader.onload = function () { set(url, true); };
    loader.onerror = function () {
      if (my === gen && !$('viewer-image').hasAttribute('src')) message('Не удалось открыть изображение');
    };
    loader.src = url;
  }

  function play() {
    var my = gen, p = $('viewer-video').play();
    if (p && p.catch) p.catch(function (e) {
      if (my === gen && e.name === 'NotAllowedError') { message('Нажмите Enter для воспроизведения'); showOsd(); }
    });
  }

  function showMedia(item) {
    var v = $('viewer-video');
    message('Загрузка…');
    if (kind === 'video') v.poster = Api.previewUrl(item.source, item.path, 'xlarge');
    v.src = Api.playUrl(item.source, item.path);
    play();
    if (kind === 'video') findTracks(item);
  }

  function render() {
    reset();
    var item = list[pos];
    $('viewer').className = 'kind-' + kind;
    $('viewer-title').textContent = item.name;
    $('viewer-count').textContent = (pos + 1) + ' / ' + list.length;
    if (kind === 'image') showImage(item); else { showMedia(item); updateProgress(); }
    showOsd();
  }

  function step(d) {
    if (pos + d < 0 || pos + d >= list.length) { showOsd(); return false; }
    pos += d;
    render();
    return true;
  }

  function toggle() {
    var v = $('viewer-video');
    if (v.error) return;
    if (v.paused) play(); else v.pause();
  }

  // Key repeat only moves the target; one request is sent after the last press.
  function seek(d) {
    var v = $('viewer-video');
    if (!(v.duration > 0) || !isFinite(v.duration)) return;
    var from = seekTarget === null ? v.currentTime : seekTarget;
    seekTarget = Math.max(0, Math.min(v.duration - 1, from + d));
    updateProgress();
    showOsd();
    clearTimeout(seekTimer);
    seekTimer = setTimeout(function () { v.currentTime = seekTarget; seekTarget = null; }, SEEK_DELAY);
  }

  function close() {
    var item = list[pos], cb = onClose;
    reset();
    clearTimeout(osdTimer);
    $('viewer').className = 'hidden';
    screenSaver(true);
    list = []; kind = ''; onClose = null;
    if (cb) cb(item);
  }

  function bind() {
    var v = $('viewer-video');
    function on(name, fn) {
      v.addEventListener(name, function () { if (kind && kind !== 'image' && v.hasAttribute('src')) fn(); });
    }
    on('playing', function () { message(''); screenSaver(false); updateProgress(); showOsd(); });
    on('pause', function () { screenSaver(true); updateProgress(); showOsd(); });
    on('waiting', function () { message('Загрузка…'); });
    on('seeked', function () { if (v.paused) message(''); });
    on('timeupdate', updateProgress);
    on('durationchange', updateProgress);
    on('ended', function () { if (kind === 'video' || !step(1)) close(); });
    on('error', function () {
      screenSaver(true);
      message(v.error && v.error.code === 2 ? 'Ошибка сети при воспроизведении'
        : 'Не удалось воспроизвести файл: формат не поддерживается или файл недоступен');
      showOsd();
    });
    // The Home button hides the app: do not keep playing in background.
    document.addEventListener('visibilitychange', function () { if (document.hidden && kind) v.pause(); });
  }

  return {
    kindOf: kindOf,
    init: bind,
    isOpen: function () { return !!kind; },
    // items: [{name, path, source, type}], all of the same kind;
    // subs: subtitle files of the same folder
    open: function (items, start, subs, closed) {
      list = items; subFiles = subs; pos = start; onClose = closed;
      kind = kindOf(items[start]);
      render();
    },
    // Returns true when the key was handled.
    key: function (code) {
      var media = kind !== 'image';
      if (menuIdx >= 0 && menuKey(code)) return true;
      switch (code) {
        case Keys.BACK: case Keys.ESC: case Keys.BACKSPACE: case Keys.STOP: close(); return true;
        case Keys.LEFT: if (media) seek(-SEEK_STEP); else step(-1); return true;
        case Keys.RIGHT: if (media) seek(SEEK_STEP); else step(1); return true;
        case Keys.REWIND: if (media) seek(-SEEK_STEP); return true;
        case Keys.FORWARD: if (media) seek(SEEK_STEP); return true;
        case Keys.CAPTION: if (kind === 'video') openMenu(); return true;
        case Keys.UP: if (kind === 'video') openMenu(); else step(-1); return true;
        case Keys.PREV: step(-1); return true;
        case Keys.DOWN: case Keys.NEXT: step(1); return true;
        case Keys.ENTER: case Keys.PLAY_PAUSE: if (media) toggle(); else showOsd(); return true;
        case Keys.PLAY: if (media) play(); return true;
        case Keys.PAUSE: if (media) $('viewer-video').pause(); return true;
      }
      return false;
    }
  };
})();
