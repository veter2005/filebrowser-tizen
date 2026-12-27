// Remote control / D-pad focus navigation (tasks 7, 10).
var Keys = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 10009, ESC: 27, BACKSPACE: 8,
  PLAY_PAUSE: 10252, PLAY: 415, PAUSE: 19, STOP: 413, REWIND: 412, FORWARD: 417, PREV: 10232, NEXT: 10233, CAPTION: 10221,
  IME_DONE: 65376, IME_CANCEL: 65385 }; // buttons of the on-screen keyboard
var Nav = (function () {
  var items = [], idx = 0, grid = null;
  function render() {
    items.forEach(function (el, i) { el.classList.toggle('focused', i === idx); });
    if (!items[idx]) return;
    if (grid) return grid.onFocus(idx);
    // A focused text field opens the on-screen keyboard, so it is only highlighted here
    // and gets the real focus on Enter (app.js).
    var active = document.activeElement;
    if (active && active !== items[idx]) active.blur();
    if (items[idx].tagName !== 'INPUT') items[idx].focus();
    items[idx].scrollIntoView({ block: 'nearest' });
  }

  // Index one row up (d = -1) or down (d = 1). Every group starts a new row.
  function vertical(d) {
    var start = 0, g = 0, n = grid.groups, cols = grid.cols;
    while (idx >= start + n[g]) start += n[g++];
    var local = idx - start, col = local % cols, row = Math.floor(local / cols) + d;
    var last = Math.floor((n[g] - 1) / cols);
    if (row < 0) {
      if (!g) return idx;
      last = Math.floor((n[g - 1] - 1) / cols);
      return start - n[g - 1] + Math.min(last * cols + col, n[g - 1] - 1);
    }
    if (row > last) return g + 1 < n.length ? start + n[g] + Math.min(col, n[g + 1] - 1) : idx;
    return start + Math.min(row * cols + col, n[g] - 1);
  }

  function go(i) {
    i = Math.max(0, Math.min(items.length - 1, i));
    if (!items.length || i === idx) return;
    idx = i;
    render();
  }

  return {
    // gridOptions: {cols, groups: [sizes of non-empty sections], onFocus(index)}; omitted for a plain list
    setItems: function (list, start, gridOptions) {
      items.forEach(function (el) { el.classList.remove('focused'); });
      items = Array.prototype.slice.call(list); idx = start || 0; grid = gridOptions || null; render();
    },
    move: function (d) { go(grid ? vertical(d) : idx + d); },
    side: function (d) { if (grid) go(idx + d); },
    index: function () { return idx; },
    setIndex: function (i) { if (items[i]) { idx = i; render(); } },
    current: function () { return items[idx]; }
  };
})();
