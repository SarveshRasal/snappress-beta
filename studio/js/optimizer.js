/** SnapPress — local image resizing, format conversion and target-size encoding. */
(function (global) {
  'use strict';
  var SP = global.SP = global.SP || {};
  // Conservative limits keep the same results safe on Safari/iOS as desktop.
  var MAX_SIDE = 4096;
  var MAX_AREA = 16000000;
  var DEFAULT_JPEG_BG = '#FFFFFF';
  var FORMAT_MAP = {
    webp: { mime: 'image/webp', ext: 'webp', lossy: true },
    avif: { mime: 'image/avif', ext: 'avif', lossy: true },
    jpeg: { mime: 'image/jpeg', ext: 'jpg', lossy: true },
    png:  { mime: 'image/png', ext: 'png', lossy: false }
  };
  var MIME_TO_FORMAT = { 'image/webp': 'webp', 'image/avif': 'avif', 'image/jpeg': 'jpeg', 'image/png': 'png' };
  var capabilityPromises = Object.create(null);

  function releaseCanvas(canvas) {
    if (canvas) { canvas.width = 0; canvas.height = 0; }
  }
  function abortError() {
    var err = new Error('Export cancelled.'); err.name = 'AbortError'; return err;
  }
  function throwIfAborted(signal) { if (signal && signal.aborted) throw abortError(); }
  function normalizeFormat(format) {
    var f = String(format || 'webp').trim().toLowerCase();
    if (f === 'jpg') f = 'jpeg';
    return Object.prototype.hasOwnProperty.call(FORMAT_MAP, f) ? f : 'webp';
  }
  function number(value, fallback, min, max) {
    var n = Number(value);
    if (!isFinite(n) || n <= 0) return fallback;
    return Math.max(min === undefined ? 1 : min, Math.min(max === undefined ? Infinity : max, n));
  }
  function getSourceDimensions(source) {
    if (!source) throw new Error('Missing image source.');
    var w = source.naturalWidth || source.videoWidth || source.width || 0;
    var h = source.naturalHeight || source.videoHeight || source.height || 0;
    if (!isFinite(w) || !isFinite(h) || w <= 0 || h <= 0) throw new Error('Invalid image dimensions.');
    return { width: w, height: h };
  }
  function createCanvas(w, h) {
    var canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    var ctx = canvas.getContext('2d');
    if (!ctx) { releaseCanvas(canvas); throw new Error('Canvas unavailable — try a smaller image.'); }
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
    return { canvas: canvas, ctx: ctx };
  }
  function canvasToBlob(canvas, mime, quality, signal) {
    return new Promise(function (resolve, reject) {
      try {
        throwIfAborted(signal);
        canvas.toBlob(function (blob) {
          try {
            throwIfAborted(signal);
            if (!blob || !blob.size) throw new Error('Could not encode ' + mime + '. Try a smaller image.');
            resolve(blob);
          } catch (err) { reject(err); }
        }, mime, quality);
      } catch (err) { reject(err); }
    });
  }
  function supportsFormat(format) {
    var f = normalizeFormat(format);
    if (!capabilityPromises[f]) capabilityPromises[f] = (async function () {
      var canvas;
      try {
        var surface = createCanvas(2, 2); canvas = surface.canvas;
        surface.ctx.fillStyle = '#808080'; surface.ctx.fillRect(0, 0, 2, 2);
        var blob = await canvasToBlob(canvas, FORMAT_MAP[f].mime, 0.8);
        return blob.type === FORMAT_MAP[f].mime;
      } catch (_) { return false; } finally { releaseCanvas(canvas); }
    })();
    return capabilityPromises[f];
  }
  function supportsAvif() { return supportsFormat('avif'); }
  function clampCanvasDimensions(w, h) {
    var width = Math.max(1, Math.round(number(w, 1)));
    var height = Math.max(1, Math.round(number(h, 1)));
    var scale = Math.min(1, MAX_SIDE / Math.max(width, height), Math.sqrt(MAX_AREA / (width * height)));
    return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)), clamped: scale < 1 };
  }
  function computeResizeDimensions(srcW, srcH, optConfig) {
    var w = Math.max(1, Math.round(number(srcW, 1)));
    var h = Math.max(1, Math.round(number(srcH, 1)));
    var cfg = optConfig || {}, mode = cfg.resizeMode || cfg.mode || 'original';
    var scale = 1, value = cfg.resizeValue;
    if (mode === 'maxWidth') scale = Math.min(1, number(cfg.maxWidth || value || cfg.width, w) / w);
    else if (mode === 'maxHeight') scale = Math.min(1, number(cfg.maxHeight || value || cfg.height, h) / h);
    else if (mode === 'longEdge' || mode === 'maxEdge') scale = Math.min(1, number(cfg.longEdge || value, Math.max(w, h)) / Math.max(w, h));
    else if (mode === 'percent' || mode === 'percentage') scale = number(cfg.percent !== undefined ? cfg.percent : value, 100, 1, 100) / 100;
    else if (mode === 'fit' || mode === 'exactFit') {
      scale = Math.min(1, number(cfg.resizeWidth || cfg.maxWidth || cfg.width, w) / w, number(cfg.resizeHeight || cfg.maxHeight || cfg.height, h) / h);
    }
    return clampCanvasDimensions(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
  }
  function downscaleImage(source, targetW, targetH) {
    var src = getSourceDimensions(source), dest = clampCanvasDimensions(targetW, targetH);
    var curSource = source, curW = src.width, curH = src.height, prevCanvas = null;
    try {
      while (curW * 0.5 > dest.width || curH * 0.5 > dest.height) {
        // The very first intermediate may itself exceed safe browser canvas dimensions.
        var half = clampCanvasDimensions(Math.max(dest.width, Math.round(curW * 0.5)), Math.max(dest.height, Math.round(curH * 0.5)));
        var nextW = Math.max(dest.width, half.width), nextH = Math.max(dest.height, half.height);
        if (nextW >= curW && nextH >= curH) break;
        var step = createCanvas(nextW, nextH);
        try { step.ctx.drawImage(curSource, 0, 0, curW, curH, 0, 0, nextW, nextH); }
        catch (err) { releaseCanvas(step.canvas); throw err; }
        releaseCanvas(prevCanvas);
        prevCanvas = curSource = step.canvas; curW = nextW; curH = nextH;
      }
      var out = createCanvas(dest.width, dest.height);
      try { out.ctx.drawImage(curSource, 0, 0, curW, curH, 0, 0, dest.width, dest.height); }
      catch (err) { releaseCanvas(out.canvas); throw err; }
      return out.canvas;
    } finally { releaseCanvas(prevCanvas); }
  }
  async function encodeCanvas(canvas, format, qualityPct, jpegBg, options) {
    var opts = options || {}, signal = opts.signal;
    throwIfAborted(signal);
    var requested = normalizeFormat(format);
    var q = number(qualityPct, 82, 1, 100);
    var targetKB = number(opts.targetSizeKB, 0, 1, 1000000);
    var targetBytes = targetKB * 1024;
    var targetFormat = requested;
    if (requested === 'avif' && !(await supportsAvif())) targetFormat = 'webp';
    if (targetFormat === 'webp' && !(await supportsFormat('webp'))) targetFormat = 'png';
    throwIfAborted(signal);
    var temporary = null, encodeTarget = canvas;
    // JPEG cannot store alpha, so paint the user-specified solid underneath the source.
    if (targetFormat === 'jpeg') {
      var surface = createCanvas(canvas.width, canvas.height);
      temporary = surface.canvas; encodeTarget = temporary;
      try {
        surface.ctx.fillStyle = DEFAULT_JPEG_BG;
        if (typeof jpegBg === 'string') surface.ctx.fillStyle = jpegBg;
        surface.ctx.fillRect(0, 0, canvas.width, canvas.height);
        surface.ctx.drawImage(canvas, 0, 0);
      } catch (err) { releaseCanvas(temporary); throw err; }
    }
    try {
      var spec = FORMAT_MAP[targetFormat];
      var encode = function (pct) { return canvasToBlob(encodeTarget, spec.mime, spec.lossy ? pct / 100 : undefined, signal); };
      var blob;
      try { blob = await encode(q); }
      catch (err) {
        if (err.name === 'AbortError' || targetFormat !== 'avif') throw err;
        targetFormat = (await supportsFormat('webp')) ? 'webp' : 'png';
        spec = FORMAT_MAP[targetFormat]; blob = await encode(q);
      }
      // Some browsers silently return PNG for unsupported formats. In either case, trust the actual MIME.
      var actualFormat = MIME_TO_FORMAT[blob.type] || targetFormat;
      var actualSpec = FORMAT_MAP[actualFormat];
      var selectedQuality = actualSpec.lossy ? q : null;
      if (targetBytes > 0 && actualSpec.lossy && actualFormat === targetFormat && blob.size > targetBytes && q > 1) {
        // Find the highest quality under the budget; if impossible, retain the smallest actual encode.
        var lo = 1, hi = Math.floor(q) - 1, best = null, smallest = blob, smallestQ = q;
        var lowBlob = await encode(lo);
        if (lowBlob.size < smallest.size) { smallest = lowBlob; smallestQ = lo; }
        if (lowBlob.size <= targetBytes) best = { blob: lowBlob, quality: lo };
        lo += 1;
        for (var i = 0; i < 7 && lo <= hi && best; i++) {
          throwIfAborted(signal);
          var mid = Math.floor((lo + hi) / 2), trial = await encode(mid);
          if (trial.size < smallest.size) { smallest = trial; smallestQ = mid; }
          if (trial.size <= targetBytes) { best = { blob: trial, quality: mid }; lo = mid + 1; }
          else hi = mid - 1;
        }
        blob = best ? best.blob : smallest;
        selectedQuality = best ? best.quality : smallestQ;
      }
      throwIfAborted(signal);
      actualFormat = MIME_TO_FORMAT[blob.type] || targetFormat;
      actualSpec = FORMAT_MAP[actualFormat];
      return {
        blob: blob, size: blob.size, width: canvas.width, height: canvas.height,
        mime: blob.type || actualSpec.mime, ext: actualSpec.ext, actualFormat: actualFormat,
        requestedFormat: requested, fallback: actualFormat !== requested, quality: actualSpec.lossy ? selectedQuality : null,
        targetSizeKB: targetKB, targetMet: targetBytes > 0 ? blob.size <= targetBytes : null
      };
    } finally { releaseCanvas(temporary); }
  }
  async function optimizeSource(source, optConfig, options) {
    var cfg = optConfig || {}, opts = options || {};
    throwIfAborted(opts.signal);
    var src = getSourceDimensions(source);
    var dims = computeResizeDimensions(src.width, src.height, cfg);
    var workCanvas = downscaleImage(source, dims.width, dims.height);
    try {
      var result = await encodeCanvas(workCanvas, cfg.format, cfg.qualityPct !== undefined ? cfg.qualityPct : cfg.quality, cfg.jpegBg,
        { signal: opts.signal, targetSizeKB: cfg.targetSizeKB });
      result.clamped = dims.clamped;
      return result;
    } finally { releaseCanvas(workCanvas); }
  }
  function formatBytes(bytes) {
    var n = Number(bytes);
    if (!isFinite(n) || n <= 0) return '0 B';
    var units = ['B', 'KB', 'MB', 'GB', 'TB'];
    var idx = 0, value = n;
    while (value >= 1024 && idx < units.length - 1) { value /= 1024; idx++; }
    return (idx === 0 || (idx === 1 && value >= 10) ? Math.round(value) : value.toFixed(1)) + ' ' + units[idx];
  }
  function formatFilename(origName, pattern, ext, index) {
    var raw = String(origName || '').trim();
    raw = raw.slice(Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\')) + 1);
    var dot = raw.lastIndexOf('.'), base = (dot > 0 ? raw.slice(0, dot) : raw) || 'image';
    var tpl = pattern === undefined || pattern === null || String(pattern).trim() === '' ? '{name}' : String(pattern).trim();
    var extension = String(ext || 'webp').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10) || 'webp';
    var stem = tpl.replace(/\{name\}/g, function () { return base; })
      .replace(/\{index\}/g, function () { return String(index === undefined || index === null ? 1 : index); })
      .replace(/\{ext\}/g, extension).replace(/[<>:"/\\|?*\x00-\x1F\x7F]/g, '-').trim().replace(/^[\s.]+|[\s.]+$/g, '');
    if (tpl.indexOf('{ext}') !== -1 && stem.toLowerCase().endsWith('.' + extension)) stem = stem.slice(0, -(extension.length + 1));
    if (!stem) stem = 'image';
    // Windows reserved basenames, archive compatibility and sensible path length.
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem)) stem = '_' + stem;
    // Most desktop filesystems limit a single filename to 255 UTF-8 bytes,
    // not characters. Reserve enough for the extension and ZIP collision suffix.
    var safeStem = '', bytes = 0;
    for (var ch of Array.from(stem).slice(0, 180)) {
      var code = ch.codePointAt(0), length = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
      if (bytes + length > 230) break;
      safeStem += ch; bytes += length;
    }
    stem = safeStem.replace(/[.\s]+$/, '') || 'image';
    return stem + '.' + extension;
  }
  SP.Optimizer = { supportsAvif: supportsAvif, supportsFormat: supportsFormat, clampCanvasDimensions: clampCanvasDimensions,
    computeResizeDimensions: computeResizeDimensions, downscaleImage: downscaleImage, encodeCanvas: encodeCanvas,
    optimizeSource: optimizeSource, formatBytes: formatBytes, formatFilename: formatFilename,
    releaseCanvas: releaseCanvas, throwIfAborted: throwIfAborted, abortError: abortError };
})(window);
