// Audio track list: labels, matching with MKV names, automatic choice.
var AudioTracks = (function () {
  // Samsung TVs report both AAC and MP3 as "audio/mpeg" ("mpeg" on Tizen 5.5).
  var AMBIGUOUS = /^(audio\/)?mpeg$/i, MP4 = /\.(mp4|m4v|mov|3gp)$/i;
  var CODECS = [[AMBIGUOUS, 'AAC/MP3'], [/e-?ac-?3|ec-?3|dd\+|ddp/i, 'E-AC3'], [/ac-?3/i, 'AC3'], [/true-?hd|mlp/i, 'TrueHD'], [/dts|dca/i, 'DTS'],
    [/aac|mp4a/i, 'AAC'], [/flac/i, 'FLAC'], [/opus/i, 'Opus'], [/vorbis/i, 'Vorbis'], [/mp3|mpeg/i, 'MP3'], [/pcm/i, 'PCM']];
  var LANGS = { ru: 'Русский', rus: 'Русский', en: 'Английский', eng: 'Английский', uk: 'Украинский', ukr: 'Украинский',
    be: 'Белорусский', bel: 'Белорусский', ja: 'Японский', jpn: 'Японский', de: 'Немецкий', ger: 'Немецкий', deu: 'Немецкий',
    fr: 'Французский', fre: 'Французский', fra: 'Французский', es: 'Испанский', spa: 'Испанский', it: 'Итальянский', ita: 'Итальянский',
    pl: 'Польский', pol: 'Польский', ko: 'Корейский', kor: 'Корейский', zh: 'Китайский', chi: 'Китайский', zho: 'Китайский' };

  function codec(raw) {
    for (var i = 0; i < CODECS.length; i++) if (CODECS[i][0].test(raw)) return CODECS[i][1];
    return raw || '';
  }
  // "ru-RU" -> "ru"; undefined language -> ""
  function langKey(l) { l = (l || '').toLowerCase().split('-')[0]; return l === 'und' ? '' : l; }
  function langName(l) { l = langKey(l); return LANGS[l] || l; }
  // Samsung TVs since 2018 have no DTS decoder; TrueHD is not in their specifications either.
  function supported(t) { var c = codec(t.codec); return c !== 'DTS' && c !== 'TrueHD'; }

  var COMMENTARY = /comment|коммент/i;
  function isAc3(t) { return /AC3$/.test(codec(t.codec)); }
  function mainTrack(file) { return (file || []).filter(function (t) { return t.isDefault; })[0] || (file || [])[0]; }

  function sameOrder(tv, file) {
    return tv.length === file.length && tv.every(function (t, i) {
      var a = langName(t.lang), b = langName(file[i].lang);
      return !a || !b || a === b;
    });
  }

  return {
    supported: supported,
    // tv: tracks from the player, file: tracks from the MKV header, same order.
    // The TV may leave out tracks it cannot decode. No match - no names, never wrong ones.
    // name: file name, MP4 files practically always carry AAC.
    merge: function (tv, file, name) {
      var src = [file, file.filter(supported)].filter(function (f) { return sameOrder(tv, f); })[0];
      return tv.map(function (t, i) {
        var f = src ? src[i] : {};
        var raw = AMBIGUOUS.test(t.codec) ? f.codec || (MP4.test(name) ? 'AAC' : t.codec) : t.codec || f.codec || '';
        return { index: t.index, lang: langKey(t.lang) || langKey(f.lang), title: f.title || '',
          codec: raw, channels: t.channels || f.channels || 0 };
      });
    },
    label: function (t, i) {
      var ch = { 1: '1.0', 2: '2.0', 6: '5.1', 8: '7.1' }[t.channels] || (t.channels ? t.channels + ' кан.' : '');
      var text = [langName(t.lang), t.title, [codec(t.codec), ch].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
      return (text || 'Дорожка ' + (i + 1)) + (supported(t) ? '' : ' (может не работать на ТВ)');
    },
    // pref: track chosen by the user in a previous video; current: index of the playing track;
    // file: tracks from the MKV header, including those the TV hides.
    // Language: as chosen before, else as the file's default track, else Russian.
    // Within a language AC3 is preferred: every supported TV decodes it, with 5.1 sound.
    pick: function (tracks, pref, current, file) {
      var ok = tracks.filter(supported);
      var playing = tracks.filter(function (t) { return t.index === current; })[0];
      var main = mainTrack(file) || playing;
      function best(lang) {
        var same = ok.filter(function (t) { return langName(t.lang) === langName(lang); });
        var plain = same.filter(function (t) { return !COMMENTARY.test(t.title); });
        return plain.filter(isAc3)[0] || plain[0] || same[0];
      }
      return (pref && (ok.filter(function (t) { return langName(t.lang) === langName(pref.lang) && t.title === pref.title; })[0] ||
          best(pref.lang))) ||
        (main && best(main.lang)) || best('ru') ||
        (ok.indexOf(playing) >= 0 && playing) || ok.filter(isAc3)[0] || ok[0] || tracks[0];
    },
    // Explains why the default track of the file is not the one being played.
    note: function (file, picked) {
      var main = mainTrack(file);
      if (!main || supported(main)) return '';
      return picked ? codec(main.codec) + ' не поддерживается телевизором. Включена дорожка: ' + this.label(picked, 0) : this.silent(file);
    },
    // Text for a file whose every track is unsupported, otherwise "".
    silent: function (file) {
      if (!file.length || file.some(supported)) return '';
      var names = file.map(function (t) { return codec(t.codec); }).filter(function (c, i, a) { return a.indexOf(c) === i; });
      return 'Видео без звука: телевизор не поддерживает ' + names.join(', ') + ', других дорожек в файле нет';
    }
  };
})();
