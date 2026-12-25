/** SnapPress Studio — controls, responsive canvas, batch tray and accessible feedback. */
(function (global) {
  'use strict';
  var SP = global.SP = global.SP || {};
  var $ = function (id) { return document.getElementById(id); };
  var MAX_PREVIEW = 1600, raf = 0, optTimer = 0, optController = null, optToken = 0;
  var bindings = [], presetBindings = [], currentDesign = 'style', bgFilter = 'all', latestGeometry = null;
  var dimensions = null, lastResult = null, toastTimer = 0, toastNode = null, queuedFocus = null;
  var bgLoadToken = 0, bgLoading = false, previewResolutionMode = null, previewInterrupted = false;

  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      var v = attrs[key];
      if (v == null || v === false) return;
      if (key === 'className') n.className = v;
      else if (key === 'text') n.textContent = String(v);
      else if (key === 'style') Object.assign(n.style, v);
      else if (key.indexOf('on') === 0 && typeof v === 'function') n.addEventListener(key.slice(2).toLowerCase(), v);
      else n.setAttribute(key, v === true ? '' : String(v));
    });
    (Array.isArray(children) ? children : [children]).forEach(function (c) {
      if (c == null || c === false) return;
      n.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    });
    return n;
  }
  function clear(n) { n.replaceChildren(); }
  function clamp(x,min,max) { return Math.max(min, Math.min(max,x)); }
  function format(n) { return SP.Optimizer.formatBytes(n); }
  function state() { return SP.State.get(); }
  function update(kind, patch, continuous) {
    if (kind === 'beautify') SP.State.updateBeautify(patch, continuous ? {history:'debounce'} : undefined);
    else SP.State.updateOptimize(patch);
  }
  function fieldUpdate(kind,key,value,continuous) { var p = {}; p[key] = value; update(kind,p,continuous); }
  function observe(fn, list) { (list || bindings).push(fn); fn(state()); }
  function visible(node, test) { observe(function(s) { node.hidden = !test(s); }); return node; }
  function section(label, children) {
    return el('section', {className:'panel-section'}, [el('h3',{className:'section-title',text:label})].concat(children));
  }
  function labelGroup(label, control) { return el('label',{className:'control-group'},[el('span',{className:'control-label',text:label}), control]); }
  function textInput(kind,key,label,placeholder,maxlen) {
    var input = el('input',{type:'text',className:'text-input','aria-label':label,placeholder:placeholder||'',maxlength:maxlen||200,
      onInput:function(){ fieldUpdate(kind,key,input.value,true); }});
    observe(function(s){if (document.activeElement !== input) input.value = s[kind][key] || '';});
    return input;
  }
  function numberInput(kind,key,label,min,max,def) {
    var input = el('input',{type:'number',className:'text-input',min:min,max:max,step:1,'aria-label':label,
      onChange:function(){ var n = Number(input.value); n = Number.isFinite(n)&&input.value!=='' ? clamp(Math.round(n),Number(input.min)||min,Number(input.max)||max) : def;
        input.value = n; fieldUpdate(kind,key,n); }});
    observe(function(s){ if(document.activeElement!==input) input.value = s[kind][key] == null ? def : s[kind][key]; });
    return input;
  }
  function select(kind,key,label,choices, onChange) {
    var input = el('select',{className:'select-input','aria-label':label,onChange:function(){
      if(onChange) onChange(input.value); else fieldUpdate(kind,key,input.value);
    }}, choices.map(function(c){return el('option',{value:c[0],text:c[1]});}));
    observe(function(s){input.value = s[kind][key];});
    return input;
  }
  function slider(kind,key,label,min,max,unit,step,disableTest) {
    var range = el('input',{type:'range',className:'range-input',min:min,max:max,step:step||1,'aria-label':label,
      onInput:function(){fieldUpdate(kind,key,Number(range.value),true);}});
    var numeric = el('input',{type:'number',className:'control-number',min:min,max:max,step:step||1,'aria-label':label+' value',
      onChange:function(){var v = numeric.value !== '' ? Number(numeric.value) : Number(range.value); v = clamp(Number.isFinite(v)?v:min,min,max); numeric.value=v; fieldUpdate(kind,key,v);}});
    var root = el('div',{className:'control-group'},[
      el('div',{className:'control-header'},[el('span',{className:'control-label',text:label}),el('div',{className:'panel-row'},[numeric,el('span',{className:'control-value',text:unit||''})])]),range
    ]);
    observe(function(s){var val = Number(s[kind][key]); if(!Number.isFinite(val)) val=min;
      range.value=val; if(document.activeElement!==numeric) numeric.value=val;
      range.disabled=numeric.disabled=Boolean(disableTest&&disableTest(s));
    });
    return root;
  }
  function colorField(kind,key,label,onChange) {
    var input=el('input',{type:'color',className:'color-input','aria-label':label,
      onInput:function(){if(onChange)onChange(input.value);else fieldUpdate(kind,key,input.value,true);}});
    var value=el('span',{className:'color-value'});
    observe(function(s){var v=s[kind][key]; if(/^#[\da-f]{6}$/i.test(v||'')) {input.value=v; value.textContent=v.toUpperCase();}});
    return el('div',{className:'color-field'},[el('span',{className:'control-label',text:label}),el('div',{className:'panel-row'},[value,input])]);
  }
  function chip(kind,key,id,label,click,title,extraClass) {
    var b=el('button',{type:'button',className:'chip '+(extraClass||''),text:label,title:title||label,
      onClick:function(){if(click)click();else fieldUpdate(kind,key,id);}});
    observe(function(s){var selected=s[kind][key]===id;b.classList.toggle('is-active',selected);b.setAttribute('aria-pressed',String(selected));});
    return b;
  }
  function syncBindings() {
    var s=state(); bindings.concat(presetBindings).forEach(function(fn){fn(s);});
  }

  // Feedback and progress
  function showToast(message,type,opts) {
    opts=opts||{};var host=$('toast-container');if(!host)return;
    if(toastTimer){clearTimeout(toastTimer);toastTimer=0;}
    if(toastNode)toastNode.remove();
    var actions=[],node;
    function dismiss(){if(toastTimer)clearTimeout(toastTimer);toastTimer=0;if(node===toastNode)toastNode=null;node.remove();if(opts.onDismiss)opts.onDismiss();}
    if(opts.undo)actions.push(el('button',{type:'button',className:'toast-btn',text:opts.undoLabel||'Undo',onClick:function(){dismiss();opts.undo();}}));
    if(opts.linkHref&&opts.linkLabel)actions.push(el('a',{href:opts.linkHref,target:'_blank',rel:'noopener noreferrer',className:'toast-btn toast-btn--coffee',text:opts.linkLabel}));
    actions.push(el('button',{type:'button',className:'toast-close','aria-label':'Dismiss notification',text:'×',onClick:dismiss}));
    node=el('div',{className:'toast toast--'+(type||'info'),role:'status'},[el('span',{text:message}),el('div',{className:'toast-actions'},actions)]);
    host.appendChild(node);toastNode=node;
    var duration=typeof opts.duration==='number'?opts.duration:(opts.undo?5000:4200);if(duration>0)toastTimer=setTimeout(dismiss,duration);
  }
  function setProgress(pct,active) {
    var val=clamp(Number(pct)||0,0,100);
    $('progress-track').hidden=!active;$('progress-track').setAttribute('aria-valuenow',String(Math.round(val)));$('progress-fill').style.width=val+'%';
  }

  // Presets, color and frame design.
  function presetPreview(p) {
    var v=p.values||{}, g=SP.Presets.GRADIENTS.find(function(g){return g.id===v.bgId;});
    var color=g?g.css:(v.bgId==='custom-gradient'?'linear-gradient('+v.gradientAngle+'deg,'+v.gradientStart+','+v.gradientEnd+')':v.customColor||'#6366F1');
    return el('span',{className:'preset-preview',style:{background:color}},[el('span',{className:'preset-mini'+(v.frame==='macos-light'||v.frame==='browser'?' is-light':'')})]);
  }
  function renderPresets() {
    presetBindings=[];
    var list=$('style-presets'), custom=$('custom-presets');
    if(!list||!custom)return;clear(list);clear(custom);
    SP.Presets.STYLE_PRESETS.forEach(function(p){
      var b=el('button',{type:'button',className:'preset-card',title:p.description||p.name,onClick:function(){SP.State.applyPreset(p);}},[presetPreview(p),el('span',{text:p.name})]);
      observe(function(s){b.classList.toggle('is-active',s.beautify.presetId===p.id);b.setAttribute('aria-pressed',String(s.beautify.presetId===p.id));},presetBindings);
      list.appendChild(b);
    });
    SP.State.getCustomPresets().forEach(function(p){
      var button=el('button',{type:'button',className:'chip',text:p.name,onClick:function(){SP.State.applyPreset(p);}});
      observe(function(s){button.classList.toggle('is-active',s.beautify.presetId===p.id);button.setAttribute('aria-pressed',String(s.beautify.presetId===p.id));},presetBindings);
      custom.appendChild(el('div',{className:'custom-preset'},[button,el('button',{type:'button',className:'btn btn-ghost btn-sm','aria-label':'Delete preset '+p.name,text:'×',
        onClick:function(){SP.State.deleteCustomPreset(p.id);showToast('Deleted preset '+p.name,'info');}})]));
    });
  }
  function renderSwatches() {
    var grid=$('background-swatches');if(!grid)return;
    var entries=SP.Presets.GRADIENTS, active=state().beautify.bgId;
    clear(grid);
    entries.filter(function(g){
      if(bgFilter==='all')return true;
      return bgFilter==='solid'?g.type==='solid'||g.type==='transparent':g.type==='linear'||g.type==='radial'||g.type==='mesh';
    }).forEach(function(g){
      var b=el('button',{type:'button',className:'swatch'+(active===g.id?' is-selected':''),title:g.name,'aria-label':g.name,'aria-pressed':String(active===g.id),
        'data-bg':g.id,style:{background:g.css},onClick:function(){fieldUpdate('beautify','bgId',g.id);}});
      grid.appendChild(b);
    });
  }
  function buildBeautify() {
    var container=$('inspector-beautify');
    var style=el('div',{id:'design-panel-style',role:'tabpanel','aria-labelledby':'design-style'});
    var canvas=el('div',{id:'design-panel-canvas',role:'tabpanel','aria-labelledby':'design-canvas',hidden:true});
    var finish=el('div',{id:'design-panel-finish',role:'tabpanel','aria-labelledby':'design-finish',hidden:true});
    container.append(style,canvas,finish);

    var presetName=el('input',{type:'text',className:'text-input',placeholder:'Name this look',maxlength:60,'aria-label':'New preset name'});
    var savePreset=el('button',{type:'button',className:'btn btn-sm',text:'Save',onClick:function(){
      var name=presetName.value.trim();if(!name){presetName.focus();return;}
      var p=SP.State.saveCustomPreset(name);
      if(p){presetName.value='';showToast(state().beautify.bgId==='image'?'Saved look. Local background photos are stored only in project files.':'Saved preset '+name,'success');}else showToast('Could not save preset. Local storage may be unavailable.','warning');
    }});
    presetName.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();savePreset.click();}});
    style.appendChild(section('Looks',[el('div',{id:'style-presets',className:'preset-grid'}),el('div',{id:'custom-presets',className:'custom-preset-list'}),
      el('div',{className:'panel-row'},[presetName,savePreset])]));
    renderPresets();

    var filterRow=el('div',{className:'chip-row'});
    [['all','All'],['gradient','Gradients'],['solid','Solids']].forEach(function(c){
      var b=el('button',{type:'button',className:'chip'+(c[0]===bgFilter?' is-active':''),'aria-pressed':String(c[0]===bgFilter),text:c[1],
        onClick:function(){bgFilter=c[0];filterRow.querySelectorAll('button').forEach(function(n){n.classList.toggle('is-active',n===b);n.setAttribute('aria-pressed',String(n===b));});renderSwatches();}});
      filterRow.appendChild(b);
    });
    var selectedName=el('span',{className:'background-name'});
    var swatchGrid=el('div',{id:'background-swatches',className:'swatch-grid'});
    var bgModes=el('div',{className:'panel-grid-2'},[
      chip('beautify','bgId','custom','Custom solid'),chip('beautify','bgId','custom-gradient','Custom gradient'),
      chip('beautify','bgId','smart','Smart color'),
      chip('beautify','bgId','image','Local photo',function(){if(state().beautify.bgImageId&&(!SP.Renderer.getBackgroundFile||SP.Renderer.getBackgroundFile(state().beautify.bgImageId)))fieldUpdate('beautify','bgId','image');else $('bg-image-input').click();})
    ]);
    var file=el('input',{type:'file',id:'bg-image-input',className:'sr-only',accept:'image/*',tabindex:-1,'aria-label':'Upload local background image'});
    var uploadBtn=el('button',{type:'button',className:'btn btn-sm',text:'Choose background image',onClick:function(){file.click();}});
    file.addEventListener('change',async function(){
      var f=file.files&&file.files[0];file.value='';if(!f)return;
      var token=++bgLoadToken;bgLoading=true;syncActionState();renderQueue();uploadBtn.disabled=true;uploadBtn.textContent='Loading…';
      try{var id=await SP.Renderer.setBackgroundImage(f);if(token===bgLoadToken){if(state().busy){showToast('Background selection deferred during this operation. Choose the image again when finished.','warning');}else{update('beautify',{bgId:'image',bgImageId:id});showToast('Background image loaded','success');}}}
      catch(err){if(token===bgLoadToken)showToast(err.message||'Could not load background image','error');}
      finally{if(token===bgLoadToken){bgLoading=false;syncActionState();renderQueue();uploadBtn.disabled=false;uploadBtn.textContent=state().beautify.bgImageId?'Replace background image':'Choose background image';}}
    });
    var customSolid=visible(el('div',{className:'control-group'},[colorField('beautify','customColor','Background color')]),function(s){return s.beautify.bgId==='custom';});
    var customGrad=visible(el('div',{className:'control-group'},[colorField('beautify','gradientStart','Start color'),colorField('beautify','gradientEnd','End color'),slider('beautify','gradientAngle','Gradient angle',0,360,'°')]),function(s){return s.beautify.bgId==='custom-gradient';});
    var customImage=visible(el('div',{className:'control-group'},[uploadBtn,slider('beautify','bgImageBlur','Blur',0,100,'px'),slider('beautify','bgImageDim','Dim',0,100,'%')]),function(s){return s.beautify.bgId==='image';});
    style.appendChild(section('Background',[filterRow,swatchGrid,selectedName,bgModes,file,customSolid,customGrad,customImage,
      labelGroup('Pattern',select('beautify','pattern','Background pattern',[['none','None'],['dots','Dots'],['grid','Grid'],['lines','Diagonal lines']])),
      visible(slider('beautify','patternOpacity','Pattern opacity',0,100,'%'),function(s){return s.beautify.pattern!=='none';}),
      slider('beautify','grain','Grain',0,100,'%')]));
    renderSwatches();
    observe(function(s){
      var id=s.beautify.bgId,def=SP.Presets.GRADIENTS.find(function(g){return g.id===id;});
      selectedName.textContent=def?def.name:({custom:'Custom solid','custom-gradient':'Custom gradient',smart:'Smart color',image:'Local background image'}[id]||'Background');
      swatchGrid.querySelectorAll('[data-bg]').forEach(function(n){var yes=n.dataset.bg===id;n.classList.toggle('is-selected',yes);n.setAttribute('aria-pressed',String(yes));});
    });
    var frames=el('div',{className:'panel-grid-3'});
    SP.Presets.FRAMES.forEach(function(f){
      var btn=el('button',{type:'button',className:'frame-card',onClick:function(){fieldUpdate('beautify','frame',f.id);}},[el('span',{className:'frame-card-preview '+(f.previewClass||''),'aria-hidden':'true'}),el('span',{text:f.label})]);
      observe(function(s){var yes=s.beautify.frame===f.id;btn.classList.toggle('is-selected',yes);btn.setAttribute('aria-pressed',String(yes));});
      frames.append(btn);
    });
    var titleField=visible(labelGroup('Window title / URL',textInput('beautify','frameTitle','Frame title or URL','Optional title or URL',180)),function(s){return ['macos-dark','macos-light','browser','windows'].includes(s.beautify.frame);});
    style.appendChild(section('Frame',[frames,titleField]));

    // Canvas formats and placement.
    var ratioRow=el('div',{className:'panel-grid-3'});
    SP.Presets.ASPECT_RATIOS.forEach(function(r){ratioRow.append(chip('beautify','aspectRatio',r.id,r.label,null,r.badge||r.label));});
    var customDims=visible(el('div',{className:'panel-grid-2'},[
      labelGroup('Width (px)',numberInput('beautify','canvasWidth','Canvas width',1,4096,1600)),
      labelGroup('Height (px)',numberInput('beautify','canvasHeight','Canvas height',1,4096,900))
    ]),function(s){return s.beautify.aspectRatio==='custom';});
    var sizeLabel=el('p',{id:'layout-size',className:'helper-note',text:'Choose an aspect ratio for the finished image.'});
    canvas.appendChild(section('Output canvas',[ratioRow,customDims,sizeLabel]));
    var center=el('button',{type:'button',className:'btn btn-sm',text:'Center screenshot',onClick:function(){update('beautify',{positionX:50,positionY:50});}});
    canvas.appendChild(section('Placement',[
      slider('beautify','padding','Padding',0,512,'px'),
      slider('beautify','contentScale','Screenshot scale',25,100,'%'),
      slider('beautify','positionX','Horizontal position',0,100,'%'),
      slider('beautify','positionY','Vertical position',0,100,'%'),center
    ]));
    canvas.appendChild(section('Edges & shadow',[
      slider('beautify','radius','Corner radius',0,160,'px'),
      slider('beautify','shadow','Shadow intensity',0,100,'%'),
      slider('beautify','shadowBlur','Shadow blur',0,160,'px'),
      slider('beautify','shadowOffset','Shadow offset',0,80,'px')
    ]));
    // Final branding and filenames.
    finish.appendChild(section('Watermark',[
      labelGroup('Text or handle',textInput('beautify','watermarkText','Watermark text','e.g. @yourhandle',200)),
      labelGroup('Position',select('beautify','watermarkPos','Watermark position',[['bottom-right','Bottom right'],['bottom-left','Bottom left'],['top-right','Top right'],['top-left','Top left']])),
      colorField('beautify','watermarkColor','Text color'),
      slider('beautify','watermarkOpacity','Opacity',0,100,'%'),
      slider('beautify','watermarkSize','Size',50,200,'%')
    ]));
    finish.appendChild(section('File naming',[
      labelGroup('Filename pattern',textInput('optimize','filenamePattern','Filename pattern','{name}-snappress',180)),
      el('p',{id:'beautify-filename-example',className:'helper-note'}),
      el('p',{className:'helper-note',text:'Use {name}, {index} or {ext} as variables. Beautified images export as PNG.'})
    ]));
    finish.appendChild(section('Screenshot edits',[
      el('p',{className:'helper-note',text:'Use the toolbar above the canvas to crop, add arrows, draw or permanently cover private information in your exported pixels. Edits belong to the active image.'})
    ]));
  }

  function buildOptimize() {
    var root=$('inspector-optimize');
    root.appendChild(section('Source',[
      el('div',{className:'panel-grid-2'},[
        chip('optimize','sourceMode','raw','Raw + edits'),
        chip('optimize','sourceMode','beautified','Beautified')
      ]),
      el('p',{className:'helper-note',text:'Both pipelines include crop and annotation edits.'})
    ]));
    var formats=el('div',{className:'panel-grid-2'});
    [['webp','WebP'],['avif','AVIF'],['jpeg','JPEG'],['png','PNG']].forEach(function(f){
      var b=chip('optimize','format',f[0],f[1]);
      if(f[0]==='avif')observe(function(s){b.textContent=s.avifSupported?'AVIF':'AVIF ↪';b.title=s.avifSupported?'AVIF':'AVIF if supported; otherwise WebP or PNG fallback';});
      formats.appendChild(b);
    });
    var formatNote=el('p',{className:'helper-note'});
    observe(function(s){var o=s.optimize;formatNote.textContent=o.format==='png'?'Lossless pixels and transparency. Quality and a size target cannot tune PNG encoding.':o.format==='jpeg'?'JPEG fills transparent areas with a solid color.':o.format==='avif'&&!s.avifSupported?'Your browser cannot encode AVIF natively. The export may use WebP or PNG.':'WebP preserves transparency and efficiently compresses screenshots.';});
    root.appendChild(section('Output format',[formats,formatNote,
      visible(colorField('optimize','jpegBg','JPEG background'),function(s){return s.optimize.format==='jpeg';})]));
    var targetInput=numberInput('optimize','targetSizeKB','Target size in KB',0,1000000,0);
    observe(function(s){targetInput.disabled=s.optimize.format==='png';});
    var targetGroup=labelGroup('Target size (KB, optional)',targetInput);
    root.appendChild(section('Compression',[
      slider('optimize','quality','Maximum quality',1,100,'%',1,function(s){return s.optimize.format==='png';}),
      targetGroup,el('p',{className:'helper-note',text:'0 disables the target. A lossy encoder may lower quality to fit the requested size.'}),
      el('div',{id:'live-savings-card',className:'savings-card'},[el('span',{text:'Load an image to compare.'})]),
      el('p',{id:'optimize-result-note',className:'helper-note'})
    ]));
    var resizeSelect=select('optimize','resizeMode','Resize mode',[
      ['original','Original dimensions'],['maxWidth','Max width'],['maxHeight','Max height'],['longEdge','Longest edge'],['percent','Percentage'],['fit','Fit within width × height']
    ],function(mode){var o=state().optimize;update('optimize',{resizeMode:mode,resizeValue:mode==='percent'?Math.min(o.resizeValue||100,100):(o.resizeValue<=100?1600:o.resizeValue)});});
    var singleInput=numberInput('optimize','resizeValue','Resize value',1,8192,1600);
    var resizeLabel=el('span',{className:'control-label'});
    var single=visible(el('label',{className:'control-group'},[resizeLabel,singleInput]),function(s){return !['original','fit'].includes(s.optimize.resizeMode);});
    observe(function(s){var o=s.optimize;resizeLabel.textContent=o.resizeMode==='percent'?'Percentage (%)':'Maximum size (px)';singleInput.max=o.resizeMode==='percent'?'100':'8192';});
    var fitBox=visible(el('div',{className:'panel-grid-2'},[
      labelGroup('Max width (px)',numberInput('optimize','resizeWidth','Fit width',1,8192,1600)),
      labelGroup('Max height (px)',numberInput('optimize','resizeHeight','Fit height',1,8192,900))
    ]),function(s){return s.optimize.resizeMode==='fit';});
    var resizeChips=el('div',{className:'chip-row'});
    [1920,1200,800].forEach(function(n){
      var b=el('button',{type:'button',className:'chip',text:n+'px',onClick:function(){update('optimize',{resizeMode:'maxWidth',resizeValue:n});}});
      observe(function(s){var yes=s.optimize.resizeMode==='maxWidth'&&Number(s.optimize.resizeValue)===n;b.classList.toggle('is-active',yes);b.setAttribute('aria-pressed',String(yes));});
      resizeChips.append(b);
    });
    root.appendChild(section('Resize',[resizeSelect,single,fitBox,resizeChips,el('p',{className:'helper-note',text:'Always preserves the image aspect ratio and never enlarges it.'})]));
    root.appendChild(section('Privacy & filenames',[
      el('label',{className:'toggle-row'},[el('input',{type:'checkbox',checked:true,disabled:true}),el('span',{text:'Remove source EXIF / GPS metadata'})]),
      labelGroup('Filename pattern',textInput('optimize','filenamePattern','Filename pattern','{name}-snappress',180)),
      el('p',{id:'optimize-filename-example',className:'helper-note'}),
      el('p',{className:'helper-note',text:'Use {name}, {index}, or {ext}. Settings apply to every image in the batch.'})
    ]));
  }

  function setDesignTab(tab) {
    currentDesign=tab;
    ['style','canvas','finish'].forEach(function(name){var active=name===tab;$('design-'+name).setAttribute('aria-selected',String(active));$('design-'+name).tabIndex=active?0:-1;$('design-panel-'+name).hidden=!active;});
    var scroll=document.querySelector('.inspector-scroll');if(scroll)scroll.scrollTop=0;
  }
  function syncMode() {
    var mode=state().mode,isOpt=mode==='optimize',isCompose=mode==='compose',isBeauty=mode==='beautify';
    ['beautify','compose','optimize'].forEach(function(name){var tab=$('mode-'+name),yes=mode===name;tab.classList.toggle('is-active',yes);tab.setAttribute('aria-selected',String(yes));tab.tabIndex=yes?0:-1;$('inspector-'+name).hidden=!yes;});
    $('design-tabs').hidden=!isBeauty;$('compose-tabs').hidden=!isCompose;
    $('inspector-title').textContent=isCompose?'Compose':isOpt?'Optimize':'Design';
    $('inspector-description').textContent=isCompose?'Design with images, text and shapes.':isOpt?'Compress, convert & resize.':'Style your screenshot.';
    $('inspector-mode-icon').textContent=isCompose?'▧':isOpt?'⇄':'✦';
    $('annotation-bar').hidden=!isBeauty;$('compose-toolbar').hidden=!isCompose;
    $('preview-canvas').hidden=!isBeauty;$('compose-artboard').hidden=!isCompose;
    $('split-view').hidden=!isOpt;$('split-quick-actions').hidden=!isOpt;$('split-divider').hidden=!isOpt;
    $('queue-title').textContent=isCompose?'Sources':'Images';
    $('btn-reset').title=isCompose?'Reset selected layer transform':'Reset style';
    $('btn-remove-active').textContent=isCompose?'Delete selection':'Remove';
    $('btn-remove-active').title=isCompose?'Delete selected layers':'Remove active image';
    $('btn-undo').title=isCompose?'Undo composition edit (Cmd/Ctrl+Z)':'Undo style (Cmd/Ctrl+Z)';
    $('btn-redo').title=isCompose?'Redo composition edit (Shift+Cmd/Ctrl+Z)':'Redo style (Shift+Cmd/Ctrl+Z)';
  }
  function delta(active,res) {
    if(!active||!res||!active.originalSize)return {text:'—',className:'savings-badge--neutral'};
    var pct=Math.round((active.originalSize-res.size)/active.originalSize*100);
    return {text:pct>0?'−'+pct+'%':pct<0?'+'+(-pct)+'%':'0%',className:pct>0?'savings-badge--good':pct<0?'savings-badge--warn':'savings-badge--neutral'};
  }
  function showSavings(active,res,pending) {
    var box=$('live-savings-card'),note=$('optimize-result-note');
    if(!box)return;clear(box);note.textContent='';
    if(!active){box.textContent='Load an image to compare.';return;}
    if(!res){box.append(el('span',{text:format(active.originalSize)+' → '+(pending?'Encoding…':'—')}));return;}
    var d=delta(active,res);
    box.append(el('span',{text:format(active.originalSize)+' → '+format(res.size)}),el('span',{className:'savings-badge '+d.className,text:d.text}));
    var details=[];
    if(res.fallback)details.push('Actual format: '+res.actualFormat.toUpperCase()+'.');
    if(res.targetSizeKB&&res.targetMet!==null&&res.actualFormat!=='png')details.push(res.targetMet?'Size target reached at quality '+res.quality+'%.':'The size target could not be met at this resolution.');
    if(res.clamped)details.push('Dimensions limited for browser safety.');
    note.textContent=details.join(' ');
  }
  function syncFilename() {
    var s=state(),a=SP.State.getActiveItem(),o=s.optimize;
    var name=a?a.name:'screenshot.png';
    var result=s.mode==='optimize'?lastResult:null;
    var ext=result ? result.ext : o.format==='jpeg'?'jpg':o.format==='avif'&&!s.avifSupported?'webp':o.format;
    $('beautify-filename-example').textContent='Example: '+SP.Optimizer.formatFilename(name,o.filenamePattern,'png',1);
    $('optimize-filename-example').textContent='Example: '+SP.Optimizer.formatFilename(name,o.filenamePattern,ext,1);
    $('btn-download').textContent='Download '+(s.mode==='beautify'?'PNG':(result?result.actualFormat:(o.format==='avif'&&!s.avifSupported?'webp':o.format)).toUpperCase());
  }
  function removeItem(item) {
    if(!item||state().busy)return;
    var referenced=SP.Compose.get().layers.some(function(l){return l.sourceId===item.id;});
    SP.State.removeItem(item.id);
    showToast('Removed '+item.name+(referenced?'. Composition layers now reference a missing source; undo or remove these layers before saving.':''),referenced?'warning':'info',{duration:5000,undo:function(){SP.State.restoreUndoBin();}});
  }
  function renderQueue() {
    var s=state(),isCompose=s.mode==='compose',list=$('queue-list'),activeFocus=document.activeElement,oldId=activeFocus&&activeFocus.dataset?activeFocus.dataset.queueId:null;
    var scroll=list.parentElement.scrollLeft;
    clear(list);$('queue-count').textContent=s.queue.length+' '+(s.queue.length===1?'image':'images');
    $('queue-empty').hidden=s.queue.length>0;$('btn-clear-queue').disabled=!s.queue.length||s.busy;
    $('btn-queue-add').disabled=s.busy;$('btn-export-zip').disabled=isCompose||!s.queue.length||s.busy||bgLoading;
    $('btn-export-zip').title=isCompose?'Switch to Beautify or Optimize for batch ZIP export':'Export all images as a ZIP';
    $('btn-export-zip').textContent='Export ZIP'+(s.queue.length?' ('+s.queue.length+')':'');
    s.queue.forEach(function(item){
      var active=item.id===s.activeId;
      var pick=el('button',{type:'button',disabled:s.busy,className:'queue-select','data-queue-id':item.id,'aria-pressed':String(active),'aria-label':item.name+', '+format(item.originalSize),title:item.name+' · '+format(item.originalSize),
        onClick:function(){SP.State.setActiveId(item.id);}},[item.thumbnailUrl?el('img',{className:'queue-thumb',src:item.thumbnailUrl,alt:''}):el('div',{className:'queue-thumb'}),el('span',{className:'queue-name',text:item.name})]);
      var badge=null;
      if(!isCompose&&item.status==='done')badge=el('span',{className:'queue-status-badge',text:item.savedPct>0?'−'+item.savedPct+'%':'✓'});
      else if(!isCompose&&item.status==='processing')badge=el('span',{className:'queue-status-badge',text:'…'});
      else if(!isCompose&&item.status==='error')badge=el('span',{className:'queue-status-badge',text:'Error',title:item.error||'Export failed'});
      list.append(el('li',{className:'queue-item'+(active?' is-active':'')},[pick,badge,isCompose?el('button',{type:'button',className:'queue-layer-add',disabled:s.busy||SP.Compose.get().layers.length>=SP.Compose.MAX_LAYERS,title:'Add '+item.name+' as layer','aria-label':'Add '+item.name+' as layer',text:'+',onClick:function(){SP.ComposeUI.addSource(item.id);}}):null,
        el('button',{type:'button',className:'queue-remove',disabled:s.busy,'aria-label':'Remove '+item.name,text:'×',onClick:function(){removeItem(item);}})]));
      if(oldId===item.id)queuedFocus=pick;
    });
    list.parentElement.scrollLeft=scroll;
    if(queuedFocus){queuedFocus.focus({preventScroll:true});queuedFocus=null;}
  }

  function applySplit(pct) {
    var value=clamp(Math.round(pct),0,100);
    $('split-view').style.setProperty('--split-pos',value+'%');$('split-range-input').value=value;
    $('split-quick-actions').querySelectorAll('button').forEach(function(b){var yes=Number(b.dataset.split)===value;b.classList.toggle('is-active',yes);b.setAttribute('aria-pressed',String(yes));});
    $('split-before-label').hidden=value<9;$('split-after-label').hidden=value>91;
  }
  function applyZoom() {
    if(!dimensions||$('preview-wrapper').hidden)return;
    var viewport=$('canvas-viewport'),surface=$('canvas-surface'),s=state();
    if(viewport.clientWidth<=0||viewport.clientHeight<=0)return;
    var css=getComputedStyle(viewport),availableW=viewport.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight),availableH=viewport.clientHeight-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom);
    var fit=Math.max(.01,Math.min(availableW/dimensions.w,availableH/dimensions.h,1));
    var scale=s.zoomMode==='fit'?fit:s.zoomScale;
    surface.style.width=Math.max(1,Math.round(dimensions.w*scale))+'px';
    surface.style.height=Math.max(1,Math.round(dimensions.h*scale))+'px';
    var cn=$('preview-canvas');cn.style.width=surface.style.width;cn.style.height=surface.style.height;
    $('btn-zoom-fit').textContent=s.zoomMode==='fit'?'Fit · '+Math.round(fit*100)+'%':'Fit';
    var zoomLabel=s.mode==='optimize'?'Source scale':'Canvas scale';
    if(dimensions.previewCapped)zoomLabel='Browser-safe source preview scale';
    $('btn-zoom-100').textContent=s.zoomMode==='100'?Math.round(scale*100)+'%'+(dimensions.previewCapped?'*':''):'100%';
    $('btn-zoom-100').title=zoomLabel+' — show '+(s.mode==='optimize'?'source':'canvas')+' pixels at 100%';
    if(s.mode==='compose')SP.ComposeUI.drawOverlay();
  }
  function drawTo(canvas,src,w,h) {
    canvas.width=w;canvas.height=h;var ctx=canvas.getContext('2d');
    if(!ctx)throw new Error('Canvas unavailable.');
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(src,0,0,w,h);
  }
  function release(c) { if(c&&typeof c.getContext==='function'){c.width=0;c.height=0;} }
  function getOpts(a,max) {var o={annotations:a.annotations||[],crop:a.crop||null};if(max)o.maxDimension=max;return o;}
  function invalidateOptimize() {
    optToken++;
    if(optTimer){clearTimeout(optTimer);optTimer=0;}
    if(optController){optController.abort();optController=null;}
    lastResult=null;
  }
  function syncActionState() {
    var s=state(),a=SP.State.getActiveItem(),compose=s.mode==='compose',has=Boolean(a&&a.bitmap);
    var renderable=compose?SP.ComposeUI.canExport():has,layer=compose?SP.Compose.selected():null, hasEditable=compose&&SP.Compose.selectedLayers().some(function(l){return !l.locked;});
    $('btn-copy').disabled=!renderable||s.busy||bgLoading;$('btn-download').disabled=!renderable||s.busy||bgLoading;
    $('btn-remove-active').disabled=s.busy||(compose?!hasEditable:!has);
    $('btn-save-project').disabled=(!s.queue.length&&!SP.Compose.get().layers.length)||SP.Compose.getMissingLayers().length>0||s.busy||bgLoading;
    $('btn-save-project').title=SP.Compose.getMissingLayers().length?'Restore missing sources or remove their composition layers first':'Save SnapPress project';
    $('btn-open-project').disabled=s.busy;
    $('btn-choose-files').disabled=s.busy;$('btn-start-compose').disabled=s.busy;$('btn-sample-screenshot').disabled=s.busy;$('btn-paste-image').disabled=s.busy;
    $('mode-beautify').disabled=s.busy;$('mode-compose').disabled=s.busy;$('mode-optimize').disabled=s.busy;
    var scroll=document.querySelector('.inspector-scroll'),tabs=$('design-tabs'),ctabs=$('compose-tabs');
    scroll.inert=s.busy;tabs.inert=s.busy;ctabs.inert=s.busy;scroll.classList.toggle('is-locked',s.busy);tabs.classList.toggle('is-locked',s.busy);
    $('btn-reset').disabled=s.busy||(compose&&!hasEditable);
    $('btn-undo').disabled=s.busy||!(compose?SP.Compose.canUndo():SP.State.canUndo());$('btn-redo').disabled=s.busy||!(compose?SP.Compose.canRedo():SP.State.canRedo());
    if(compose)SP.ComposeUI.sync();
  }
  function schedulePreview() {
    invalidateOptimize();
    if(raf)cancelAnimationFrame(raf);
    raf=requestAnimationFrame(function(){raf=0;renderPreview();});
  }
  function renderPreview() {
    var s=state(),a=SP.State.getActiveItem(),has=Boolean(a&&a.bitmap);
    previewResolutionMode=s.zoomMode;
    var compose=s.mode==='compose';
    $('dropzone').hidden=has||compose;$('preview-wrapper').hidden=!has&&!compose;syncActionState();syncMode();
    if(compose){
      latestGeometry=null;$('stage-filename').textContent='Composition';
      try{
        dimensions=SP.ComposeUI.render();
        var sc=SP.Compose.get(),count=sc.layers.length,fmt=s.optimize.format==='avif'&&!s.avifSupported?'webp':s.optimize.format;
        $('stage-pill').textContent=dimensions.w+' × '+dimensions.h+' px · '+count+' layer'+(count===1?'':'s')+(dimensions.previewCapped?' · Safe canvas limit':'');
        $('export-summary').textContent=SP.Compose.getMissingLayers({visibleOnly:true}).length?'Restore or remove missing layers to export':SP.Compose.hasRenderableLayers()?dimensions.w+' × '+dimensions.h+' px · '+fmt.toUpperCase():'Add visible layers to export';
        applyZoom();syncFilename();syncActionState();
      }catch(err){SP.ComposeUI.markError(err);$('stage-pill').textContent='Preview unavailable';$('export-summary').textContent='Preview error: '+(err.message||err);syncActionState();}
      return;
    }
    if(!has){$('export-summary').textContent='No image loaded';latestGeometry=null;dimensions=null;showSavings(null);syncFilename();return;}
    $('stage-filename').textContent=a.name;
    try {
      if(s.mode==='beautify'){
        var opts=getOpts(a,s.zoomMode==='fit'?MAX_PREVIEW:null),layout=SP.Renderer.getLayout(a.bitmap,s.beautify,opts);
        var full=SP.Renderer.getLayout(a.bitmap,s.beautify,getOpts(a));
        var rendered=SP.Renderer.renderBeautified(a.bitmap,s.beautify,opts);
        var cn=$('preview-canvas');drawTo(cn,rendered,rendered.width,rendered.height);release(rendered);
        latestGeometry=layout;dimensions={w:full.width,h:full.height};
        var label=full.width+' × '+full.height+' px · PNG';
        $('stage-pill').textContent=label+(full.safetyClamped?' · Safe canvas limit':'');
        $('layout-size').textContent='Output: '+full.width+' × '+full.height+' pixels';
        $('export-summary').textContent=label;
        applyZoom();syncFilename();
        if(SP.Annotations&&typeof SP.Annotations.onPreview==='function')SP.Annotations.onPreview(cn,a,layout);
        return;
      }
      latestGeometry=null;
      $('stage-pill').textContent='Encoding full-resolution comparison…';
      $('export-summary').textContent='Preparing preview…';showSavings(a,null,true);syncFilename();
      var snap={beautify:JSON.parse(JSON.stringify(s.beautify)),optimize:JSON.parse(JSON.stringify(s.optimize))};
      var snapshotItem={bitmap:a.bitmap,annotations:JSON.parse(JSON.stringify(a.annotations||[])),crop:a.crop?JSON.parse(JSON.stringify(a.crop)):null};
      var token=optToken;
      // Render a fast source preview immediately; compression uses the export-sized surface below.
      var limit=s.zoomMode==='fit'?MAX_PREVIEW:4096;
      var src=snap.optimize.sourceMode==='beautified'?SP.Renderer.renderBeautified(a.bitmap,snap.beautify,getOpts(snapshotItem,limit)):
        (snapshotItem.annotations.length||snapshotItem.crop?SP.Renderer.renderAnnotated(a.bitmap,snapshotItem.annotations,snapshotItem.crop,{maxDimension:limit}):a.bitmap);
      var sw=src.naturalWidth||src.width,sh=src.naturalHeight||src.height,scale=Math.min(1,limit/Math.max(sw,sh),Math.sqrt(16000000/(sw*sh)));
      var pw=Math.max(1,Math.floor(sw*scale)),ph=Math.max(1,Math.floor(sh*scale));
      drawTo($('split-before-canvas'),src,pw,ph);drawTo($('split-after-canvas'),src,pw,ph);if(src!==a.bitmap)release(src);
      $('split-before-label').textContent='Source';$('split-after-label').textContent='Preparing…';applySplit(s.splitPos);
      if(snap.optimize.sourceMode==='beautified') {
        var layoutFull=SP.Renderer.getLayout(a.bitmap,snap.beautify,getOpts(snapshotItem));
        dimensions={w:layoutFull.width,h:layoutFull.height};
      }else{
        var cw=snapshotItem.crop?snapshotItem.crop.w*a.width:a.width,ch=snapshotItem.crop?snapshotItem.crop.h*a.height:a.height;
        var capScale=Math.min(1,4096/Math.max(cw,ch),Math.sqrt(16000000/(cw*ch)));
        dimensions={w:Math.max(1,Math.floor(cw*capScale)),h:Math.max(1,Math.floor(ch*capScale)),previewCapped:capScale<1};
      }
      // At source-scale zoom, don't stretch the browser-safe comparison;
      // source and optimized previews share a common coordinate system.
      if(s.zoomMode==='100'){
        dimensions.previewCapped=Boolean(dimensions.previewCapped||pw<dimensions.w||ph<dimensions.h);
        dimensions.w=pw;dimensions.h=ph;
      }
      applyZoom();
      // Wait for a brief idle interval before running expensive native encoders.
      optTimer=setTimeout(function(){optTimer=0;encodeComparison(a,snapshotItem,snap,token,pw,ph);},s.optimize.targetSizeKB>0?400:180);
    }catch(err){$('export-summary').textContent='Preview error: '+(err.message||err);}
  }
  async function encodeComparison(item,a,snap,token,pw,ph) {
    if(token!==optToken)return;
    var controller=typeof AbortController!=='undefined'?new AbortController():null,source=null;
    optController=controller;
    try {
      source=snap.optimize.sourceMode==='beautified'?SP.Renderer.renderBeautified(a.bitmap,snap.beautify,getOpts(a)):
        (a.annotations.length||a.crop?SP.Renderer.renderAnnotated(a.bitmap,a.annotations,a.crop):a.bitmap);
      var res=await SP.Optimizer.optimizeSource(source,snap.optimize,{signal:controller&&controller.signal});
      if(token!==optToken)return;
      var img,url,bitmap;
      try {
        if(global.createImageBitmap){try{bitmap=await global.createImageBitmap(res.blob);}catch(_){}}
        if(bitmap)img=bitmap;else {url=URL.createObjectURL(res.blob);img=await new Promise(function(resolve,reject){var im=new Image();im.onload=function(){resolve(im);};im.onerror=function(){reject(new Error('Comparison image could not be decoded.'));};im.src=url;});}
        if(token!==optToken)return;
        drawTo($('split-after-canvas'),img,pw,ph);
      }finally{if(url)URL.revokeObjectURL(url);if(bitmap)bitmap.close();}
      if(token!==optToken)return;
      // Don't retain the blob just to display size information.
      lastResult={size:res.size,width:res.width,height:res.height,ext:res.ext,actualFormat:res.actualFormat,fallback:res.fallback,quality:res.quality,targetSizeKB:res.targetSizeKB,targetMet:res.targetMet,clamped:res.clamped};
      var d=delta(item,lastResult);
      $('split-after-label').textContent=res.actualFormat.toUpperCase()+' · '+d.text;
      $('stage-pill').textContent=res.width+' × '+res.height+' px · '+format(res.size)+(dimensions&&dimensions.previewCapped?' · Comparison limited to browser-safe preview':'');
      $('export-summary').textContent=format(item.originalSize)+' → '+format(res.size)+' · '+d.text;
      showSavings(item,lastResult,false);syncFilename();
    }catch(err){if(token===optToken&&err.name!=='AbortError'){$('export-summary').textContent='Preview error: '+err.message;$('split-after-label').textContent='Unavailable';showSavings(item,null,false);}}
    finally{if(source&&source!==a.bitmap)release(source);if(optController===controller)optController=null;}
  }

  function editable(target){return target&&(['INPUT','TEXTAREA','SELECT','BUTTON'].includes(target.tagName)||target.isContentEditable);}
  function bind() {
    $('mode-beautify').addEventListener('click',function(){SP.State.setMode('beautify');});
    $('mode-compose').addEventListener('click',function(){SP.State.setMode('compose');});
    $('mode-optimize').addEventListener('click',function(){SP.State.setMode('optimize');});
    $('design-tabs').addEventListener('click',function(e){var btn=e.target.closest('[data-design]');if(btn)setDesignTab(btn.dataset.design);});
    function tabKeys(group,callback,attr){group.addEventListener('keydown',function(e){if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;var buttons=Array.from(group.querySelectorAll('[role=tab]'));var i=buttons.indexOf(document.activeElement);if(i<0)return;e.preventDefault();i=e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;buttons[i].focus();callback(buttons[i].getAttribute(attr));});}
    tabKeys(document.querySelector('.mode-switch'),SP.State.setMode,'data-mode');tabKeys($('design-tabs'),setDesignTab,'data-design');
    $('split-range-input').addEventListener('input',function(){SP.State.setSplitPos(Number(this.value));});
    $('split-quick-actions').addEventListener('click',function(e){var b=e.target.closest('[data-split]');if(b)SP.State.setSplitPos(Number(b.dataset.split));});
    $('btn-zoom-fit').addEventListener('click',function(){SP.State.setZoom('fit',1);});
    $('btn-zoom-100').addEventListener('click',function(){SP.State.setZoom('100',1);});
    function zoomBy(factor){var s=state(),scale=s.zoomMode==='fit'&&dimensions?$('canvas-surface').clientWidth/dimensions.w:s.zoomScale;SP.State.setZoom('100',clamp(scale*factor,.25,4));}
    $('btn-zoom-out').addEventListener('click',function(){zoomBy(.8);});$('btn-zoom-in').addEventListener('click',function(){zoomBy(1.25);});
    function undo(){if(state().mode==='compose')SP.Compose.undo();else SP.State.undo();}
    function redo(){if(state().mode==='compose')SP.Compose.redo();else SP.State.redo();}
    function deleteLayer(){if(!state().busy)SP.ComposeUI.deleteSelection();}
    $('btn-undo').addEventListener('click',undo);$('btn-redo').addEventListener('click',redo);
    $('btn-reset').addEventListener('click',function(){if(state().mode==='compose'){SP.ComposeUI.resetTransform();return;}if(SP.State.resetBeautify)SP.State.resetBeautify();else SP.State.applyPreset(SP.Presets.STYLE_PRESETS[0]);showToast('Style reset','info');});
    $('btn-remove-active').addEventListener('click',function(){if(state().mode==='compose')deleteLayer();else removeItem(SP.State.getActiveItem());});
    $('btn-clear-queue').addEventListener('click',function(){if(state().busy)return;var referenced=SP.Compose.get().layers.some(function(l){return state().queue.some(function(item){return item.id===l.sourceId;});});var items=SP.State.clearQueue();if(items.length)showToast('Cleared '+items.length+' images'+(referenced?'. Composition layers reference missing sources; undo or remove these layers before saving.':''),referenced?'warning':'info',{duration:5000,undo:function(){SP.State.restoreUndoBin();}});});
    $('queue-list').addEventListener('keydown',function(e){
      if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
      var buttons=Array.from($('queue-list').querySelectorAll('.queue-select')),i=buttons.indexOf(document.activeElement);
      if(i<0)return;e.preventDefault();e.stopPropagation();var next=buttons[clamp(i+(e.key==='ArrowRight'?1:-1),0,buttons.length-1)];next.click();
    });
    document.addEventListener('keydown',function(e){
      var edit=editable(e.target),mod=e.metaKey||e.ctrlKey,key=e.key.toLowerCase(),s=state(),item=SP.State.getActiveItem();
      if(e.defaultPrevented||edit&&e.target.tagName!=='BUTTON')return;
      if(document.querySelector('dialog[open]'))return;
      var canExport=s.mode==='compose'?SP.ComposeUI.canExport():Boolean(item);
      if(s.mode==='compose'&&mod&&!s.busy&&key==='a'){e.preventDefault();SP.Compose.selectAll();}
      else if(s.mode==='compose'&&mod&&!s.busy&&key==='d'){e.preventDefault();SP.ComposeUI.duplicateSelection();}
      else if(s.mode==='compose'&&mod&&!s.busy&&key==='g'){e.preventDefault();if(e.shiftKey)SP.Compose.ungroup();else SP.Compose.group();}
      else if(mod&&key==='z'&&!s.busy){e.preventDefault();if(e.shiftKey)redo();else undo();}
      else if(mod&&key==='s'&&canExport&&!s.busy&&!bgLoading){e.preventDefault();SP.App&&SP.App.downloadActive();}
      else if(mod&&key==='c'&&canExport&&!s.busy&&!bgLoading&&!(global.getSelection&&String(global.getSelection()))){e.preventDefault();SP.App&&SP.App.copyActive();}
      else if(mod&&e.key==='Enter'&&canExport&&!s.busy&&!bgLoading){e.preventDefault();if(SP.App){if(s.mode!=='compose'&&s.queue.length>1)SP.App.exportAllZip();else SP.App.downloadActive();}}
      else if(!mod&&!edit&&!s.busy&&key==='1')SP.State.setMode('beautify');
      else if(!mod&&!edit&&!s.busy&&key==='2')SP.State.setMode('optimize');
      else if(!mod&&!edit&&!s.busy&&key==='3')SP.State.setMode('compose');
      else if(!mod&&!edit&&s.mode==='optimize'&&item&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){e.preventDefault();SP.State.setSplitPos(s.splitPos+(e.key==='ArrowRight'?5:-5));}
      else if(!mod&&!edit&&!s.busy&&(e.key==='Delete'||e.key==='Backspace')){
        if(s.mode==='compose'){e.preventDefault();deleteLayer();}
        else if(s.mode==='beautify'&&SP.Annotations&&SP.Annotations.hasSelection&&SP.Annotations.hasSelection()){e.preventDefault();SP.Annotations.deleteSelected();}
        else if(item){e.preventDefault();removeItem(item);}
      }
    });
    if(global.ResizeObserver){var ro=new ResizeObserver(applyZoom);ro.observe($('canvas-viewport'));}else global.addEventListener('resize',applyZoom);
  }
  function init() {
    buildBeautify();buildOptimize();SP.ComposeUI.init();bind();syncMode();syncBindings();renderQueue();applySplit(state().splitPos);syncFilename();schedulePreview();
    SP.State.subscribe(function(s,meta){
      var scope=meta&&meta.scope||'';
      if(scope==='splitPos'){applySplit(s.splitPos);return;}
      if(scope==='zoom'){if(previewResolutionMode!==s.zoomMode&&(s.mode==='compose'||SP.State.getActiveItem()))schedulePreview();else applyZoom();return;}
      if(scope==='theme'||scope==='stats'||scope==='undoBin')return;
      if(scope==='presets'){renderPresets();syncBindings();return;}
      if(scope==='history'){syncActionState();return;}
      if(scope==='busy'){renderQueue();syncActionState();if(s.busy&&(optTimer||optController)){invalidateOptimize();previewInterrupted=true;}else if(!s.busy&&previewInterrupted){previewInterrupted=false;schedulePreview();}return;}
      if(scope==='batch'||scope==='status'){renderQueue();syncActionState();return;}
      if(scope==='queue'||scope==='annotations'){renderQueue();}
      if(scope==='mode'){SP.ComposeUI.finishInteraction();syncMode();if(s.mode==='compose')SP.ComposeUI.modeEntered();renderQueue();}
      if(scope==='composition'){syncActionState();if(s.mode==='compose'){if(meta&&meta.reason==='select')SP.ComposeUI.drawOverlay();else schedulePreview();}return;}
      syncBindings();
      // Invalidate stale image exports only for settings that affect pixels, not filenames.
      var keys=meta&&meta.patch?Object.keys(meta.patch):[];
      if(scope==='optimize'&&s.mode==='compose'){SP.ComposeUI.sync();syncFilename();syncActionState();schedulePreview();return;}
      if(scope==='optimize'&&keys.length===1&&keys[0]==='filenamePattern'){syncFilename();return;}
      var changesOutput=scope==='mode'||(scope==='beautify'&&(s.mode==='beautify'||s.optimize.sourceMode==='beautified'))||(scope==='optimize'&&s.mode==='optimize');
      if(changesOutput&&!s.busy&&SP.Batch&&SP.Batch.invalidateOutputs){
        var stale=s.queue.filter(function(item){return item.status!=='ready'||item.outputBlob;});
        if(stale.length){SP.Batch.invalidateOutputs(stale);renderQueue();}
      }
      syncActionState();schedulePreview();
    });
    if(state().mode==='compose')SP.ComposeUI.modeEntered();
  }

  SP.UI={init:init,toast:showToast,setProgress:setProgress,renderPreview:schedulePreview,getPreviewGeometry:function(){return latestGeometry;}};
})(window);
