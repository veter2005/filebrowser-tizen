// Settings persistence (task 12 will extend this to multiple servers).
var Storage = {
  KEY: 'fbq.settings',
  load: function () {
    try { return JSON.parse(localStorage.getItem(this.KEY)) || {}; } catch (e) { return {}; }
  },
  save: function (s) { localStorage.setItem(this.KEY, JSON.stringify(s)); }
};
