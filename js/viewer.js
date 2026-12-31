// Full-screen photo viewer and audio/video player (task 8).
// The file list is a playlist of same-kind files. Playback backends: player.js.
var Viewer = (function () {
  var IMAGE_EXT = /\.(jpe?g|png|gif|webp|bmp|svg|hei[cf]|avif|tiff?|dng|cr2|cr3|nef|arw|orf|rw2|raf)$/i;
  var NATIVE_IMAGE_EXT = /\.(jpe?g|png|gif|webp|bmp|svg)$/i;
  var VIDEO_EXT = /\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts|mts|mpe?g|wmv|flv|3gp)$/i;
  var AUDIO_EXT = /\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|wma)$/i;
  var SEEK_STEP = 10, SEEK_DELAY = 350, FLIP_DELAY = 250, OSD_MS = 4000, HEAD_BYTES = 1048576;
  var HINTS = { image: 'Вверх / вниз: поворот', video: 'Вверх: звук, субтитры, список', audio: 'Вверх / вниз: выбор трека, Enter: включить' };
  var PAUSE_NOTE = 'Звук сменится после паузы';

  var $ = function (id) { return document.getElementById(id); };
  var list = [], pos = 0, kind = '', onClose = null;
  var gen = 0; // bumped on every open/close so that late events are ignored
  var html5 = null, avplay = null, player = null; // player: backend of the current file
  var subFiles = [], tracks = [], track = null, subsOff = false; // subtitles
  var audio = [], audioIdx = null, audioPref = null, mkvAudio = [], audioChosen = false, started = false;
  var audioAgain = null; // track to switch on after the file was opened again
  var menuTab = '', menuIdx = 0; // menuTab: '' (closed) or one of TABS
  var TABS = ['audio', 'subs', 'list'];
  var asking = null, fromStart = false; // question "continue or from the start": saved position, choice
  var imageExif = 1; // EXIF orientation the shown picture still needs
  var lastTime = 0, reopened = 0; // position of the video; when it was opened again after a false end
  var cancelImage = null, flipped = 0; // stops the requests of the current photo; time of the last flip
  var seekTarget = null, seekTimer = null, osdTimer = null;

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
      if (kind === 'image' || (kind === 'video' && player && !player.paused)) $('viewer-osd').classList.add('hidden');
    }, OSD_MS);
  }

  function updateProgress() {
    var v = player;
    var t = seekTarget === null ? v.currentTime : seekTarget;
    $('viewer-time').textContent = (v.paused ? 'Пауза  ' : '') + fmt(t) + ' / ' + fmt(v.duration);
    $('viewer-bar').style.width = (v.duration > 0 && isFinite(v.duration) ? Math.min(100, t / v.duration * 100) : 0) + '%';
  }

  // How much is already loaded ahead (TV only, see relay.js)
  var aheadTimer = null;
  // A TV that gets data too slowly plays in slow motion and says nothing. Then playback stops
  // until HOLD_SEC are loaded.
  var HOLD_SEC = 25, HOLD_MS = 45000, PACE_MS = 4000, MIN_PACE = 0.9;
  var pace = null, slow = 0, holding = 0; // start of the measured period; slow periods in a row; time when stopped
  function showAhead(s) {
    var d = player ? player.duration : 0, sec = s && d > 0 && isFinite(d) ? s.ahead / s.size * d : 0;
    $('viewer-ahead').textContent = sec ? 'Запас ' + fmt(sec) : '';
    $('viewer-buffer').style.width = sec ? Math.min(100, (player.currentTime + sec) / d * 100) + '%' : 0;
  }
  function watchAhead() {
    var my = gen;
    clearTimeout(aheadTimer);
    aheadTimer = setTimeout(function () {
      Relay.status(player && player.duration).then(function (s) {
        if (my !== gen) return;
        showAhead(s);
        checkPace(s);
        watchAhead();
      });
    }, 1000);
  }

  function checkPace(s) {
    var now = Date.now(), t = player.currentTime, sec = s ? s.ahead / s.size * player.duration : 0;
    if (holding) {
      if (!s || s.full || sec >= HOLD_SEC || now - holding > HOLD_MS) return release();
      message(player.paused ? '' : 'Загрузка… ' + Math.round(sec) + ' из ' + HOLD_SEC + ' с');
      return;
    }
    if (!s || !player.running) { pace = null; return; }
    if (!pace) { pace = { at: now, t: t }; return; }
    if (now - pace.at < PACE_MS) return;
    slow = (t - pace.t) * 1000 / (now - pace.at) < MIN_PACE && sec < 2 ? slow + 1 : 0;
    pace = { at: now, t: t };
    // The first seconds after a start or a seek are always slow.
    if (slow < 2) return;
    holding = now;
    player.hold(true);
  }
  function release() {
    if (holding && player) { holding = 0; message(''); player.hold(false); }
    pace = null; slow = holding = 0;
  }

  function reset() {
    gen++;
    lastTime = 0;
    pace = null; slow = holding = 0;
    clearTimeout(aheadTimer);
    showAhead(null);
    clearTimeout(seekTimer);
    seekTarget = null;
    closeMenu();
    tracks = []; track = null;
    audio = []; audioIdx = audioAgain = null; mkvAudio = []; audioChosen = started = false;
    audioNote('');
    Subtitles.stop($('viewer-subs'));
    subStatus('');
    if (cancelImage) { cancelImage(); cancelImage = null; }
    Visualizer.stop();
    Progress.stop(player);
    asking = null;
    $('viewer-resume').classList.add('hidden');
    if (player) { player.stop(); player = null; Relay.release(); }
    document.body.classList.remove('avplay');
    $('viewer-video').removeAttribute('poster');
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
      if (menuTab) drawMenu();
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
      Subtitles.start(cues, player, box);
    }).catch(function () {
      if (my !== gen || track !== t) return;
      track = null;
      subStatus('Не удалось загрузить субтитры');
      showOsd();
      if (menuTab) drawMenu();
    });
  }

  function subStatus(text) { $('viewer-substatus').textContent = text; }

  // --- Audio tracks ---

  function loadAudioNames(item) {
    var my = gen;
    if (!/\.(mkv|webm)$/i.test(item.name)) return;
    Api.head(item.source, item.path, HEAD_BYTES).then(function (buf) {
      if (my !== gen) return;
      mkvAudio = Mkv.audioTracks(buf);
      if (started) updateAudio();
    }).catch(function () {}); // tracks are listed without names
  }

  // Called when playback starts and again when the names arrive.
  function updateAudio() {
    audio = AudioTracks.merge(player.audioTracks(), mkvAudio, list[pos].name);
    if (!audio.length) {
      audioNote(AudioTracks.silent(mkvAudio));
    } else if (audioAgain !== null) {
      // The player starts every file with its default track.
      var again = audio.filter(function (t) { return t.index === audioAgain; })[0];
      audioAgain = null;
      if (again) selectAudio(again);
    } else if (!audioChosen) {
      var best = AudioTracks.pick(audio, audioPref, audioIdx === null ? player.currentAudio() : audioIdx, mkvAudio);
      audioNote(AudioTracks.note(mkvAudio, best));
      // Samsung requires an explicit choice for files with several tracks.
      if (audio.length > 1 && best.index !== audioIdx) selectAudio(best);
    }
    if (menuTab) drawMenu();
  }

  function audioNote(text) {
    if ($('viewer-audionote').textContent === text) return;
    $('viewer-audionote').textContent = text;
    if (text) showOsd();
  }

  function selectAudio(t) {
    audioIdx = t.index;
    if (started) player.selectAudio(t.index); else audioAgain = t.index;
  }

  // --- Menu: audio and subtitles ---

  function menuItems() {
    if (menuTab === 'list') return list.map(function (item, i) {
      return { label: item.name, on: i === pos, pick: function () { if (i !== pos) jump(i); } };
    });
    if (menuTab === 'audio') return audio.map(function (t, i) {
      return { label: AudioTracks.label(t, i), on: audio.length === 1 || t.index === audioIdx,
        pick: function () { audioChosen = true; audioPref = t; audioNote(''); selectAudio(t); if (player.paused) subStatus(PAUSE_NOTE); } };
    });
    return [{ label: 'Выключены', on: !track, pick: function () { subsOff = true; selectTrack(null); } }]
      .concat(tracks.map(function (t) {
        return { label: t.label, on: t === track, pick: function () { subsOff = false; selectTrack(t); } };
      }));
  }

  function drawMenu() {
    var ul = $('viewer-menu-list'), items = menuItems();
    menuIdx = Math.max(0, Math.min(menuIdx, items.length - 1));
    ul.innerHTML = '';
    items.forEach(function (t, i) {
      var li = document.createElement('li');
      li.textContent = (t.on ? '\u2713 ' : '') + t.label;
      if (i === menuIdx) li.className = 'focused';
      ul.appendChild(li);
    });
    TABS.forEach(function (t) { $('menu-tab-' + t).classList.toggle('active', menuTab === t); });
    var empty = menuTab === 'list' ? '' : menuTab === 'subs' ? (tracks.length ? '' : 'Субтитры не найдены')
      : audio.length ? '' : AudioTracks.silent(mkvAudio) || (started && player === avplay) && 'Звуковых дорожек нет' || (player === avplay ? 'Список дорожек появится после начала воспроизведения'
        : 'Выбор звуковой дорожки работает только на телевизоре');
    $('viewer-menu-empty').textContent = empty;
    $('viewer-menu').classList.remove('hidden');
    if (ul.children[menuIdx]) ul.children[menuIdx].scrollIntoView({ block: 'nearest' });
  }

  function openMenu(tab) {
    menuTab = tab;
    menuIdx = Math.max(0, menuItems().map(function (t) { return t.on; }).indexOf(true));
    drawMenu();
  }
  function closeMenu() { menuTab = ''; $('viewer-menu').classList.add('hidden'); }

  function menuKey(code) {
    var item;
    switch (code) {
      case Keys.UP: menuIdx--; drawMenu(); return true;
      case Keys.DOWN: menuIdx++; drawMenu(); return true;
      case Keys.LEFT: openMenu(TABS[Math.max(0, TABS.indexOf(menuTab) - 1)]); return true;
      case Keys.RIGHT: openMenu(TABS[Math.min(TABS.length - 1, TABS.indexOf(menuTab) + 1)]); return true;
      case Keys.ENTER:
        item = menuItems()[menuIdx];
        closeMenu();
        if (item) item.pick();
        return true;
      case Keys.BACK: case Keys.ESC: case Keys.BACKSPACE: case Keys.CAPTION: closeMenu(); return true;
    }
    return false;
  }

  // Photos flipped past quickly are not requested at all.
  function showImage(item) {
    var now = Date.now(), fast = now - flipped < 2 * FLIP_DELAY;
    flipped = now;
    message('Загрузка…');
    if (!fast) return loadImage(item);
    var timer = setTimeout(function () { loadImage(item); }, FLIP_DELAY);
    cancelImage = function () { clearTimeout(timer); };
  }

  function loadImage(item) {
    var my = gen, native = NATIVE_IMAGE_EXT.test(item.name), full = false;
    var quick = null, loader = new Image(), ctl = new AbortController();
    // The TV has 6 connections to the server. Requests left behind take all of them,
    // and then even the folder list cannot be loaded.
    cancelImage = function () {
      ctl.abort();
      [quick, loader].forEach(function (img) {
        if (img) { img.onload = img.onerror = null; img.src = ''; }
      });
    };

    function set(src, isFull, exif) {
      if (my !== gen || (full && !isFull)) return;
      full = full || isFull;
      imageExif = exif;
      Orientation.apply($('viewer-image'), exif, Orientation.get(item));
      $('viewer-image').src = src;
      message('');
    }

    // Previews come from the server already upright, the original file may not.
    // Quick preview (max 1024 px) first, the full picture replaces it when loaded.
    if (native) {
      quick = new Image();
      var quickUrl = Api.previewUrl(item.source, item.path, 'xlarge');
      quick.onload = function () { set(quickUrl, false, 1); };
      quick.src = quickUrl;
    }
    // HEIC and RAW are converted by the server ("original" preview).
    var url = native ? Api.downloadUrl(item.source, item.path, true)
                     : Api.previewUrl(item.source, item.path, 'original');
    var exif = native ? Orientation.pending(item, $('viewer-image'), ctl) : Promise.resolve(1);
    loader.onload = function () { exif.then(function (o) { set(url, true, o); }); };
    loader.onerror = function () {
      if (my === gen && !$('viewer-image').hasAttribute('src')) message('Не удалось открыть изображение');
    };
    loader.src = url;
  }

  function rotate(d) {
    var angle = Orientation.turn(list[pos], d);
    Orientation.apply($('viewer-image'), imageExif, angle);
    showOsd();
  }

  // --- Continue from the last position ---

  function ask(item, saved) {
    asking = saved;
    fromStart = false;
    $('viewer-video').poster = Api.previewUrl(item.source, item.path, 'xlarge');
    $('resume-continue').textContent = 'Продолжить с ' + fmt(saved.time);
    $('viewer-time').textContent = fmt(saved.time) + ' / ' + fmt(saved.duration);
    $('viewer-bar').style.width = saved.time / saved.duration * 100 + '%';
    $('viewer-resume').classList.remove('hidden');
    drawAsk();
  }

  function drawAsk() {
    $('resume-continue').classList.toggle('focused', !fromStart);
    $('resume-start').classList.toggle('focused', fromStart);
  }

  function askKey(code) {
    switch (code) {
      case Keys.LEFT: case Keys.UP: fromStart = false; drawAsk(); return true;
      case Keys.RIGHT: case Keys.DOWN: fromStart = true; drawAsk(); return true;
      case Keys.ENTER: case Keys.PLAY: case Keys.PLAY_PAUSE:
        var item = list[pos], time = asking.time;
        if (fromStart) { Progress.forget(item); time = 0; }
        asking = null;
        $('viewer-resume').classList.add('hidden');
        $('viewer-video').removeAttribute('poster');
        showMedia(item, time);
        updateProgress();
        showOsd();
        return true;
      case Keys.BACK: case Keys.ESC: case Keys.BACKSPACE: case Keys.STOP: close(); return true;
      case Keys.PREV: step(-1); return true;
      case Keys.NEXT: step(1); return true;
    }
    return false;
  }

  // again: the same file after a false end; the chosen subtitles stay
  function showMedia(item, from, again) {
    message('Загрузка…');
    player = kind === 'video' && avplay || html5;
    if (player === avplay) {
      document.body.classList.add('avplay'); // the video is drawn under the page
      loadAudioNames(item);
    } else if (kind === 'video') {
      $('viewer-video').poster = Api.previewUrl(item.source, item.path, 'xlarge');
    }
    if (kind === 'video') Progress.watch(item);
    var my = gen, p = player;
    Relay.start().then(function () {
      if (my !== gen) return;
      p.load(Relay.url(Api.playUrl(item.source, item.path)));
      if (from) p.seek(from); // done before the first frame
      watchAhead();
    });
    if (again) return;
    if (kind === 'video') findTracks(item); else Visualizer.start($('viewer-bars'), player, item);
  }

  function render() {
    reset();
    var item = list[pos];
    $('viewer').className = 'kind-' + kind;
    $('viewer-title').textContent = item.name;
    $('viewer-hint').textContent = HINTS[kind];
    if (kind === 'audio') Playlist.show($('viewer-tracks'), list, pos);
    $('viewer-count').textContent = (pos + 1) + ' / ' + list.length;
    var saved = kind === 'video' && Progress.get(item);
    if (kind === 'image') showImage(item);
    else if (saved) ask(item, saved);
    else { showMedia(item); updateProgress(); }
    showOsd();
  }

  function step(d) {
    if (pos + d < 0 || pos + d >= list.length) { showOsd(); return false; }
    jump(pos + d);
    return true;
  }

  function jump(i) { pos = i; render(); }

  function toggle() { if (player.paused) player.play(); else player.pause(); }

  // Key repeat only moves the target; one request is sent after the last press.
  function seek(d) {
    var v = player;
    if (!(v.duration > 0) || !isFinite(v.duration)) return;
    var from = seekTarget === null ? v.currentTime : seekTarget;
    seekTarget = Math.max(0, Math.min(v.duration - 1, from + d));
    updateProgress();
    showOsd();
    clearTimeout(seekTimer);
    seekTimer = setTimeout(function () { release(); v.seek(seekTarget); seekTarget = null; }, SEEK_DELAY);
  }

  function close() {
    var item = list[pos], cb = onClose;
    reset();
    Playlist.hide();
    clearTimeout(osdTimer);
    $('viewer').className = 'hidden';
    screenSaver(true);
    list = []; kind = ''; onClose = null;
    if (cb) cb(item);
  }

  var ON = {
    playing: function () { message(''); if ($('viewer-substatus').textContent === PAUSE_NOTE) subStatus(''); screenSaver(false); updateProgress(); showOsd(); },
    pause: function () { Progress.update(player, true); screenSaver(true); updateProgress(); showOsd(); },
    waiting: function () { message('Загрузка…'); },
    seeked: function () { message(''); },
    time: function () { lastTime = player.currentTime; updateProgress(); Progress.update(player); },
    started: function () { started = true; updateAudio(); },
    blocked: function () { message('Нажмите Enter для воспроизведения'); showOsd(); },
    ended: function () {
      // A lost connection may look like the end of the file: go on from the same place.
      var d = player.duration, t = lastTime;
      if (kind === 'video' && t > 0 && d - t > Math.max(60, d * 0.05)) {
        if (Date.now() - reopened < 30000) return ON.error('network');
        reopened = Date.now();
        player.stop();
        audioAgain = audioIdx;
        started = false;
        return showMedia(list[pos], t, true);
      }
      Progress.finish();
      if (kind === 'video' || !step(1)) close();
    },
    seekfailed: function () { Progress.keep(); subStatus('ТВ не смог перемотать это видео'); showOsd(); },
    audioerror: function () {
      audioIdx = player.currentAudio();
      subStatus('Не удалось включить эту звуковую дорожку');
      showOsd();
    },
    error: function (type) {
      screenSaver(true);
      message(type === 'network' ? 'Ошибка сети при воспроизведении'
        : 'Не удалось воспроизвести файл: формат не поддерживается или файл недоступен');
      showOsd();
    }
  };

  function bind() {
    function emit(name, arg) { if (player) ON[name](arg); }
    html5 = Html5Player($('viewer-video'), emit);
    try { if (webapis.avplay) avplay = AvPlayer(emit); } catch (e) {} // no webapis in a desktop browser
    // The Home button hides the app: do not keep playing in background.
    document.addEventListener('visibilitychange', function () {
      if (player) { if (document.hidden) player.hide(); else Relay.start().then(function () { if (player && !document.hidden) player.show(); }); }
    });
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
      if (asking) return askKey(code);
      if (menuTab && menuKey(code)) return true;
      switch (code) {
        case Keys.BACK: case Keys.ESC: case Keys.BACKSPACE: case Keys.STOP: close(); return true;
        case Keys.LEFT: if (media) seek(-SEEK_STEP); else step(-1); return true;
        case Keys.RIGHT: if (media) seek(SEEK_STEP); else step(1); return true;
        case Keys.REWIND: if (media) seek(-SEEK_STEP); return true;
        case Keys.FORWARD: if (media) seek(SEEK_STEP); return true;
        case Keys.CAPTION: if (kind === 'video') openMenu('subs'); return true;
        case Keys.UP: if (kind === 'video') openMenu(audio.length > 1 ? 'audio' : 'subs'); else if (media) Playlist.move(-1); else rotate(90); return true;
        case Keys.PREV: step(-1); return true;
        case Keys.DOWN: if (kind === 'video') step(1); else if (media) Playlist.move(1); else rotate(-90); return true;
        case Keys.NEXT: step(1); return true;
        case Keys.ENTER:
          var chosen = kind === 'audio' ? Playlist.choose() : -1;
          if (chosen >= 0) jump(chosen); else if (media) toggle(); else showOsd();
          return true;
        case Keys.PLAY_PAUSE: if (media) toggle(); else showOsd(); return true;
        case Keys.PLAY: if (media) player.play(); return true;
        case Keys.PAUSE: if (media) player.pause(); return true;
      }
      return false;
    }
  };
})();
