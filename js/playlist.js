// Side list of the tracks in the current folder, always visible in the music player.
// Up / Down move the selection without touching the music; after IDLE_MS without a key
// it returns to the playing track.
var Playlist = (function () {
  var IDLE_MS = 10000;
  var ul = null, items = null, current = 0, selected = 0, timer = null;

  function select(i) {
    ul.children[selected].classList.remove('focused');
    selected = Math.max(0, Math.min(items.length - 1, i));
    ul.children[selected].classList.add('focused');
    ul.children[selected].scrollIntoView({ block: 'nearest' });
  }

  return {
    // Called for every track; the list is rebuilt only for another folder.
    show: function (box, list, pos) {
      if (items !== list) {
        clearTimeout(timer);
        timer = null;
        ul = box; items = list; current = selected = 0;
        ul.innerHTML = '';
        list.forEach(function (item) {
          var li = document.createElement('li');
          li.textContent = item.name.replace(/\.[^.]+$/, '');
          ul.appendChild(li);
        });
      }
      ul.children[current].classList.remove('playing');
      current = pos;
      ul.children[current].classList.add('playing');
      if (!timer) select(pos); // do not pull the selection away while the user is choosing
    },
    move: function (d) {
      select(selected + d);
      clearTimeout(timer);
      timer = setTimeout(function () { timer = null; select(current); }, IDLE_MS);
    },
    // Index of the chosen track, or -1 when it is the playing one.
    choose: function () {
      clearTimeout(timer);
      timer = null;
      return selected === current ? -1 : selected;
    },
    hide: function () { clearTimeout(timer); timer = items = null; }
  };
})();
