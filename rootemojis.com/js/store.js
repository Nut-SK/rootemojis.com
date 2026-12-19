// Picks the storage layer: the Supabase database when js/config.js is filled in, otherwise the local demo mode.
(function () {
  var cfg = window.RE_CONFIG || {};
  window.Store = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY ? window.StoreSupabase : window.StoreLocal;
})();
