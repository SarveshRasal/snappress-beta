/*! SnapPress MiniZip — offline UTF-8 ZIP32 STORE archives, no dependencies. */
(function (global) {
  'use strict';
  var textEncoder = new TextEncoder(), MAX_U32 = 0xFFFFFFFF, CHUNK_SIZE = 1024 * 1024;
  var CRC_TABLE = new Uint32Array(256);
  for (var i = 0; i < 256; i++) {
    var c = i;
    for (var j = 0; j < 8; j++) c = (c & 1) ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    CRC_TABLE[i] = c >>> 0;
  }
  function updateCRC(crc, bytes) {
    for (var i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xFF];
    return crc;
  }
  function crc32(bytes) { return (updateCRC(0xFFFFFFFF, bytes) ^ 0xFFFFFFFF) >>> 0; }
  function throwIfAborted(signal) {
    if (signal && signal.aborted) { var err = new Error('ZIP export cancelled.'); err.name = 'AbortError'; throw err; }
  }
  function yieldToMain() { return new Promise(function (resolve) { setTimeout(resolve, 0); }); }
  function toDosDateTime(date) {
    if (!date || !isFinite(date.getTime())) date = new Date();
    var year = Math.max(1980, Math.min(2107, date.getFullYear()));
    return { time: ((date.getHours() & 0x1F) << 11) | ((date.getMinutes() & 0x3F) << 5) | ((date.getSeconds() >> 1) & 0x1F),
      date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate() };
  }
  function sanitizeName(name) {
    var parts = String(name || 'file').replace(/\\/g, '/').split('/').map(function (p) {
      return p.replace(/[<>:"|?*\x00-\x1F\x7F]/g, '-').trim().replace(/[.\s]+$/, '');
    }).filter(function (p) { return p && p !== '.' && p !== '..'; });
    return parts.length ? parts.join('/') : 'file';
  }
  function asBlob(payload) {
    if (payload instanceof Blob) return payload;
    if (payload instanceof ArrayBuffer || ArrayBuffer.isView(payload)) return new Blob([payload]);
    throw new TypeError('ZIP entry payload must be a Blob or binary buffer.');
  }
  async function createZipBlob(entries, options) {
    if (!Array.isArray(entries)) throw new TypeError('MiniZip expects an array of entries.');
    if (entries.length > 0xFFFF) throw new RangeError('ZIP32 supports at most 65,535 entries.');
    var opts = options || {}, signal = opts.signal, totalBytes = 0, processedBytes = 0, entriesDone = 0;
    function progress(name, done) {
      if (typeof opts.onProgress === 'function') {
        // Progress includes entry overhead even for zero-byte files. Reserve 100 until assembled.
        var pct = done ? 100 : Math.min(99, Math.floor(100 * (processedBytes + entriesDone) / Math.max(1, totalBytes + entries.length)));
        try { opts.onProgress(pct, name || null); } catch (_) {}
      }
    }
    throwIfAborted(signal);
    var seen = new Set();
    var prepared = entries.map(function (entry) {
      var name = sanitizeName(entry.name), key = name.normalize('NFC').toLowerCase();
      if (seen.has(key)) throw new Error('Duplicate ZIP entry: ' + name);
      seen.add(key);
      var nameBytes = textEncoder.encode(name), blob = asBlob(entry.blob);
      if (nameBytes.length > 0xFFFF) throw new RangeError('ZIP entry name is too long.');
      if (blob.size > MAX_U32) throw new RangeError('ZIP32 entry too large.');
      totalBytes += blob.size;
      return { name: name, nameBytes: nameBytes, blob: blob, lastModified: entry.lastModified };
    });
    var overhead = prepared.reduce(function (n, e) { return n + 76 + e.nameBytes.length * 2; }, 22);
    if (totalBytes + overhead > MAX_U32) throw new RangeError('ZIP32 archive exceeds the 4 GiB limit. Export in smaller batches.');
    progress(null, false);
    var localChunks = [], centralChunks = [], offset = 0, centralSize = 0;
    for (var i = 0; i < prepared.length; i++) {
      throwIfAborted(signal);
      var item = prepared[i], nameBytes = item.nameBytes, size = item.blob.size;
      var crc = 0xFFFFFFFF;
      // Checksum bounded chunks instead of reading every compressed file into a second full-size buffer.
      for (var start = 0; start < size; start += CHUNK_SIZE) {
        var bytes = new Uint8Array(await item.blob.slice(start, start + CHUNK_SIZE).arrayBuffer());
        throwIfAborted(signal);
        crc = updateCRC(crc, bytes); processedBytes += bytes.length;
        progress(item.name, false);
        await yieldToMain();
      }
      var checksum = (crc ^ 0xFFFFFFFF) >>> 0;
      var dos = toDosDateTime(item.lastModified ? new Date(item.lastModified) : new Date());
      var lfh = new ArrayBuffer(30 + nameBytes.length), lv = new DataView(lfh);
      lv.setUint32(0, 0x04034B50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true); lv.setUint16(10, dos.time, true); lv.setUint16(12, dos.date, true);
      lv.setUint32(14, checksum, true); lv.setUint32(18, size, true); lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true); lv.setUint16(28, 0, true); new Uint8Array(lfh, 30).set(nameBytes);
      var cdh = new ArrayBuffer(46 + nameBytes.length), cv = new DataView(cdh);
      cv.setUint32(0, 0x02014B50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true); cv.setUint16(12, dos.time, true); cv.setUint16(14, dos.date, true);
      cv.setUint32(16, checksum, true); cv.setUint32(20, size, true); cv.setUint32(24, size, true); cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true); new Uint8Array(cdh, 46).set(nameBytes);
      // Blob parts refer to existing image bytes; no accumulating large copied byte arrays.
      localChunks.push(lfh, item.blob); centralChunks.push(cdh);
      offset += lfh.byteLength + size; centralSize += cdh.byteLength;
      entriesDone++; progress(item.name, false);
      await yieldToMain();
    }
    throwIfAborted(signal);
    var eocd = new ArrayBuffer(22), ev = new DataView(eocd);
    ev.setUint32(0, 0x06054B50, true); ev.setUint16(8, prepared.length, true); ev.setUint16(10, prepared.length, true);
    ev.setUint32(12, centralSize, true); ev.setUint32(16, offset, true);
    var archive = new Blob(localChunks.concat(centralChunks, [eocd]), { type: 'application/zip' });
    progress(null, true); return archive;
  }
  global.SP = global.SP || {};
  global.SP.MiniZip = { createZipBlob: createZipBlob, crc32: crc32 };
})(typeof window !== 'undefined' ? window : globalThis);
