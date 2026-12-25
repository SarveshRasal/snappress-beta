(function (global) {
  'use strict';

  var SP = global.SP = global.SP || {};

  var MAX_HISTORY = 40;
  var UNDO_BIN_TTL_MS = 5000;
  var DEFAULT_DEBOUNCE_MS = 300;

  var STORAGE_KEYS = {
    theme: 'snappress_theme',
    customPresets: 'snappress_custom_presets',
    exportCount: 'snappress_export_count'
  };

  function clone(obj) {
    if (obj === null || typeof obj !== 'object') return obj;
    return JSON.parse(JSON.stringify(obj));
  }

  function safeStorageGet(key) {
    try {
      return global.localStorage ? global.localStorage.getItem(key) : null;
    } catch (err) {
      return null;
    }
  }

  function safeStorageSet(key, value) {
    try {
      if (!global.localStorage) return false;
      global.localStorage.setItem(key, value);
      return true;
    } catch (err) {
      return false;
    }
  }

  function loadTheme() {
    var saved = safeStorageGet(STORAGE_KEYS.theme);
    if (saved === 'dark' || saved === 'light') return saved;
    if (global.matchMedia && global.matchMedia('(prefers-color-scheme: light)').matches) {
      return 'light';
    }
    return 'dark';
  }

  function loadCustomPresets() {
    var raw = safeStorageGet(STORAGE_KEYS.customPresets);
    if (!raw) return [];
    try {
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(function(p) {
        return p && typeof p.id === 'string' && typeof p.name === 'string' && p.values && typeof p.values === 'object';
      }).slice(0,100) : [];
    } catch (err) {
      return [];
    }
  }

  function loadExportCount() {
    var raw = safeStorageGet(STORAGE_KEYS.exportCount);
    var num = parseInt(raw, 10);
    return isNaN(num) || num < 0 ? 0 : num;
  }

  var DEFAULT_BEAUTIFY = {
    bgId: 'aurora', customColor: '#6366F1',
    gradientStart: '#6366F1', gradientEnd: '#EC4899', gradientAngle: 135,
    bgImageId: '', bgImageBlur: 0, bgImageDim: 0,
    pattern: 'none', patternOpacity: 15, grain: 12,
    frame: 'macos-dark', frameTitle: '',
    padding: 64, radius: 16, shadow: 36, shadowBlur: 40, shadowOffset: 16,
    aspectRatio: 'auto', canvasWidth: 1600, canvasHeight: 900,
    contentScale: 100, positionX: 50, positionY: 50,
    watermarkText: '', watermarkPos: 'bottom-right', watermarkOpacity: 50,
    watermarkSize: 100, watermarkColor: '#FFFFFF', presetId: 'default'
  };

  var DEFAULT_OPTIMIZE = {
    sourceMode: 'raw', format: 'webp', quality: 82,
    resizeMode: 'original', resizeValue: 1600, resizeWidth: 1600, resizeHeight: 900,
    targetSizeKB: 0, jpegBg: '#FFFFFF', stripExif: true,
    filenamePattern: '{name}-snappress'
  };

  var state = {
    mode: 'beautify', theme: loadTheme(), avifSupported: false,
    beautify: clone(DEFAULT_BEAUTIFY), optimize: clone(DEFAULT_OPTIMIZE),
    splitPos: 50,
    zoomMode: 'fit',
    zoomScale: 1,
    queue: [],
    activeId: null,
    busy: false
  };

  var listeners = [];
  var historyPast = [];
  var historyFuture = [];
  var debounceTimer = null;
  var pendingSnapshot = null;
  var undoBin = null;

  function serializeBeautify(b) {
    return JSON.stringify(b);
  }

  function notify(meta) {
    var info = meta || {};
    var snapshot = listeners.slice();
    for (var i = 0; i < snapshot.length; i++) {
      try {
        snapshot[i](state, info);
      } catch (err) {
        if (global.console && typeof global.console.error === 'function') {
          global.console.error('[SP.State listener error]', err);
        }
      }
    }
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return function () {};
    listeners.push(fn);
    return function unsubscribe() {
      var idx = listeners.indexOf(fn);
      if (idx !== -1) listeners.splice(idx, 1);
    };
  }

  function pushSnapshot(snap) {
    var target = snap ? clone(snap) : clone(state.beautify);
    var top = historyPast.length ? historyPast[historyPast.length - 1] : null;
    if (top && serializeBeautify(top) === serializeBeautify(target)) return false;
    historyPast.push(target);
    if (historyPast.length > MAX_HISTORY) historyPast.shift();
    historyFuture = [];
    return true;
  }

  function flushPendingHistory() {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (pendingSnapshot) {
      var snap = pendingSnapshot;
      pendingSnapshot = null;
      if (serializeBeautify(snap) !== serializeBeautify(state.beautify)) {
        pushSnapshot(snap);
      }
    }
  }

  function scheduleHistoryCommit(delayMs) {
    var delay = typeof delayMs === 'number' && delayMs >= 0 ? delayMs : DEFAULT_DEBOUNCE_MS;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () {
      debounceTimer = null;
      if (pendingSnapshot) {
        var snap = pendingSnapshot;
        pendingSnapshot = null;
        if (serializeBeautify(snap) !== serializeBeautify(state.beautify)) {
          pushSnapshot(snap);
          notify({ scope: 'history', reason: 'commit' });
        }
      }
    }, delay);
  }

  function validPatch(target,patch) {
    var result = {}, changed = false;
    if (!patch || typeof patch !== 'object') return null;
    Object.keys(patch).forEach(function(key) {
      if (Object.prototype.hasOwnProperty.call(target,key) && target[key] !== patch[key]) {
        result[key] = patch[key]; changed = true;
      }
    });
    return changed ? result : null;
  }

  function updateBeautify(patch, options) {
    var explicitPreset=patch&&Object.prototype.hasOwnProperty.call(patch,'presetId');
    patch = validPatch(state.beautify,patch);
    if (!patch) return;
    var opts = options || {};
    var historyMode = opts.history === undefined ? true : opts.history;
    if (historyMode === 'debounce') {
      if (!pendingSnapshot) pendingSnapshot = clone(state.beautify);
    } else if (historyMode === true) {
      flushPendingHistory();
      pushSnapshot(state.beautify);
    }
    if (!explicitPreset) patch.presetId = 'custom';
    Object.keys(patch).forEach(function(key){ state.beautify[key] = patch[key]; });
    if (historyMode === 'debounce') scheduleHistoryCommit(opts.debounceMs);
    notify({ scope: 'beautify', reason: 'update', patch: patch });
  }

  function updateOptimize(patch) {
    patch = validPatch(state.optimize,patch);
    if (!patch) return;
    Object.keys(patch).forEach(function(key){state.optimize[key] = patch[key];});
    notify({ scope: 'optimize', reason: 'update', patch: patch });
  }

  function applyPreset(preset) {
    if (!preset || !preset.values) return;
    var next = clone(DEFAULT_BEAUTIFY);
    // Built-in visual looks change styling, not user-authored text.
    if(!Object.prototype.hasOwnProperty.call(preset.values,'frameTitle'))next.frameTitle=state.beautify.frameTitle;
    if(!Object.prototype.hasOwnProperty.call(preset.values,'watermarkText'))next.watermarkText=state.beautify.watermarkText;
    Object.keys(preset.values).forEach(function(k){if(Object.prototype.hasOwnProperty.call(next,k))next[k]=preset.values[k];});
    next.presetId=preset.id || 'custom';
    if(serializeBeautify(next)===serializeBeautify(state.beautify))return;
    flushPendingHistory();
    pushSnapshot(state.beautify);
    state.beautify=next;
    notify({ scope: 'beautify', reason: 'preset', presetId: state.beautify.presetId });
  }

  function clearUndoBinTimer() {
    if (undoBin && undoBin.timeoutId) {
      clearTimeout(undoBin.timeoutId);
      undoBin.timeoutId = null;
    }
  }

  function disposeExpiredItems(items) {
    if (!SP.Batch || typeof SP.Batch.disposeItem !== 'function') return;
    for (var i = 0; i < items.length; i++) {
      SP.Batch.disposeItem(items[i]);
    }
  }

  function stashUndoBin(type, items, index, prevActiveId) {
    if (undoBin && undoBin.items) {
      disposeExpiredItems(undoBin.items);
    }
    clearUndoBinTimer();
    var entry = {
      type: type,
      items: items.slice(),
      index: index,
      prevActiveId: prevActiveId,
      expiresAt: Date.now() + UNDO_BIN_TTL_MS,
      timeoutId: null
    };
    entry.timeoutId = setTimeout(function () {
      if (undoBin === entry) {
        disposeExpiredItems(entry.items);
        undoBin = null;
        notify({ scope: 'undoBin', reason: 'expired' });
      }
    }, UNDO_BIN_TTL_MS);
    undoBin = entry;
  }

  function removeItem(id) {
    if(state.busy)return null;
    var idx = -1;
    for (var i = 0; i < state.queue.length; i++) {
      if (state.queue[i] && state.queue[i].id === id) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return null;

    var prevActiveId = state.activeId;
    var removed = state.queue.splice(idx, 1)[0];

    if (state.activeId === id) {
      if (state.queue.length === 0) {
        state.activeId = null;
      } else {
        var nextIdx = idx < state.queue.length ? idx : state.queue.length - 1;
        state.activeId = state.queue[nextIdx].id;
      }
    }

    stashUndoBin('remove', [removed], idx, prevActiveId);
    notify({ scope: 'queue', reason: 'remove', id: id });
    return removed;
  }

  function clearQueue() {
    if (state.busy || state.queue.length === 0) return [];
    var prevItems = state.queue.slice();
    var prevActiveId = state.activeId;
    state.queue = [];
    state.activeId = null;
    stashUndoBin('clear', prevItems, 0, prevActiveId);
    notify({ scope: 'queue', reason: 'clear' });
    return prevItems;
  }

  function restoreUndoBin() {
    if (state.busy || !undoBin || !undoBin.items || !undoBin.items.length) return false;
    var entry = undoBin;
    clearUndoBinTimer();
    undoBin = null;

    if (entry.type === 'clear') {
      state.queue = entry.items.concat(state.queue);
      state.activeId = state.queue.some(function(q){return q.id === entry.prevActiveId;}) ? entry.prevActiveId : (state.queue[0] ? state.queue[0].id : null);
    } else if (entry.type === 'remove') {
      var insertIdx = Math.max(0, Math.min(entry.index, state.queue.length));
      state.queue.splice(insertIdx, 0, entry.items[0]);
      state.activeId = state.queue.some(function(q){return q.id === entry.prevActiveId;}) ? entry.prevActiveId : entry.items[0].id;
    }

    notify({ scope: 'queue', reason: 'restore', type: entry.type });
    return true;
  }

  SP.State = {
    get: function () { return state; },
    subscribe: subscribe,
    notify: notify,
    setMode: function (mode) {
      if (mode !== 'beautify' && mode !== 'optimize' && mode !== 'compose') return;
      if (state.mode === mode) return;
      state.mode = mode;
      notify({ scope: 'mode', reason: 'change', mode: mode });
    },
    setTheme: function (theme) {
      if (theme !== 'light' && theme !== 'dark') return;
      state.theme = theme;
      safeStorageSet(STORAGE_KEYS.theme, theme);
      notify({ scope: 'theme', reason: 'change', theme: theme });
    },
    setAvifSupported: function (supported) {
      state.avifSupported = Boolean(supported);
      notify({ scope: 'caps', reason: 'avif', avifSupported: state.avifSupported });
    },
    setBusy: function (busy) {
      var next = Boolean(busy);
      if (state.busy === next) return;
      state.busy = next;
      notify({ scope: 'busy', reason: 'change', busy: next });
    },
    setSplitPos: function (pos) {
      state.splitPos = Math.max(0, Math.min(100, Number(pos) || 0));
      notify({ scope: 'splitPos', reason: 'change', splitPos: state.splitPos });
    },
    setZoom: function (mode, scale) {
      if (mode === 'fit' || mode === '100') state.zoomMode = mode;
      if (typeof scale === 'number' && scale > 0) state.zoomScale = Math.max(0.25, Math.min(4, scale));
      notify({ scope: 'zoom', reason: 'change', zoomMode: state.zoomMode, zoomScale: state.zoomScale });
    },
    updateBeautify: updateBeautify,
    updateOptimize: updateOptimize,
    applyPreset: applyPreset,
    pushHistory: function (snap) { flushPendingHistory(); return pushSnapshot(snap); },
    undo: function () {
      flushPendingHistory();
      if (!historyPast.length) return false;
      historyFuture.push(clone(state.beautify));
      if (historyFuture.length > MAX_HISTORY) historyFuture.shift();
      state.beautify = historyPast.pop();
      notify({ scope: 'beautify', reason: 'undo' });
      return true;
    },
    redo: function () {
      flushPendingHistory();
      if (!historyFuture.length) return false;
      historyPast.push(clone(state.beautify));
      if (historyPast.length > MAX_HISTORY) historyPast.shift();
      state.beautify = historyFuture.pop();
      notify({ scope: 'beautify', reason: 'redo' });
      return true;
    },
    canUndo: function () {
      return historyPast.length > 0 || (
        pendingSnapshot !== null &&
        serializeBeautify(pendingSnapshot) !== serializeBeautify(state.beautify)
      );
    },
    canRedo: function () { return historyFuture.length > 0; },
    addQueueItems: function (items) {
      if (!Array.isArray(items) || !items.length) return;
      for (var i = 0; i < items.length; i++) state.queue.push(items[i]);
      if (!state.activeId && state.queue.length) state.activeId = state.queue[0].id;
      notify({ scope: 'queue', reason: 'add', count: items.length });
    },
    setActiveId: function (id) {
      if (state.activeId === id || !state.queue.some(function(q){return q.id===id;})) return;
      state.activeId = id;
      notify({ scope: 'queue', reason: 'select', id: id });
    },
    getActiveItem: function () {
      if (!state.activeId) return null;
      for (var i = 0; i < state.queue.length; i++) {
        if (state.queue[i] && state.queue[i].id === state.activeId) return state.queue[i];
      }
      return null;
    },
    replaceQueue: function(items,activeIndex,options) {
      options=options||{};
      if (!Array.isArray(items) || (state.busy&&!options.allowBusy)) return false;
      if(options.resetHistory){if(debounceTimer)clearTimeout(debounceTimer);debounceTimer=null;pendingSnapshot=null;historyPast=[];historyFuture=[];}
      var old=state.queue.filter(function(q){return items.indexOf(q)===-1;});
      if (undoBin && undoBin.items) old=old.concat(undoBin.items.filter(function(q){return items.indexOf(q)===-1;}));
      clearUndoBinTimer();undoBin=null;
      state.queue=items.slice();
      var index=Math.max(0,Math.min(items.length-1,Math.floor(Number(activeIndex)||0)));
      state.activeId=items.length?items[index].id:null;
      disposeExpiredItems(old);
      notify({scope:'queue',reason:'replace',count:items.length});
      return true;
    },
    resetBeautify: function(){ applyPreset({id:'default',values:DEFAULT_BEAUTIFY}); },
    resetOptimize: function(){ updateOptimize(DEFAULT_OPTIMIZE); },
    getDefaults: function(){return {beautify:clone(DEFAULT_BEAUTIFY),optimize:clone(DEFAULT_OPTIMIZE)};},
    removeItem: removeItem,
    clearQueue: clearQueue,
    restoreUndoBin: restoreUndoBin,
    getUndoBin: function () {
      return undoBin ? { type: undoBin.type, count: undoBin.items.length, expiresAt: undoBin.expiresAt } : null;
    },
    getCustomPresets: loadCustomPresets,
    saveCustomPreset: function (name, valuesOverride) {
      var label = String(name || '').trim().slice(0,60);
      if (!label) return null;
      var list = loadCustomPresets();
      if(list.length>=100)return null;
      var values=clone(valuesOverride || state.beautify);
      // Saved styles are serializable; session-only images live in projects.
      if(values.bgId==='image') {values.bgId='custom-gradient';values.bgImageId='';}
      var preset = {
        id: 'custom-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        name: label,
        custom: true,
        values: values
      };
      list.push(preset);
      if(!safeStorageSet(STORAGE_KEYS.customPresets, JSON.stringify(list)))return null;
      notify({ scope: 'presets', reason: 'save', preset: preset });
      return preset;
    },
    deleteCustomPreset: function (id) {
      var list = loadCustomPresets();
      var filtered = list.filter(function (p) { return p && p.id !== id; });
      if (filtered.length === list.length) return false;
      if(!safeStorageSet(STORAGE_KEYS.customPresets, JSON.stringify(filtered)))return false;
      notify({ scope: 'presets', reason: 'delete', id: id });
      return true;
    },
    getExportCount: loadExportCount,
    incrementExportCount: function (by) {
      var step = typeof by === 'number' && by > 0 ? Math.floor(by) : 1;
      var next = loadExportCount() + step;
      safeStorageSet(STORAGE_KEYS.exportCount, String(next));
      notify({ scope: 'stats', reason: 'export', count: next });
      return next;
    },
    STORAGE_KEYS: STORAGE_KEYS,
    MAX_HISTORY: MAX_HISTORY,
    UNDO_BIN_TTL_MS: UNDO_BIN_TTL_MS
  };
})(window);
