// File icons, same as in the FileBrowser Quantum web UI (frontend/src/utils/mimetype.js,
// Apache License 2.0, see NOTICE). Drawn with fonts/material-symbols-core-filled.woff2.
var Icons = (function () {
  // symbol, colour class, simple type, extensions, MIME prefix, MIME types. Order matters.
  var TABLE = [
    ['menu_book', 'brown', 'ebook', 'epub mobi azw azw3 fb2 cbr cbz cb7 cbt', '', 'application/epub+zip application/x-mobipocket-ebook application/vnd.amazon.ebook application/x-fictionbook+xml application/x-fb2 application/x-cbr application/x-cbz application/x-cb7 application/x-cbt application/vnd.comicbook+zip application/vnd.comicbook-rar application/x-kindle application/x-azw'],
    ['gif', 'coral', 'image', 'gif', '', 'image/gif'],
    ['image', 'coral', 'image', 'jpg jpeg png webp bmp ico avif heic heif tif tiff svg', 'image/', ''],
    ['audiotrack', 'plum', 'audio', 'mp3 wav ogg flac aac m4a wma opus', 'audio/', 'application/vnd.google-apps.audio'],
    ['movie', 'blue', 'video', 'mp4 mkv mov avi webm flv wmv m4v', 'video/', 'application/vnd.google-apps.video'],
    ['format_color_text', 'gray', 'font', 'ttf otf woff woff2 eot', 'font/', 'application/vnd.oasis.opendocument.formula-template'],
    ['archive', 'tan', 'archive', 'zip 7z bz2 rar tar gz xz tgz', '', 'application/zip application/x-7z-compressed application/x-bzip application/x-rar-compressed application/x-tar application/gzip application/x-xz application/x-zip-compressed application/x-compressed application/x-gzip'],
    ['picture_as_pdf', 'red', 'document', 'pdf', '', 'application/pdf'],
    ['docs', 'deep-blue', 'document', 'doc docx rtf odt', '', 'application/msword application/vnd.openxmlformats-officedocument.wordprocessingml.document application/vnd.google-apps.document text/richtext application/vnd.oasis.opendocument.text'],
    ['table', 'green', 'document', 'xls xlsx ods csv', '', 'application/vnd.ms-excel application/vnd.openxmlformats-officedocument.spreadsheetml.sheet application/vnd.google-apps.spreadsheet application/excel application/vnd.oasis.opendocument.spreadsheet text/csv'],
    ['slideshow', 'red', 'document', 'ppt pptx odp', '', 'application/vnd.ms-powerpoint application/vnd.openxmlformats-officedocument.presentationml.presentation application/vnd.google-apps.presentation application/mspowerpoint application/vnd.oasis.opendocument.presentation'],
    ['file_json', 'brown', 'text', 'json json5', '', 'application/json application/json5'],
    ['javascript', 'yellow', 'text', 'js mjs cjs', '', 'application/javascript text/javascript'],
    ['code', 'green', 'text', 'vue', '', 'text/vue'],
    ['code', 'yellow', 'text', 'py', '', 'application/x-python application/vnd.google-apps.sites text/x-scriptphyton'],
    ['markdown', 'blue', 'text', 'md markdown rmd qmd', '', 'text/markdown text/x-markdown text/x-rmarkdown text/x-quarto'],
    ['html', 'orange', 'text', 'html htm xhtml', '', 'text/html application/xhtml+xml'],
    ['code_xml', 'deep-orange', 'text', 'xml', '', 'text/xml'],
    ['css', 'lightblue', 'text', 'css scss sass', '', 'text/css text/x-scss text/x-sass'],
    ['tsv', 'green', 'text', 'tsv', '', 'text/tab-separated-values'],
    ['local_cafe', 'brown', 'text', 'java', '', 'text/x-java-source'],
    ['terminal_2', 'green', 'text', 'sh bash', '', 'text/x-scriptsh text/x-shellscript'],
    ['blur_circular', 'blue', 'text', 'lua', '', 'text/x-lua'],
    ['copyright', 'blue', 'text', 'c h', '', 'text/x-c'],
    ['game_button_r', 'deep-orange', 'text', 'rs', '', 'text/x-rust text/rust'],
    ['tag', 'purple', 'text', 'cs', '', 'text/x-csharp text/csharp'],
    ['closed_caption', 'blue', 'text', 'srt ass vtt ssa', '', 'text/subtitle-srt text/subtitle-ass text/subtitle-vtt text/subtitle-ssa'],
    ['playlist_play', 'coral', 'text', 'm3u m3u8 pls xspf', '', 'text/x-mpegurl text/x-mpegURL text/x-scpls application/xspf+xml'],
    ['lyrics', 'coral', 'text', 'lrc', '', 'text/lyrics'],
    ['contacts', 'deep-orange', 'text', 'vcf', '', 'text/x-vcard'],
    ['settings', 'tan', 'text', 'ini conf', '', 'text/config-file text/ini'],
    ['code', 'blue', 'text', 'go', '', 'text/x-go'],
    ['code', 'orange', 'text', 'kt', '', 'text/x-kotlin'],
    ['title', 'deep-blue', 'text', 'ts tsx', '', 'text/x-typescript'],
    ['chess_knight', 'deep-blue', 'text', 'pm pl', '', 'text/x-scriptperl text/x-scriptperl-module'],
    ['local_parking', 'deep-blue', 'text', 'pas p pp', '', 'text/x-pascal text/pascal'],
    ['electric_bolt', 'yellow', 'text', 'zig', '', 'text/x-zig text/zig'],
    ['water_drop', 'purple', 'text', 'ex exs', '', 'text/x-elixir'],
    ['snowflake', 'blue', 'text', 'nix', '', 'text/nix-lang'],
    ['calendar_month', 'tan', 'text', 'ics', '', 'text/calendar'],
    ['hourglass', 'gray', 'text', 'tmp temp', '', 'text/tmp'],
    ['memory', 'gray', 'binary', '', '', 'application/octet-stream application/x-executable application/mac-binary application/vnd.google-apps.unknown application/x-msdownload application/x-application application/x-efi application/x-installer application/vnd.microsoft.portable-executable'],
    ['android', 'green', 'archive', 'apk', '', 'application/vnd.android.package-archive'],
    ['album', 'lightgray', 'binary', 'dmg iso qcow2 img cue vmdk', '', 'application/x-disk-image application/x-iso-image application/x-apple-diskimage application/x-cd-image application/vnd.efi.iso application/x-qcow2 application/x-vmdk application/x-qemu-disk application/vnd.efi.img application/x-cue application/x-vmdk-disk'],
    ['save', 'gray', 'text', 'bak', '', 'application/backup'],
    ['diamond', 'red', 'text', 'rb', '', 'application/x-ruby'],
    ['php', 'blue', 'text', 'php', '', 'application/x-php'],
    ['format_shapes', 'orange', 'text', 'ps eps ai', '', 'application/postscript'],
    ['database', 'blue', 'text', 'db sql sqlite', '', 'application/x-db application/sql application/vnd.sqlite3'],
    ['data_object', 'orange', 'text', 'yaml yml', '', 'application/yaml'],
    ['developer_mode_tv', 'red', 'text', 'toml', '', 'application/toml text/toml'],
    ['architecture', 'red', 'binary', 'dwg dxf', '', 'application/acad application/dxf'],
    ['map', 'green', 'binary', 'geojson kml kmz gpx', '', 'application/x-shapefile application/geo+json application/vnd.google-earth.kml+xml application/vnd.google-earth.kmz application/gpx+xml application/x-navimap'],
    ['brush', 'plum', 'binary', 'xcf fig sketch', '', 'application/x-xcf application/x-figma application/x-sketch'],
    ['terminal', 'deep-blue', 'text', 'ps1 cmd bat', '', 'application/x-powershell application/x-msdos-program'],
    ['flutter', 'lightblue', 'text', 'dart', '', 'application/vnd.dart text/flutter'],
    ['memory', 'deep-blue', 'text', 'wasm asm', '', 'application/wasm text/x-asm'],
    ['package_2', 'brown', 'archive', 'deb rpm', '', 'application/x-debian-package application/x-newton-compatible-pkg'],
    ['key', 'deep-orange', 'text', 'pem pub key', '', 'application/x-x509-ca-cert application/vnd.apple.keynote application/vnd.ms-publisher'],
    ['license', 'tan', 'text', 'crt cer', '', 'application/pkix-cert'],
    ['format_underlined', 'green', 'blob', 'torrent', '', 'application/x-bittorrent'],
    ['view_in_ar', 'purple', '3d-model', 'glb gltf obj stl fbx 3ds blend', 'model/', ''],
    ['description', 'white', 'text', 'txt', 'text/', '']
  ];
  var byMime = {}, byExt = {}, OTHER = { symbol: 'description', color: 'lightgray', type: 'blob' };
  var FOLDER = { symbol: 'folder', color: 'primary', type: 'directory' };
  var prefixes = TABLE.map(function (r) {
    var info = { symbol: r[0], color: r[1], type: r[2] };
    r[3].split(' ').forEach(function (e) { if (e && !byExt[e]) byExt[e] = info; });
    r[5].split(' ').forEach(function (m) { if (m && !byMime[m]) byMime[m] = info; });
    return { prefix: r[4], info: info };
  }).filter(function (p) { return p.prefix; });

  return {
    // entry: {name, type, isDir}
    of: function (entry) {
      if (entry.icon) return { symbol: entry.icon, color: 'primary', type: 'source' };
      if (entry.isDir) return FOLDER;
      var mime = entry.type || '';
      if (byMime[mime]) return byMime[mime];
      var hit = prefixes.filter(function (p) { return mime.indexOf(p.prefix) === 0; })[0];
      return hit ? hit.info : byExt[entry.name.split('.').pop().toLowerCase()] || OTHER;
    }
  };
})();
