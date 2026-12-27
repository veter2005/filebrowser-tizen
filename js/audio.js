// Audio track list: labels, matching with MKV names, automatic choice.
var AudioTracks = (function () {
  // Samsung TVs report both AAC and MP3 as "audio/mpeg".
  var AMBIGUOUS = /^audio\/mpeg$/i, MP4 = /\.(mp4|m4v|mov|3gp)$/i;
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
    // pref: track chosen by the user in a previous video; current: index of the default track.
    pick: function (tracks, pref, current) {
      function find(fn) { return tracks.filter(fn)[0]; }
      function lang(t) { return langName(t.lang) === langName(pref.lang); }
      return (pref && (find(function (t) { return lang(t) && t.title === pref.title && supported(t); }) ||
          find(function (t) { return lang(t) && supported(t); }))) ||
        find(function (t) { return t.index === current && supported(t); }) || find(supported) || tracks[0];
    }
  };
})();
