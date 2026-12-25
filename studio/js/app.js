/**
 * SnapPress v2.2.1-beta.3 — js/app.js
 * App bootstrapper, drag-and-drop, clipboard paste, procedural sample screenshot,
 * export/copy/ZIP handlers, and non-intrusive Buy Me a Coffee tip banner.
 */
(function (window, document) {
  'use strict';

  var SP = (window.SP = window.SP || {});

  var BUY_ME_A_COFFEE_URL = 'https://buymeacoffee.com/sarveshrasal';
  var TIP_DISMISSED_SESSION_KEY = 'snappress_tip_dismissed';

  var dragDepth = 0;
  var importRunning = false;
  var exportController = null;
  var pendingInstall = null;
  var workspaceDirty = false;
  var trackingWorkspace = false;
  function hasWorkspace(){
    var state=SP.State.get();return Boolean(state.queue.length||(SP.Compose&&SP.Compose.get().layers.length));
  }
  function onBeforeUnload(event){
    if(!workspaceDirty||!hasWorkspace())return;
    event.preventDefault();event.returnValue='';
  }
  function setWorkspaceDirty(value){
    var next=Boolean(value);if(next===workspaceDirty)return;
    workspaceDirty=next;
    // Register only while unsaved work exists, rather than keeping a permanent
    // beforeunload handler (which can interfere with browser back/forward cache).
    if(next)window.addEventListener('beforeunload',onBeforeUnload);
    else if(window.removeEventListener)window.removeEventListener('beforeunload',onBeforeUnload);
  }
  function trackWorkspace(){
    if(trackingWorkspace||!SP.State.subscribe)return;
    trackingWorkspace=true;
    SP.State.subscribe(function(state,meta){
      if(!meta||!['queue','beautify','optimize','annotations','composition','mode'].includes(meta.scope))return;
      if(meta.reason==='select'||meta.reason==='commit')return;
      setWorkspaceDirty(hasWorkspace());
    });
  }

  function busy() { return SP.State.get().busy || importRunning; }
  function setExportBusy(active) {
    SP.State.setBusy(active);
    var cancel = byId('btn-cancel-export');
    if (cancel) { cancel.hidden = !active; cancel.disabled = false; }
  }
  function cancelExport() {
    if (exportController) {
      exportController.abort();
      var cancel = byId('btn-cancel-export');
      if (cancel) cancel.disabled = true;
    }
    if (SP.Batch.cancel) SP.Batch.cancel();
  }
  function isAbort(err) { return err && (err.name === 'AbortError' || exportController && exportController.signal.aborted); }
  function errorMessage(err, fallback) { return isAbort(err) ? 'Export cancelled.' : (err && err.message || fallback); }


  function byId(id) { return document.getElementById(id); }

  function notify(msg, type, opts) {
    if (SP.UI && typeof SP.UI.toast === 'function') {
      SP.UI.toast(msg, type, opts);
    }
  }

  function triggerDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function applyTheme(theme) {
    var normalized = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', normalized);
    if (SP.State && typeof SP.State.setTheme === 'function') {
      SP.State.setTheme(normalized);
    }
    var toggle = byId('theme-toggle');
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(normalized === 'light'));
      toggle.setAttribute('aria-label', normalized === 'light' ? 'Switch to dark theme' : 'Switch to light theme');
    }
  }

  async function ingestFiles(fileList) {
    if (busy()) { notify('Please wait for the current operation to finish.', 'warning'); return; }
    var files = Array.from(fileList || []);
    if (!files.length) return;
    var supported = files.filter(function(file) { return SP.Batch.acceptsFile ? SP.Batch.acceptsFile(file) : file.type.indexOf('image/') === 0; });
    if (!supported.length) { notify('No supported image files found. Choose PNG, JPEG, WebP, GIF, BMP, or AVIF.', 'warning'); return; }
    var created = [], skipped = files.length - supported.length, failures = [];
    var pixels=SP.State.get().queue.reduce(function(sum,it){return sum+it.width*it.height;},0);
    var pixelLimit=SP.Projects.queuePixelLimit();
    importRunning = true;
    SP.State.setBusy(true);
    SP.UI.setProgress(0,true);
    try {
      for (var i=0;i<supported.length;i++) {
        try {
          var item=await SP.Batch.createItemFromFile(supported[i]);
          if(pixels+item.width*item.height>pixelLimit){SP.Batch.disposeItem(item);throw new Error('Workspace memory limit reached. Export and clear some images before importing more.');}
          pixels+=item.width*item.height;
          item.annotations = item.annotations || [];
          item.crop = item.crop || null;
          created.push(item);
        } catch(err) { skipped++; failures.push(supported[i].name + ': ' + err.message); }
        SP.UI.setProgress(Math.round((i+1)/supported.length*100), true);
      }
      if(created.length){
        SP.State.addQueueItems(created);
        SP.State.setActiveId(created[created.length-1].id);
      }
      var message=created.length?'Added '+created.length+(created.length===1?' image':' images'):'No images could be decoded';
      if(skipped)message+=' · '+skipped+' skipped';
      if(failures.length)message+=' — '+failures[0];
      var state=SP.State.get(), totalPixels=state.queue.reduce(function(sum,it){return sum+it.width*it.height;},0);
      if(state.queue.length>50 || totalPixels>100000000)message+=' · Large queue: consider exporting in smaller batches.';
      if(created.some(function(it){return it.isAnimatedGif;}))message+=' · Animated GIFs export as static first frames.';
      notify(message,skipped?'warning':'success',{duration:5500});
    } finally {
      importRunning=false; SP.UI.setProgress(0,false);SP.State.setBusy(false);
      if(created.length&&SP.State.get().mode==='compose'&&SP.Compose&&SP.Compose.addAll){
        try{
          var layers=SP.Compose.get().layers;
          // A template slot is intentionally filled from the source queue.
          // Importing its screenshot must not add a duplicate floating layer.
          if(SP.CreativeTemplates&&SP.CreativeTemplates.isSlot&&layers.some(function(layer){return layer.visible&&!layer.locked&&SP.CreativeTemplates.isSlot(layer);})){
            notify('Images ready in Sources. Select a vacant screenshot slot, then use Fill selected screenshot slot in Designs.','info',{duration:7000});
          }else{
            var occupied=layers.map(function(layer){return layer.sourceId;});
            var newIds=created.filter(function(item){return !occupied.includes(item.id);}).map(function(item){return item.id;});
            if(newIds.length){var added=SP.Compose.addAll(newIds);if(Array.isArray(added)&&added.length<newIds.length)notify('Some images remain available as sources because the composition layer limit was reached.','warning');}
          }
        }catch(err){notify('Images imported as sources. '+(err.message||'Use Add layer to place them on the canvas.'),'warning');}
      }
    }
  }

  async function pasteImage() {
    if (busy()) return;
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      notify('Use Cmd/Ctrl + V to paste, or choose an image file.','info');
      return;
    }
    try {
      var entries = await navigator.clipboard.read(), files = [];
      for(var i=0;i<entries.length;i++){
        var type=entries[i].types.find(function(t){return t.indexOf('image/')===0;});
        if(!type)continue;
        var blob=await entries[i].getType(type),extension=type.split('/')[1].replace('jpeg','jpg');
        files.push(new File([blob],'pasted-'+Date.now()+'-'+(i+1)+'.'+extension,{type:type}));
      }
      if(!files.length){notify('Your clipboard does not contain an image.','warning');return;}
      await ingestFiles(files);
    }catch(err){notify('Clipboard read unavailable. Use Cmd/Ctrl + V or choose files.','warning');}
  }

  /**
   * Procedurally draws a crisp 1280x760 sample SaaS analytics dashboard screenshot
   * so users can test SnapPress in 1 click without needing a file ready.
   */
  function loadSampleScreenshot() {
    if (busy()) return;
    var w = 1280;
    var h = 760;
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    var ctx = c.getContext('2d');

    // Background
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, w, h);

    // Sidebar
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(0, 0, 220, h);
    ctx.fillStyle = '#3B82F6';
    SP.Renderer.roundedRectPath(ctx, 24, 28, 32, 32, 8);
    ctx.fill();
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 18px "Avenir Next", system-ui, sans-serif';
    ctx.fillText('PulseOps', 68, 50);

    var navItems = ['Overview', 'Revenue', 'Customers', 'Funnels', 'Automations', 'Settings'];
    navItems.forEach(function (label, idx) {
      var y = 104 + idx * 46;
      if (idx === 0) {
        ctx.fillStyle = 'rgba(59, 130, 246, 0.2)';
        SP.Renderer.roundedRectPath(ctx, 16, y - 22, 188, 36, 8);
        ctx.fill();
        ctx.fillStyle = '#60A5FA';
      } else {
        ctx.fillStyle = '#94A3B8';
      }
      ctx.font = '500 14px "Avenir Next", system-ui, sans-serif';
      ctx.fillText(label, 34, y);
    });

    // Header
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 26px "Avenir Next", system-ui, sans-serif';
    ctx.fillText('Monthly Revenue Overview', 260, 62);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '400 14px "Avenir Next", system-ui, sans-serif';
    ctx.fillText('Real-time snapshot across global regions · Updated 2m ago', 260, 88);

    // KPI Cards
    var kpis = [
      { label: 'MRR', val: '$142,800', delta: '+18.4%' },
      { label: 'Active Teams', val: '4,218', delta: '+11.2%' },
      { label: 'Net Retention', val: '124%', delta: '+3.1%' }
    ];
    kpis.forEach(function (k, i) {
      var x = 260 + i * 330;
      var y = 122;
      ctx.fillStyle = '#1E293B';
      SP.Renderer.roundedRectPath(ctx, x, y, 306, 120, 14);
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 13px "Avenir Next", system-ui, sans-serif';
      ctx.fillText(k.label, x + 22, y + 36);
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '700 32px "Avenir Next", system-ui, sans-serif';
      ctx.fillText(k.val, x + 22, y + 78);
      ctx.fillStyle = '#34D399';
      ctx.font = '600 13px ui-monospace, monospace';
      ctx.fillText(k.delta + ' vs last month', x + 22, y + 102);
    });

    // Chart Card
    ctx.fillStyle = '#1E293B';
    SP.Renderer.roundedRectPath(ctx, 260, 272, 966, 440, 16);
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 17px "Avenir Next", system-ui, sans-serif';
    ctx.fillText('Recurring Revenue Trend (Last 12 Months)', 290, 314);

    // Grid lines
    for (var g = 0; g < 5; g++) {
      var gy = 360 + g * 72;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.beginPath();
      ctx.moveTo(290, gy);
      ctx.lineTo(1196, gy);
      ctx.stroke();
    }

    // Bars + Line
    var pts = [42, 54, 49, 64, 72, 69, 86, 94, 102, 118, 129, 143];
    pts.forEach(function (val, idx) {
      var bx = 310 + idx * 74;
      var bh = (val / 155) * 270;
      var by = 648 - bh;
      var grad = ctx.createLinearGradient(0, by, 0, 648);
      grad.addColorStop(0, '#3B82F6');
      grad.addColorStop(1, 'rgba(59, 130, 246, 0.25)');
      ctx.fillStyle = grad;
      SP.Renderer.roundedRectPath(ctx, bx, by, 42, bh, 6);
      ctx.fill();
    });

    c.toBlob(function (blob) {
      if (!blob) return;
      var file = new File([blob], 'sample-saas-dashboard.png', { type: 'image/png' });
      ingestFiles([file]);
    }, 'image/png');
  }

  function maybeShowTipBanner(savedBytes) {
    try {
      if (sessionStorage.getItem(TIP_DISMISSED_SESSION_KEY) === '1') return;
    } catch (_) {}

    var count = SP.State.incrementExportCount(1);
    if (count % 3 !== 0) return;

    var msg = savedBytes > 1024
      ? 'SnapPress just saved you ' + SP.Optimizer.formatBytes(savedBytes) + ' locally. Enjoying the free tool?'
      : 'Enjoying SnapPress? Keep it free and fast with a coffee.';

    notify(msg, 'info', {
      duration: 9000,
      linkHref: BUY_ME_A_COFFEE_URL,
      linkLabel: 'Buy me a coffee',
      onDismiss: function () {
        try { sessionStorage.setItem(TIP_DISMISSED_SESSION_KEY, '1'); } catch (_) {}
      }
    });
  }

  function exportSettings() {
    var state=SP.State.get();
    return SP.Batch.snapshotSettings ? SP.Batch.snapshotSettings(state) : state;
  }
  // Compose is a separate scene workflow; it never changes the queue's individual exports.
  function compositionReady() {
    return SP.Compose && SP.Compose.get && (SP.Compose.hasRenderableLayers?SP.Compose.hasRenderableLayers():SP.Compose.get().layers.some(function(layer){return layer.visible!==false&&layer.opacity!==0;}));
  }

  // Use exactly the same CPU-rendered composition for download and clipboard.
  // Encode the requested format (including JPEG backing / fallback / target size).
  async function encodeComposition(settings, scene, signal) {
    SP.Optimizer.throwIfAborted(signal);
    var canvas=SP.Compose.render(scene,{strict:true,beautify:settings.beautify,queue:SP.State.get().queue});
    try{
      return await SP.Optimizer.encodeCanvas(canvas,settings.optimize.format,settings.optimize.quality,
        settings.optimize.jpegBg,{signal:signal,targetSizeKB:settings.optimize.targetSizeKB});
    }finally{SP.Optimizer.releaseCanvas(canvas);}
  }

  async function compositionClipboardPNG(settings,scene,signal) {
    var result=await encodeComposition(settings,scene,signal);
    if(result.blob.type==='image/png')return result.blob;
    var bitmap=null,url=null,canvas=null;
    try{
      // Re-decode the actual output, not the uncompressed source.
      if(window.createImageBitmap){try{bitmap=await window.createImageBitmap(result.blob);}catch(_){}}
      if(!bitmap){url=URL.createObjectURL(result.blob);bitmap=await new Promise(function(resolve,reject){
        var img=new Image();img.onload=function(){resolve(img);};img.onerror=function(){reject(new Error('Cannot decode composition output.'));};img.src=url;
      });}
      SP.Optimizer.throwIfAborted(signal);
      canvas=SP.Optimizer.downscaleImage(bitmap,bitmap.width||bitmap.naturalWidth,bitmap.height||bitmap.naturalHeight);
      return (await SP.Optimizer.encodeCanvas(canvas,'png',100,null,{signal:signal})).blob;
    }finally{
      if(bitmap&&typeof bitmap.close==='function')bitmap.close();
      if(url)URL.revokeObjectURL(url);
      if(canvas)SP.Optimizer.releaseCanvas(canvas);
    }
  }

  async function downloadComposition() {
    if(busy())return;
    if(!compositionReady()){notify('Add a visible screenshot layer, or restore a missing source, before exporting.','warning');return;}
    var settings=exportSettings(),scene=JSON.parse(JSON.stringify(SP.Compose.get()));
    exportController=new AbortController();var signal=exportController.signal;
    try{
      setExportBusy(true);SP.UI.setProgress(10,true);
      var result=await encodeComposition(settings,scene,signal);
      SP.Optimizer.throwIfAborted(signal);
      SP.UI.setProgress(100,true);
      var filename=SP.Optimizer.formatFilename('composition.png',settings.optimize.filenamePattern,result.ext,1);
      triggerDownload(result.blob,filename);
      notify('Downloaded '+filename+(result.fallback?' · '+result.actualFormat.toUpperCase()+' fallback':'')+(result.targetMet===false?' · size target not reached':''),result.targetMet===false?'warning':'success');
      maybeShowTipBanner(0);
    }catch(err){notify(errorMessage(err,'Composition export failed'),isAbort(err)?'info':'error');}
    finally{exportController=null;SP.UI.setProgress(0,false);setExportBusy(false);}
  }

  async function copyComposition() {
    if(busy())return;
    if(!compositionReady()){notify('Add a visible screenshot layer, or restore a missing source, before exporting.','warning');return;}
    if(!navigator.clipboard||typeof window.ClipboardItem==='undefined'){notify('Image clipboard write is unavailable here. Use Download instead.','warning');return;}
    var settings=exportSettings(),scene=JSON.parse(JSON.stringify(SP.Compose.get()));
    exportController=new AbortController();var signal=exportController.signal;
    try{
      setExportBusy(true);
      // Defer rendering so clipboard.write runs under the click's user activation.
      var png=Promise.resolve().then(function(){return compositionClipboardPNG(settings,scene,signal);});
      png.catch(function(){});
      await navigator.clipboard.write([new window.ClipboardItem({'image/png':png})]);
      SP.Optimizer.throwIfAborted(signal);
      notify('Copied composition as PNG','success');maybeShowTipBanner(0);
    }catch(err){var cancelled=isAbort(err);if(exportController)exportController.abort();notify(cancelled?'Copy cancelled.':(err.message||'Clipboard copy failed. Try Download.'),'warning');}
    finally{exportController=null;setExportBusy(false);}
  }

  async function downloadActive() {
    if(SP.State.get().mode==='compose')return downloadComposition();
    var active=SP.State.getActiveItem();
    if(!active||busy())return;
    var settings=exportSettings(); exportController=new AbortController();
    var signal=exportController.signal;
    try {
      setExportBusy(true);SP.UI.setProgress(10,true);
      await SP.Batch.processSingleItem(active,settings,{signal:signal});
      if(signal.aborted)throw new DOMException('Export cancelled','AbortError');
      if(active.status!=='done'||!active.outputBlob)throw new Error(active.error||'Failed to render image.');
      var ext=(active.outputBlob.type.split('/')[1]||'png').replace('jpeg','jpg');
      var filename=SP.Batch.getExportFilename?SP.Batch.getExportFilename(active,settings,1):SP.Optimizer.formatFilename(active.name,settings.optimize.filenamePattern,ext,1);
      triggerDownload(active.outputBlob,filename);
      var saved=Math.max(0,active.originalSize-active.outputSize);
      var result=active.outputResult||{};
      var details=(result.fallback?' · '+result.actualFormat.toUpperCase()+' fallback':'')+(result.targetMet===false?' · target size not reached':'');
      notify('Downloaded '+filename+details,result.targetMet===false?'warning':'success');maybeShowTipBanner(saved);
    } catch(err){notify(errorMessage(err,'Download failed'),isAbort(err)?'info':'error');}
    finally{exportController=null;SP.UI.setProgress(0,false);setExportBusy(false);}
  }

  async function copyActive() {
    if(SP.State.get().mode==='compose')return copyComposition();
    var active=SP.State.getActiveItem();if(!active||busy())return;
    if(!navigator.clipboard||typeof window.ClipboardItem==='undefined'){
      notify('Image clipboard write is unavailable here. Use Download instead.','warning');return;
    }
    var settings=exportSettings();exportController=new AbortController();var signal=exportController.signal;
    try{
      setExportBusy(true);
      // Pass the pending PNG Promise immediately to preserve Safari's user-activation requirement.
      var pngPromise=SP.Batch.toClipboardPNG(active,settings,{signal:signal});
      pngPromise.catch(function(){}); // Clipboard APIs may reject before consuming the pending blob.
      await navigator.clipboard.write([new window.ClipboardItem({'image/png':pngPromise})]);
      if(signal.aborted)throw new DOMException('Export cancelled','AbortError');
      notify('Copied output as PNG to clipboard','success');maybeShowTipBanner(0);
    }catch(err){notify(isAbort(err)?'Copy cancelled.':'Clipboard copy failed. Try Download or use a localhost/HTTPS copy of SnapPress.','warning');}
    finally{exportController=null;setExportBusy(false);}
  }

  async function exportAllZip() {
    var state=SP.State.get();
    if(state.mode==='compose')return downloadComposition();
    if(!state.queue.length||busy())return;
    var queue=state.queue.slice(),settings=exportSettings();exportController=new AbortController();var signal=exportController.signal;
    try{
      setExportBusy(true);SP.UI.setProgress(0,true);
      var processed=await SP.Batch.processQueue(queue,settings,function(done,count){SP.UI.setProgress(Math.round((done/count)*85),true);SP.State.notify({scope:'batch',reason:'progress'});},{signal:signal});
      if(signal.aborted)throw new DOMException('Export cancelled','AbortError');
      var completed=(processed||queue).filter(function(it){return it.status==='done'&&it.outputBlob;});
      if(!completed.length)throw new Error('No images could be exported.');
      var zipBlob=await SP.Batch.exportZip(processed||queue,settings,function(pct){SP.UI.setProgress(85+Math.round(pct/100*15),true);},{signal:signal});
      if(signal.aborted)throw new DOMException('Export cancelled','AbortError');
      triggerDownload(zipBlob,'snappress-export-'+new Date().toISOString().slice(0,10)+'.zip');
      var saved=completed.reduce(function(total,it){return total+Math.max(0,(it.originalSize||0)-(it.outputSize||0));},0);
      var skipped=queue.length-completed.length;
      var misses=completed.filter(function(it){return it.outputResult&&it.outputResult.targetMet===false;}).length;
      notify('Exported '+completed.length+' '+(completed.length===1?'image':'images')+' as ZIP'+(skipped?' · '+skipped+' failed':'')+(misses?' · '+misses+' missed size target':''),skipped||misses?'warning':'success');
      maybeShowTipBanner(saved);
    }catch(err){notify(errorMessage(err,'ZIP export failed'),isAbort(err)?'info':'error');}
    finally{exportController=null;SP.UI.setProgress(0,false);setExportBusy(false);}
  }

  function saveProject(){
    if(busy())return;
    var state=SP.State.get();
    if(!state.queue.length&&!(SP.Compose&&SP.Compose.get().layers.length)){notify('Add images or design layers before saving an editable project.','warning');return;}
    if(!globalThis.confirm('Save an editable SnapPress project?\n\nThe project includes your original images, metadata, and any content hidden by annotations or cropping. Share only flattened exports to keep concealed information private.'))return;
    try{
      var blob=SP.Projects.create(state);
      triggerDownload(blob,'snappress-project-'+new Date().toISOString().slice(0,10)+'.snappress');
      setWorkspaceDirty(false);
      notify('Project download started. Keep the .snappress file to restore your work.','success');
    }catch(err){notify(err.message||'Project save failed','error');}
  }

  async function openProject(file){
    if(!file||busy())return;
    if((SP.State.get().queue.length||(SP.Compose&&SP.Compose.get().layers.length))&&!globalThis.confirm('Open this project and replace the current workspace? Unsaved edits will be lost.'))return;
    importRunning=true;SP.State.setBusy(true);SP.UI.setProgress(0,true);
    try{
      var project=await SP.Projects.open(file,function(done,total){SP.UI.setProgress(Math.round(done/total*100),true);});
      SP.State.updateBeautify(project.beautify,{history:false});
      SP.State.updateOptimize(project.optimize);
      if(SP.State.replaceQueue)SP.State.replaceQueue(project.items,project.activeIndex,{allowBusy:true,resetHistory:true});
      else{SP.State.clearQueue();SP.State.addQueueItems(project.items);if(project.items.length)SP.State.setActiveId(project.items[project.activeIndex].id);}
      if(SP.Compose&&SP.Compose.restore)SP.Compose.restore(project.composition||null,project.items.map(function(item){return item.id;}));
      SP.State.setMode(project.mode);
      SP.State.setZoom('fit',1);
      setWorkspaceDirty(false);
      notify('Opened editable project · '+project.items.length+' source'+(project.items.length===1?'':'s')+(project.composition?' · '+project.composition.layers.length+' layer'+(project.composition.layers.length===1?'':'s'):''),'success');
    }catch(err){notify(err.message||'Could not open project','error');}
    finally{importRunning=false;SP.UI.setProgress(0,false);SP.State.setBusy(false);}
  }

  function showHelp(){
    var dialog=byId('snappress-help');
    if(!dialog){
      dialog=document.createElement('dialog');
      dialog.id='snappress-help';dialog.className='sp-help-dialog';dialog.setAttribute('aria-labelledby','sp-help-title');
      dialog.innerHTML='<form method="dialog"><header><h2 id="sp-help-title">SnapPress Studio — Public Beta</h2><button class="btn btn-ghost" aria-label="Close help">×</button></header><p>Choose images or paste a screenshot. Beautify styles and annotates individual images; Compose arranges screenshot, text, shape and graphic layers on one canvas; Optimize converts, resizes and compresses individual images. Export a single image, copy it, or download a ZIP of the queue.</p><h3>Keyboard shortcuts</h3><dl><dt>Paste image</dt><dd>⌘ / Ctrl + V</dd><dt>Copy output</dt><dd>⌘ / Ctrl + C</dd><dt>Download image</dt><dd>⌘ / Ctrl + S</dd><dt>Quick export (ZIP for batch)</dt><dd>⌘ / Ctrl + Enter</dd><dt>Style undo / redo</dt><dd>⌘ / Ctrl + Z / Shift + Z</dd><dt>Switch modes</dt><dd>1 / 2 / 3</dd><dt>Remove selected layer or image</dt><dd>Delete</dd></dl><h3>Compose a multi-image canvas</h3><p>Add images, editable text, shapes or graphics; start with a design template or a blank artboard. Shift-click to select multiple layers; group, align, distribute and drag them together. Use Ctrl/Cmd+A to select all, Ctrl/Cmd+D to duplicate, Ctrl/Cmd+G to group and Ctrl/Cmd+Shift+G to ungroup. Set X/Y tilt and Z rotation independently. Order, hide, lock, duplicate and remove layers without changing the queue. The layer panel has separate undo/redo.</p><h3>Annotate &amp; crop</h3><p>Select a tool and draw directly over the screenshot. Each image has its own annotations and crop, with separate undo/redo. Select an existing mark to move, resize, or delete it; spotlight and magnify emphasize details. Redaction remains opaque in the flattened output. With a tool selected, focus the preview and use arrows and Enter; Escape cancels.</p><h3>Privacy matters</h3><p>Images never upload. Exports flatten annotations and strip original metadata; editable projects retain original images, even content covered by redaction or crop. Never share an editable project if it contains sensitive originals. The workspace is not autosaved; save an editable project before closing or reloading.</p><nav class="help-resource-links" aria-label="Help resources"><a href="../help.html" target="_blank" rel="noopener noreferrer">User guide &amp; feedback</a><a href="../privacy.html" target="_blank" rel="noopener noreferrer">Privacy notice</a><a href="../release-notes.html" target="_blank" rel="noopener noreferrer">Release notes</a><a href="https://buymeacoffee.com/sarveshrasal" target="_blank" rel="noopener noreferrer">Support SnapPress</a></nav><button class="btn btn-primary" value="close">Got it</button></form>';
      document.body.appendChild(dialog);
    }
    if(dialog.showModal)dialog.showModal();else dialog.setAttribute('open','');
  }

  function installPWA(){
    if(!pendingInstall)return;
    pendingInstall.prompt();
    pendingInstall.userChoice.finally(function(){pendingInstall=null;var btn=byId('btn-install');if(btn)btn.hidden=true;});
  }

  function bindGlobalEvents() {
    var fileInput = byId('file-input');
    var openPicker = function () {
      if (busy()) return;
      if (fileInput) {
        fileInput.value = '';
        fileInput.click();
      }
    };

    var chooseBtn = byId('btn-choose-files');
    var addBtn = byId('btn-queue-add');
    var sampleBtn = byId('btn-sample-screenshot');
    var copyBtn = byId('btn-copy');
    var downloadBtn = byId('btn-download');
    var exportZipBtn = byId('btn-export-zip');
    var themeToggle = byId('theme-toggle');

    if (chooseBtn) chooseBtn.addEventListener('click', openPicker);
    var blankBtn=byId('btn-start-compose');if(blankBtn)blankBtn.addEventListener('click',function(){if(!busy()){SP.State.setMode('compose');var target=byId('compose-overlay');if(target&&target.focus)target.focus();}});
    if (addBtn) addBtn.addEventListener('click', openPicker);
    if (sampleBtn) sampleBtn.addEventListener('click', loadSampleScreenshot);
    if (copyBtn) copyBtn.addEventListener('click', copyActive);
    if (downloadBtn) downloadBtn.addEventListener('click', downloadActive);
    if (exportZipBtn) exportZipBtn.addEventListener('click', exportAllZip);
    var bindings={'btn-paste-image':pasteImage,'btn-cancel-export':cancelExport,'btn-save-project':saveProject,'btn-help':showHelp,'btn-install':installPWA};
    Object.keys(bindings).forEach(function(id){var node=byId(id);if(node)node.addEventListener('click',bindings[id]);});
    var projectInput=byId('project-input'), openProjectBtn=byId('btn-open-project');
    if(openProjectBtn&&projectInput)openProjectBtn.addEventListener('click',function(){if(!busy()){projectInput.value='';projectInput.click();}});
    if(projectInput)projectInput.addEventListener('change',function(){openProject(projectInput.files[0]);});
    window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();pendingInstall=e;var btn=byId('btn-install');if(btn)btn.hidden=false;});
    window.addEventListener('appinstalled',function(){pendingInstall=null;var btn=byId('btn-install');if(btn)btn.hidden=true;});


    if (themeToggle) {
      themeToggle.addEventListener('click', function () {
        var next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
        applyTheme(next);
      });
    }

    if (fileInput) {
      fileInput.addEventListener('change', function (e) {
        if (e.target.files && e.target.files.length) ingestFiles(e.target.files);
      });
    }

    // Drag-and-Drop
    var overlay = byId('drag-overlay');
    var dropzone = byId('dropzone');
    function hasFiles(dt) {
      return dt && dt.types && Array.prototype.indexOf.call(dt.types, 'Files') !== -1;
    }
    window.addEventListener('dragenter', function (e) {
      if (!hasFiles(e.dataTransfer)) return;
      e.preventDefault();
      dragDepth += 1;
      if (overlay) overlay.hidden = false;
      if (dropzone) dropzone.classList.add('is-dragover');
    });
    window.addEventListener('dragover', function (e) {
      if (!hasFiles(e.dataTransfer)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', function (e) {
      if (!hasFiles(e.dataTransfer)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        if (overlay) overlay.hidden = true;
        if (dropzone) dropzone.classList.remove('is-dragover');
      }
    });
    window.addEventListener('drop', function (e) {
      e.preventDefault();
      dragDepth = 0;
      if (overlay) overlay.hidden = true;
      if (dropzone) dropzone.classList.remove('is-dragover');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        var dropped=Array.from(e.dataTransfer.files);
        if(dropped.length===1&&/\.snappress$/i.test(dropped[0].name))openProject(dropped[0]);
        else ingestFiles(dropped);
      }
    });

    // Global Clipboard Paste
    window.addEventListener('paste', function (e) {
      var target = e.target;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      var items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      var files = [];
      for (var i = 0; i < items.length; i++) {
        if (items[i].kind === 'file' && items[i].type && items[i].type.indexOf('image/') === 0) {
          var f = items[i].getAsFile();
          if (f) {
            var ext=(f.type.split('/')[1]||'png').replace('jpeg','jpg');
            files.push(new File([f], 'pasted-screenshot-' + Date.now() + '.'+ext, { type: f.type || 'image/png' }));
          }
        }
      }
      if (files.length) {
        e.preventDefault();
        ingestFiles(files);
      }
    });
  }

  function init() {
    applyTheme(SP.State.get().theme);
    trackWorkspace();
    bindGlobalEvents();
    SP.UI.init();
    if(SP.Annotations) SP.Annotations.init();
    if('serviceWorker' in navigator&&['http:','https:'].includes(location.protocol)){
      var hadController=Boolean(navigator.serviceWorker.controller);
      navigator.serviceWorker.addEventListener('controllerchange',function(){
        if(hadController)notify('SnapPress has been updated. Save your project and reload when ready.','info',{duration:8000});
        hadController=true;
      });
      navigator.serviceWorker.register('./sw.js').catch(function(err){console.warn('Offline setup unavailable:',err.message);});
    }
    SP.Optimizer.supportsAvif().then(function (ok) {
      SP.State.setAvifSupported(ok);
    }).catch(function(){SP.State.setAvifSupported(false);});
  }

  SP.App = {
    init: init,
    trackWorkspace:trackWorkspace,
    hasUnsavedWorkspace:function(){return workspaceDirty&&hasWorkspace();},
    ingestFiles: ingestFiles,
    loadSampleScreenshot: loadSampleScreenshot,
    downloadActive: downloadActive,
    downloadComposition:downloadComposition,
    copyComposition:copyComposition,
    copyActive: copyActive,
    exportAllZip: exportAllZip,
    cancelExport:cancelExport,
    saveProject:saveProject,
    openProject:openProject,
    showHelp:showHelp
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window, document);
