/** SnapPress — safe local decoding, batched processing, clipboard PNG and ZIP export. */
(function (global) {
  'use strict';
  var SP = global.SP = global.SP || {};
  var THUMB_SIZE = 160;
  var MAX_INPUT_BYTES = 128 * 1024 * 1024;
  var MAX_INPUT_PIXELS = 64000000;
  var DEFAULT_CONCURRENCY = 2;
  var MIME_TO_EXT = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif', 'image/bmp': 'bmp', 'image/svg+xml': 'svg' };
  var IMAGE_EXT = /\.(png|jpe?g|webp|avif|gif|bmp|svg|ico|heic|heif|tiff?)$/i;
  var _idCounter = 0, _operation = null;
  var references = new WeakMap(), referenceId = 0;

  function abortError() { return SP.Optimizer.abortError(); }
  function throwIfAborted(signal) { SP.Optimizer.throwIfAborted(signal); }
  function yieldToMain() { return new Promise(function (resolve) { setTimeout(resolve, 0); }); }
  function safeRevokeUrl(url) { if (typeof url === 'string' && url.indexOf('blob:') === 0) { try { global.URL.revokeObjectURL(url); } catch (_) {} } }
  function releaseSource(source) {
    if (!source) return;
    if (typeof source.close === 'function') { try { source.close(); } catch (_) {} }
    else if (source.tagName === 'CANVAS') SP.Optimizer.releaseCanvas(source);
  }
  function acceptsFile(file) {
    if (!file || !(file.size > 0)) return false;
    var mime = typeof file.type === 'string' ? file.type.toLowerCase() : '';
    return mime.indexOf('image/') === 0 || ((!mime || mime === 'application/octet-stream') && IMAGE_EXT.test(file.name || ''));
  }
  // Read bounded headers of common raster formats before allocating decoded pixels.
  // Unknown or unusual encodings are still checked after browser decoding.
  async function probeImageDimensions(file) {
    if (!file || typeof file.slice !== 'function') return null;
    var bytes = new Uint8Array(await file.slice(0, 1024 * 1024).arrayBuffer());
    if (bytes.length < 10) return null;
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var at = function (p, ascii) { return p + ascii.length <= bytes.length && Array.from(ascii).every(function (ch,i) { return bytes[p+i] === ch.charCodeAt(0); }); };
    var dims = function (width,height) { return width > 0 && height > 0 ? { width: width, height: height } : null; };
    if (bytes.length >= 24 && bytes[0] === 137 && at(1,'PNG') && at(12,'IHDR')) return dims(dv.getUint32(16), dv.getUint32(20));
    if (at(0,'GIF87a') || at(0,'GIF89a')) return dims(dv.getUint16(6,true), dv.getUint16(8,true));
    if (bytes.length >= 26 && at(0,'BM')) {
      if (dv.getUint32(14,true) === 12) return dims(dv.getUint16(18,true), dv.getUint16(20,true));
      return dims(dv.getInt32(18,true),Math.abs(dv.getInt32(22,true)));
    }
    if (bytes.length >= 30 && at(0,'RIFF') && at(8,'WEBP')) {
      var read24 = function(i) { return bytes[i] | bytes[i+1]<<8 | bytes[i+2]<<16; };
      if (at(12,'VP8X')) return dims(1+read24(24),1+read24(27));
      if (at(12,'VP8 ') && bytes[23]===0x9d && bytes[24]===1 && bytes[25]===0x2a) return dims(dv.getUint16(26,true)&0x3fff,dv.getUint16(28,true)&0x3fff);
      if (at(12,'VP8L') && bytes[20]===0x2f) { var packed=dv.getUint32(21,true); return dims(1+(packed&0x3fff),1+((packed>>>14)&0x3fff)); }
    }
    if (bytes[0]===0xff && bytes[1]===0xd8) {
      var i=2;
      while (i+3 < bytes.length) {
        if (bytes[i++]!==0xff) break;
        while (i<bytes.length && bytes[i]===0xff) i++;
        var marker=bytes[i++];
        if (marker===0xda || marker===0xd9 || i+1>=bytes.length) break;
        if (marker===1 || (marker>=0xd0 && marker<=0xd7)) continue;
        var len=dv.getUint16(i);
        if (len<2 || i+len>bytes.length) break;
        if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].indexOf(marker)!==-1 && len>=7) return dims(dv.getUint16(i+5),dv.getUint16(i+3));
        i+=len;
      }
    }
    return null;
  }
  async function validateInput(file) {
    if (!acceptsFile(file)) throw new Error('Unsupported or empty image file.');
    if (file.size > MAX_INPUT_BYTES) throw new Error('Image is too large (128 MB maximum).');
    var header;
    try { header = await (SP.Renderer && SP.Renderer.inspectImageDimensions ? SP.Renderer.inspectImageDimensions(file) : probeImageDimensions(file)); } catch (_) { /* browser decoder will validate malformed files */ }
    if (header && header.width * header.height > MAX_INPUT_PIXELS) throw new Error('Image exceeds the 64 megapixel safety limit.');
    return header;
  }
  function generateId() {
    _idCounter++;
    return typeof global.crypto !== 'undefined' && typeof global.crypto.randomUUID === 'function' ? global.crypto.randomUUID() : 'sp_' + Date.now().toString(36) + '_' + _idCounter.toString(36);
  }
  function createThumbnailUrl(source, width, height) {
    return new Promise(function (resolve) {
      var canvas;
      try {
        var scale = Math.min(1, THUMB_SIZE / Math.max(width, height));
        canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
        var ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Thumbnail unavailable');
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(function (blob) {
          SP.Optimizer.releaseCanvas(canvas);
          try { resolve(blob ? global.URL.createObjectURL(blob) : null); } catch (_) { resolve(null); }
        }, 'image/webp', 0.72);
      } catch (_) { SP.Optimizer.releaseCanvas(canvas); resolve(null); }
    });
  }
  function decodeWithImageElement(blob) {
    return new Promise(function (resolve, reject) {
      var url;
      try {
        url = global.URL.createObjectURL(blob);
        var img = new Image(); img.decoding = 'async';
        img.onload = function () { img.onload = img.onerror = null; resolve({ bitmap: img, width: img.naturalWidth || img.width, height: img.naturalHeight || img.height, _sourceUrl: url }); };
        img.onerror = function () { img.onload = img.onerror = null; safeRevokeUrl(url); reject(new Error('Image could not be decoded by this browser.')); };
        img.src = url;
      } catch (err) { safeRevokeUrl(url); reject(err); }
    });
  }
  async function decodeBlob(blob) {
    if (typeof global.createImageBitmap === 'function') {
      try {
        var bmp = await global.createImageBitmap(blob);
        return { bitmap: bmp, width: bmp.width, height: bmp.height, _sourceUrl: null };
      } catch (_) { /* HEIC/other OS formats may instead decode via an image element. */ }
    }
    return decodeWithImageElement(blob);
  }
  function isGif(file) { return file.type === 'image/gif' || /\.gif$/i.test(file.name || ''); }
  async function decodeFile(file) {
    await validateInput(file);
    var decoded = await decodeBlob(file);
    try {
      if (!decoded.width || !decoded.height) throw new Error('Image has invalid dimensions.');
      if (decoded.width * decoded.height > MAX_INPUT_PIXELS) throw new Error('Image exceeds the 64 megapixel safety limit.');
      // ImageBitmap snapshots the first GIF frame. Older browser fallback may otherwise animate.
      if (isGif(file) && decoded._sourceUrl) {
        var frame = SP.Optimizer.downscaleImage(decoded.bitmap, decoded.width, decoded.height);
        safeRevokeUrl(decoded._sourceUrl);
        decoded = { bitmap: frame, width: frame.width, height: frame.height, _sourceUrl: null };
      }
      decoded.thumbnailUrl = await createThumbnailUrl(decoded.bitmap, decoded.width, decoded.height);
      return decoded;
    } catch (err) { releaseSource(decoded.bitmap); safeRevokeUrl(decoded._sourceUrl); throw err; }
  }
  async function createItemFromFile(file) {
    if (!acceptsFile(file)) throw new Error('Unsupported or empty image file: ' + (file && file.name || 'file'));
    var decoded = await decodeFile(file);
    return {
      id: generateId(), file: file, name: file.name || 'image.png', originalSize: file.size || 0,
      width: decoded.width, height: decoded.height, bitmap: decoded.bitmap, thumbnailUrl: decoded.thumbnailUrl,
      status: 'ready', outputBlob: null, outputSize: null, savedPct: null, outputResult: null, outputKey: null,
      error: null, annotations: [], crop: null, isAnimatedGif: isGif(file), _sourceUrl: decoded._sourceUrl,
      _generation: 0, _processingCount: 0, _disposed: false
    };
  }
  function cloneValue(value) {
    if (Array.isArray(value)) return value.map(cloneValue);
    if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
      var out = {}; Object.keys(value).forEach(function (k) { out[k] = cloneValue(value[k]); }); return out;
    }
    return value;
  }
  function snapshotSettings(state) {
    var st = state || {};
    return { mode: st.mode || 'beautify', beautify: cloneValue(st.beautify || {}), optimize: cloneValue(st.optimize || {}) };
  }
  function snapshotEdits(item) { return { annotations: cloneValue(item.annotations || []), crop: cloneValue(item.crop || null) }; }
  function usesBeautified(st) { return st.mode === 'beautify' || st.optimize.sourceMode === 'beautified'; }
  function makeOutputKey(settings, edits) {
    var copy = snapshotSettings(settings);
    if (!usesBeautified(copy)) copy.beautify = null;
    else if (copy.beautify) delete copy.beautify.presetId;
    if (copy.mode === 'beautify') copy.optimize = null;
    else delete copy.optimize.filenamePattern;
    return JSON.stringify([copy, edits], function (_, value) {
      if (value && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) {
        if (!references.has(value)) references.set(value, ++referenceId);
        return { objectRef: references.get(value) };
      }
      return value;
    });
  }
  function clearOutput(item, status) {
    item.status = status || 'ready'; item.error = null;
    item.outputBlob = item.outputSize = item.savedPct = item.outputResult = item.outputKey = null;
  }
  function invalidateOutputs(items) {
    (Array.isArray(items) ? items : [items]).forEach(function (item) {
      if (!item || item._disposed) return;
      item._generation = (item._generation || 0) + 1; clearOutput(item);
    });
  }
  function calcSavedPct(originalSize, outputSize) {
    return originalSize > 0 && typeof outputSize === 'number' ? Math.round((1 - outputSize / originalSize) * 100) : 0;
  }
  function renderPipelineSource(item, settings, edits) {
    if (usesBeautified(settings)) return SP.Renderer.renderBeautified(item.bitmap, settings.beautify, edits);
    if ((edits.annotations && edits.annotations.length) || edits.crop) {
      if (typeof SP.Renderer.renderAnnotated !== 'function') throw new Error('The annotation renderer could not be loaded.');
      return SP.Renderer.renderAnnotated(item.bitmap, edits.annotations, edits.crop);
    }
    return item.bitmap;
  }
  function finalDispose(item) {
    releaseSource(item.bitmap); item.bitmap = null;
    safeRevokeUrl(item.thumbnailUrl); safeRevokeUrl(item._sourceUrl);
    item.thumbnailUrl = item._sourceUrl = null; item.file = null;
  }
  async function processSingleItem(item, state, options) {
    var opts = options || {}, signal = opts.signal;
    throwIfAborted(signal);
    if (!item || !item.bitmap || item._disposed) {
      if (item) { clearOutput(item, 'error'); item.error = 'Image source is unavailable.'; }
      return item;
    }
    var settings = snapshotSettings(state), edits = opts.itemEdits || snapshotEdits(item);
    var outputKey = makeOutputKey(settings, edits);
    if (item.status === 'done' && item.outputBlob && item.outputKey === outputKey) return item;
    var generation = item._generation = (item._generation || 0) + 1;
    item._processingCount = (item._processingCount || 0) + 1;
    clearOutput(item, 'processing');
    var source = null;
    try {
      // Keep the job's style and annotations frozen even if the studio changes during async encoding.
      source = renderPipelineSource(item, settings, edits);
      var result = settings.mode === 'beautify'
        ? await SP.Optimizer.encodeCanvas(source, 'png', 100, null, { signal: signal })
        : await SP.Optimizer.optimizeSource(source, settings.optimize, { signal: signal });
      throwIfAborted(signal);
      if (item._disposed || item._generation !== generation) throw abortError();
      item.outputBlob = result.blob; item.outputSize = result.size; item.savedPct = calcSavedPct(item.originalSize, result.size);
      item.outputResult = result; item.outputKey = outputKey; item.status = 'done';
    } catch (err) {
      if (item._generation === generation && !item._disposed) {
        clearOutput(item, err.name === 'AbortError' ? 'ready' : 'error');
        if (err.name !== 'AbortError') item.error = err.message || String(err);
      }
      if (err.name === 'AbortError') throw err;
    } finally {
      if (source && source !== item.bitmap) releaseSource(source);
      item._processingCount--;
      if (item._disposed && !item._processingCount) finalDispose(item);
    }
    return item;
  }
  function startOperation(signal) {
    var controller = new AbortController();
    var linked = function () { controller.abort(); };
    if (signal) {
      if (signal.aborted) controller.abort(); else signal.addEventListener('abort', linked, { once: true });
    }
    _operation = controller;
    return { signal: controller.signal, finish: function () { if (_operation === controller) _operation = null; if (signal) signal.removeEventListener('abort', linked); } };
  }
  function cancel() { if (_operation) { _operation.abort(); return true; } return false; }
  async function processQueue(items, state, onProgress, options) {
    var list = Array.isArray(items) ? items.slice() : [], opts = options || {};
    if (!list.length) return list;
    var operation = startOperation(opts.signal), settings = snapshotSettings(state);
    var edits = list.map(snapshotEdits), total = list.length, cursor = 0, done = 0;
    var concurrency = Math.min(total, Math.max(1, Math.min(3, Math.floor(Number(opts.concurrency) || DEFAULT_CONCURRENCY))));
    // Even a small source can be rendered onto a large exact backdrop. Serialize
    // those jobs too, since each worker holds decoded and rendering/encoding surfaces.
    if (list.some(function (item, index) {
      if (item.width * item.height > 12000000) return true;
      if (usesBeautified(settings) && SP.Renderer && typeof SP.Renderer.computeCanvasSize === 'function') {
        var size = SP.Renderer.computeCanvasSize(item.width, item.height, settings.beautify, { crop: edits[index].crop });
        return size.width * size.height > 12000000;
      }
      return false;
    }) || settings.optimize.targetSizeKB > 0) concurrency = 1;
    var failure = null;
    async function worker() {
      while (cursor < total && !operation.signal.aborted && !failure) {
        var idx = cursor++, item = list[idx];
        try { await processSingleItem(item, settings, { signal: operation.signal, itemEdits: edits[idx] }); }
        catch (err) { failure = err; break; }
        done++;
        if (typeof onProgress === 'function') { try { onProgress(done, total, item); } catch (_) {} }
        await yieldToMain();
      }
    }
    try {
      throwIfAborted(operation.signal);
      var workers = []; for (var n = 0; n < concurrency; n++) workers.push(worker());
      await Promise.all(workers);
      throwIfAborted(operation.signal);
      if (failure) throw failure;
      return list;
    } finally { operation.finish(); }
  }
  function resolveExtension(item, optConfig) {
    if (item && item.outputResult && item.outputResult.ext) return item.outputResult.ext;
    var fmt = item && item.outputBlob && item.outputBlob.type || optConfig && optConfig.format || 'png';
    if (MIME_TO_EXT[fmt]) return MIME_TO_EXT[fmt];
    if (fmt === 'jpeg') return 'jpg';
    if (/^(png|jpg|webp|avif)$/.test(fmt)) return fmt;
    return 'png';
  }
  function getExportFilename(item, settings, index) {
    var cfg = settings && settings.optimize ? settings.optimize : settings || {};
    return SP.Optimizer.formatFilename(item.name, cfg.filenamePattern || '{name}-snappress', resolveExtension(item, cfg), index);
  }
  function uniqueFilename(desired, used) {
    var key = desired.toLowerCase().normalize('NFC');
    if (!used.has(key)) { used.add(key); return desired; }
    var dot = desired.lastIndexOf('.'), stem = dot > 0 ? desired.slice(0, dot) : desired, ext = dot > 0 ? desired.slice(dot) : '', i = 2;
    while (true) {
      var candidate = stem + '-' + i++ + ext;
      key = candidate.toLowerCase().normalize('NFC');
      if (!used.has(key)) { used.add(key); return candidate; }
    }
  }
  async function exportZip(processedItems, optConfig, onProgress, options) {
    var list = Array.isArray(processedItems) ? processedItems : [], used = new Set(), entries = [];
    list.forEach(function (item, index) {
      if (item && item.status === 'done' && item.outputBlob) entries.push({ name: uniqueFilename(getExportFilename(item, optConfig, index + 1), used), blob: item.outputBlob });
    });
    if (!entries.length) throw new Error('No processed images are available to export.');
    if (!SP.MiniZip || typeof SP.MiniZip.createZipBlob !== 'function') throw new Error('Offline ZIP packager is unavailable.');
    var op = startOperation(options && options.signal);
    try { return await SP.MiniZip.createZipBlob(entries, { signal: op.signal, onProgress: onProgress }); }
    finally { op.finish(); }
  }
  async function toClipboardPNG(item, state, options) {
    var opts = options || {}, signal = opts.signal;
    await processSingleItem(item, state, opts);
    throwIfAborted(signal);
    if (item.status !== 'done' || !item.outputBlob) throw new Error(item.error || 'No encoded image available.');
    if (item.outputBlob.type === 'image/png') return item.outputBlob;
    // Decode the actual compressed output first: clipboard receives the exact selected resize/quality/alpha treatment.
    var decoded = await decodeBlob(item.outputBlob), canvas = null;
    try {
      throwIfAborted(signal);
      canvas = SP.Optimizer.downscaleImage(decoded.bitmap, decoded.width, decoded.height);
      return (await SP.Optimizer.encodeCanvas(canvas, 'png', 100, null, { signal: signal })).blob;
    } finally { releaseSource(canvas); releaseSource(decoded.bitmap); safeRevokeUrl(decoded._sourceUrl); }
  }
  function disposeItem(item) {
    if (!item || item._disposed) return;
    item._disposed = true;
    item._generation = (item._generation || 0) + 1;
    clearOutput(item);
    if (!item._processingCount) finalDispose(item);
  }
  SP.Batch = { acceptsFile: acceptsFile, validateInput: validateInput, probeImageDimensions: probeImageDimensions, decodeFile: decodeFile, createItemFromFile: createItemFromFile,
    processSingleItem: processSingleItem, processQueue: processQueue, exportZip: exportZip, disposeItem: disposeItem,
    snapshotSettings: snapshotSettings, getExportFilename: getExportFilename, invalidateOutputs: invalidateOutputs,
    toClipboardPNG: toClipboardPNG, cancel: cancel, MAX_INPUT_BYTES: MAX_INPUT_BYTES, MAX_INPUT_PIXELS: MAX_INPUT_PIXELS };
})(window);
