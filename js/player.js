// Two media backends with one interface:
//   Html5Player - <video>, used for audio files and in a desktop browser;
//   AvPlayer    - Samsung AVPlay, used for video on the TV (MKV, track selection).
// emit(name, arg): playing, pause, waiting, time, started, ended, error('network'|'format'), audioerror, seekfailed
function Html5Player(video, emit) {
  var active = false;
  function on(name, fn) { video.addEventListener(name, function () { if (active) fn(); }); }
  on('playing', function () { emit('playing'); });
  on('pause', function () { emit('pause'); });
  on('waiting', function () { emit('waiting'); });
  on('seeked', function () { if (video.paused) emit('seeked'); });
  on('timeupdate', function () { emit('time'); });
  on('durationchange', function () { emit('time'); });
  on('ended', function () { emit('ended'); });
  on('error', function () { emit('error', video.error && video.error.code === 2 ? 'network' : 'format'); });

  return {
    load: function (url) { active = true; video.src = url; this.play(); },
    play: function () {
      var p = video.play();
      if (p && p.catch) p.catch(function (e) { if (active && e.name === 'NotAllowedError') emit('blocked'); });
    },
    pause: function () { video.pause(); },
    seek: function (sec) { video.currentTime = sec; },
    // Dropping src and calling load() frees the TV's hardware decoder.
    stop: function () {
      if (!active) return;
      active = false;
      video.pause();
      video.removeAttribute('src');
      video.load();
    },
    hide: function () { video.pause(); },
    show: function () {},
    get paused() { return video.paused; },
    get currentTime() { return video.currentTime; },
    get duration() { return video.duration; },
    audioTracks: function () { return []; },
    currentAudio: function () { return null; },
    selectAudio: function () {}
  };
}

function AvPlayer(emit) {
  var av = webapis.avplay;
  var gen = 0; // late callbacks of a closed file are ignored
  var held = false; // stopped by the viewer to load ahead, still "playing" for the user
  var ready, want, seeking, buffering, nextSeek, nextAudio, started, time, duration;

  function clear() {
    ready = seeking = buffering = started = false;
    want = held = false;
    nextSeek = nextAudio = null;
    time = 0; duration = NaN;
  }
  clear();

  function fail(type) {
    ready = false;
    emit('error', /CONNECTION|TIMEOUT/i.test(String(type)) ? 'network' : 'format');
  }

  // Tizen 5.5 reports an unknown error for a file whose only audio is DTS, but goes
  // on playing the picture. It is a failure only if playback does not move.
  function unknownError(type) {
    var my = gen, from = time, tries = 0;
    (function check() {
      setTimeout(function () {
        if (my !== gen || time !== from) return;
        if ((!ready || !want || seeking || buffering) && ++tries < 10) return check();
        fail(type);
      }, 3000);
    })();
  }

  // Brings the player to the wanted state. No API call is allowed during a seek.
  function sync() {
    if (!ready || seeking) return;
    try {
      if (nextSeek !== null) return startSeek();
      var state = av.getState();
      if (want && !held && state !== 'PLAYING') { av.play(); emit('playing'); }
      if ((!want || held) && state === 'PLAYING') { av.pause(); if (!want) emit('pause'); }
    } catch (e) { fail(e.name); }
  }

  // Clears the "loading" message. The TV reports the end of buffering before the
  // end of a seek, so this is called from both callbacks.
  function settled() {
    if (ready && !seeking && !buffering) emit(want ? 'playing' : 'seeked');
  }

  function startSeek() {
    var my = gen, target = nextSeek;
    seeking = true;
    nextSeek = null;
    time = target;
    function done(failed) {
      if (my !== gen) return;
      seeking = false;
      if (failed) emit('seekfailed');
      emit('time');
      sync();
      settled();
    }
    av.seekTo(Math.round(target * 1000), function () { done(false); }, function () { done(true); });
  }

  // An audio track can be switched only while playing, so it waits for a time tick.
  function applyAudio() {
    if (nextAudio === null || seeking || !want) return;
    var index = nextAudio;
    nextAudio = null;
    try { av.setSelectTrack('AUDIO', index); } catch (e) { emit('audioerror'); }
  }

  function info(t) {
    var x = {};
    try { x = typeof t.extra_info === 'string' ? JSON.parse(t.extra_info) : t.extra_info || {}; } catch (e) {}
    return { index: Number(t.index), lang: x.language || '', codec: x.fourCC || '', channels: Number(x.channels) || 0 };
  }

  function audio(method) {
    try { return av[method]().filter(function (t) { return t.type === 'AUDIO' && Number(t.index) >= 0; }).map(info); }
    catch (e) { return []; }
  }

  return {
    load: function (url) {
      var my = ++gen;
      clear();
      want = true;
      function guard(fn) { return function (a) { if (my === gen) fn(a); }; }
      try {
        av.open(url);
        av.setListener({
          onbufferingstart: guard(function () { buffering = true; emit('waiting'); }),
          onbufferingcomplete: guard(function () { buffering = false; settled(); }),
          oncurrentplaytime: guard(function (ms) {
            if (seeking) return;
            time = ms / 1000;
            if (!started) { started = true; emit('started'); }
            applyAudio();
            emit('time');
          }),
          onstreamcompleted: guard(function () { emit('ended'); }),
          onerror: guard(function (type) { if (/^UNKNOWN_ERROR/.test(type)) unknownError(type); else fail(type); })
        });
        av.setDisplayRect(0, 0, 1920, 1080);
        av.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX');
        av.prepareAsync(guard(function () {
          ready = true;
          duration = av.getDuration() / 1000;
          emit('time');
          sync();
        }), guard(function (e) { fail(e && e.name || e); }));
      } catch (e) { fail(e.name); }
    },
    play: function () { want = true; if (held) emit('time'); sync(); },
    pause: function () { want = false; if (held) emit('pause'); sync(); },
    hold: function (on) { held = on; sync(); },
    // Supposed to be moving. The short stops of the TV to load a second or two count as slow playback.
    get running() { return started && want && !held && !seeking; },
    seek: function (sec) { nextSeek = sec; sync(); },
    stop: function () {
      gen++;
      clear();
      try { av.stop(); } catch (e) {}
      try { av.close(); } catch (e) {}
    },
    // The app goes to background: the decoder must be released.
    hide: function () { this.pause(); try { if (ready) av.suspend(); } catch (e) {} },
    show: function () { try { if (ready) av.restore(); } catch (e) {} },
    get paused() { return !want; },
    get currentTime() {
      if (ready && !seeking) try { return av.getCurrentTime() / 1000; } catch (e) {}
      return time;
    },
    get duration() { return duration; },
    // Valid after "started"
    audioTracks: function () { return audio('getTotalTrackInfo'); },
    currentAudio: function () { var a = audio('getCurrentStreamInfo')[0]; return a ? a.index : null; },
    selectAudio: function (index) { nextAudio = index; }
  };
}
