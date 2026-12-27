// Remote control / D-pad focus navigation (tasks 7, 10).
var Keys = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 10009, ESC: 27, BACKSPACE: 8 };
var Nav = (function () {
  var items = [], idx = 0;
  function render() {
    items.forEach(function (el, i) { el.classList.toggle('focused', i === idx); });
    if (items[idx]) { items[idx].focus && items[idx].focus(); items[idx].scrollIntoView({ block: 'nearest' }); }
  }
  return {
    setItems: function (list, start) { items = Array.prototype.slice.call(list); idx = start || 0; render(); },
    move: function (d) { if (!items.length) return; idx = Math.max(0, Math.min(items.length - 1, idx + d)); render(); },
    current: function () { return items[idx]; }
  };
})();
