/* SnapPress 2.2 — universal artboard, selection, layout and layer inspector. */
(function(global){
  'use strict';
  var SP=global.SP=global.SP||{};
  var $=function(id){return document.getElementById(id);};
  var tabs=['layers','canvas','designs','export'];
  var currentTab='layers', layerBindings=[], canvasBindings=[], exportBindings=[], listSignature='';
  var layout=null, drag=null, sliderTransaction=null, textTransaction=null, renderOpts=null, draggingLayerId=null, error=null;
  var MAX_PREVIEW=1400;
  function state(){return SP.State.get();}
  function scene(){return SP.Compose.get();}
  function busy(){return state().busy;}
  function selected(){return SP.Compose.selected();}
  function selectedLayers(){return SP.Compose.selectedLayers();}
  function editableSelection(){return busy()?[]:selectedLayers().filter(function(l){return !l.locked;});}
  function kind(l){return l&&l.type||'image';}
  function wantsToggle(e){return Boolean($('compose-multi-select').checked||e&&(e.shiftKey||e.metaKey||e.ctrlKey));}
  function selectFromInput(id,e){finishText(false);SP.Compose.select(id,{toggle:wantsToggle(e),individual:Boolean(e&&e.altKey||$('compose-individual-select').checked)});}
  function deleteSelection(){return !busy()&&SP.Compose.removeSelected();}
  function duplicateSelection(){return !busy()&&SP.Compose.duplicateSelected();}
  function insert(type,props,focusText){
    if(busy())return;finishText(false);finishSlider(false);
    try{
      var l=SP.Compose.addLayer(type,props||{});
      if(!l){toast('The 60-layer limit has been reached.','warning');return;}
      showTab('layers');
      if(focusText){var field=$('compose-edit-text');if(field){field.focus();if(field.select)field.select();}}
    }catch(e){toast(e.message||'Could not add element','error');}
  }
  function clamp(v,min,max){return Math.max(min,Math.min(max,v));}
  function el(tag,attrs,children){
    var node=document.createElement(tag);
    Object.keys(attrs||{}).forEach(function(key){
      var val=attrs[key];if(val==null||val===false)return;
      if(key==='className')node.className=val;
      else if(key==='text')node.textContent=String(val);
      else if(key==='style')Object.assign(node.style,val);
      else if(key.indexOf('on')===0&&typeof val==='function')node.addEventListener(key.slice(2).toLowerCase(),val);
      else node.setAttribute(key,val===true?'':String(val));
    });
    (Array.isArray(children)?children:[children]).forEach(function(child){
      if(child==null||child===false)return;
      node.appendChild(typeof child==='string'||typeof child==='number'?document.createTextNode(String(child)):child);
    });
    return node;
  }
  function btn(label,title,fn,cls,id){
    return el('button',{type:'button',id:id,className:cls||'btn btn-sm',title:title,'aria-label':title||label,text:label,onClick:function(){if(!busy())fn();}});
  }
  function section(label,children){return el('section',{className:'panel-section'},[el('h3',{className:'section-title',text:label})].concat(children));}
  function field(label,input){return el('label',{className:'control-group'},[el('span',{className:'control-label',text:label}),input]);}
  function source(id){return state().queue.find(function(item){return item.id===id;});}
  function toast(text,type){if(SP.UI)SP.UI.toast(text,type||'info');}
  function canExport(){
    return !error&&SP.Compose.hasRenderableLayers()&&!SP.Compose.getMissingLayers({visibleOnly:true}).length;
  }
  function getSelectedEditable(){var ls=editableSelection();return ls.length===1&&selectedLayers().length===1?ls[0]:null;}
  function updateLayer(patch,options){var l=getSelectedEditable();if(l)SP.Compose.update(l.id,patch,options);}
  function finishSlider(cancel){
    if(!sliderTransaction)return;
    sliderTransaction=null;
    if(cancel)SP.Compose.cancel();else SP.Compose.commit();
  }
  function layerRange(key,label,min,max,unit,ratio,step){
    ratio=ratio||1;step=step||1;
    var r=el('input',{type:'range',min:min,max:max,step:step,className:'range-input','aria-label':label});
    var n=el('input',{type:'number',min:min,max:max,step:step,className:'control-number','aria-label':label+' value'});
    function set(v,options){var patch={};patch[key]=clamp(v,min,max)/ratio;updateLayer(patch,options);}
    r.addEventListener('pointerdown',function(){
      var l=getSelectedEditable();if(!l)return;finishText(false);finishSlider(false);
      SP.Compose.begin();sliderTransaction={input:r,id:l.id};
    });
    r.addEventListener('input',function(){
      var l=getSelectedEditable();if(!l)return;
      if(!sliderTransaction||sliderTransaction.input!==r){finishText(false);finishSlider(false);SP.Compose.begin();sliderTransaction={input:r,id:l.id};}
      if(sliderTransaction.id===l.id)set(Number(r.value),{history:false});
    });
    r.addEventListener('change',function(){finishSlider(false);});
    r.addEventListener('blur',function(){if(sliderTransaction&&sliderTransaction.input===r)finishSlider(false);});
    r.addEventListener('pointercancel',function(){if(sliderTransaction&&sliderTransaction.input===r)finishSlider(true);});
    n.addEventListener('change',function(){var v=n.value!==''?Number(n.value):Number(r.value);if(!Number.isFinite(v))v=Number(r.value);set(v);var l=selected();if(l)n.value=Number((Math.round(Number(l[key])*ratio/step)*step).toFixed(3));});
    layerBindings.push(function(l){
      var disabled=!l||l.locked||busy(), raw=l&&Number(l[key]), value=Number.isFinite(raw)?Math.round(raw*ratio/step)*step:min;
      r.disabled=n.disabled=disabled;
      r.value=value;if(document.activeElement!==n)n.value=Number(value.toFixed(3));
    });
    return el('div',{className:'control-group'},[el('div',{className:'control-header'},[el('span',{className:'control-label',text:label}),el('div',{className:'panel-row'},[n,el('span',{className:'control-value',text:unit})])]),r]);
  }
  function layerInput(key,label,choices){

    var control=choices?el('select',{className:'select-input','aria-label':label},choices.map(function(opt){return el('option',{value:opt[0],text:opt[1]});})):
      el('input',{type:'text',className:'text-input',maxlength:100,'aria-label':label});
    control.addEventListener('change',function(){var patch={};patch[key]=control.value;updateLayer(patch);});
    layerBindings.push(function(l){control.disabled=!l||l.locked||busy();if(document.activeElement!==control||choices)control.value=l&&l[key]!=null?l[key]:'';});
    return field(label,control);
  }
  function finishText(cancel){
    if(!textTransaction)return;
    textTransaction=null;
    if(cancel)SP.Compose.cancel();else SP.Compose.commit();
  }
  function layerText(){
    var control=el('textarea',{id:'compose-edit-text',rows:3,maxlength:4000,className:'text-input compose-text-editor','aria-label':'Text content'});
    control.addEventListener('input',function(){
      var l=getSelectedEditable();if(!l||kind(l)!=='text')return;
      if(!textTransaction||textTransaction.id!==l.id){
        finishSlider(false);finishText(false);
        if(!SP.Compose.begin())return;textTransaction={id:l.id};
      }
      SP.Compose.update(l.id,{text:control.value},{history:false});
    });
    control.addEventListener('change',function(){
      if(textTransaction)finishText(false);else updateLayer({text:control.value});
    });
    control.addEventListener('blur',function(){finishText(false);});
    control.addEventListener('keydown',function(e){
      if(e.key==='Escape'&&textTransaction){e.preventDefault();e.stopPropagation();finishText(true);var l=selected();if(l&&kind(l)==='text')control.value=l.text;}
      else if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();finishText(false);control.blur();}
    });
    layerBindings.push(function(l){control.disabled=!l||kind(l)!=='text'||l.locked||busy();if(document.activeElement!==control)control.value=l&&kind(l)==='text'?l.text:'';});
    return field('Text content',control);
  }
  function layerColor(key,label,allowTransparent){
    var input=el('input',{type:'color',className:'color-input','aria-label':label});
    var code=el('span',{className:'control-value'});
    var none=allowTransparent?el('input',{type:'checkbox','aria-label':'Transparent '+label.toLowerCase()}):null;
    input.addEventListener('change',function(){var patch={};patch[key]=input.value;updateLayer(patch);});
    if(none)none.addEventListener('change',function(){var patch={};patch[key]=none.checked?'transparent':input.value;updateLayer(patch);});
    layerBindings.push(function(l){
      var disabled=!l||l.locked||busy(),val=l&&l[key];
      if(none){none.disabled=disabled;none.checked=val==='transparent';}
      input.disabled=disabled;
      if(/^#[a-f0-9]{3}$/i.test(val||''))input.value='#'+val.slice(1).split('').map(function(c){return c+c;}).join('');
      else if(/^#[a-f0-9]{6}$/i.test(val||''))input.value=val;
      code.textContent=val==='transparent'?'None':val||'';
    });
    return el('div',{className:'color-field'},[el('span',{className:'control-label',text:label}),el('div',{className:'panel-row compose-color-controls'},[code,input,none?el('label',{className:'compose-snap'},[none,' None']):null])]);
  }
  function resetTransform(){
    var ls=editableSelection();if(!ls.length)return false;
    if(selectedLayers().length===1){var l=ls[0];updateLayer({x:.5,y:.5,width:kind(l)==='image'?.65:kind(l)==='text'?.5:.25,rotation:0,tiltX:0,tiltY:0});}
    else SP.Compose.updateMany(ls.map(function(l){return l.id;}),{rotation:0,tiltX:0,tiltY:0});
    return true;
  }
  function addSource(id){
    if(busy()||!id)return;
    try{var l=SP.Compose.add(id);if(l)showTab('layers');else toast('This composition cannot accept another layer.','warning');}catch(e){toast(e.message||'Could not add layer','error');}
  }
  function addAll(){
    if(busy())return;
    try{var added=SP.Compose.addAll();if(added&&added.length){showTab('layers');toast('Added '+added.length+' source'+(added.length===1?'':'s')+' as layers','success');}else toast('All available sources are already in the composition.','info');}
    catch(e){toast(e.message||'Could not add sources','error');}
  }
  function buildLayers(panel){
    var count=el('span',{id:'compose-layer-count',className:'compose-layer-count'});
    var clearAll=btn('Clear layers','Remove all layers from composition',function(){
      if(scene().layers.length){SP.Compose.clear();toast('Layers cleared. Undo to restore.','info');}
    },'btn btn-sm btn-ghost','compose-clear-layers');
    var list=el('ul',{id:'compose-layer-list',className:'compose-layer-list','aria-label':'Layers, frontmost first'});
    var selectAll=btn('Select all','Select all layers',function(){SP.Compose.selectAll();},'btn btn-sm btn-ghost','compose-select-all');
    var deselect=btn('Deselect','Clear layer selection',function(){SP.Compose.select(null);},'btn btn-sm btn-ghost','compose-deselect-all');
    var individual=el('input',{id:'compose-individual-select',type:'checkbox'});
    panel.appendChild(section('Layers',[el('div',{className:'panel-row'},[count,clearAll]),list,
      el('div',{className:'panel-row compose-layer-list-actions'},[selectAll,deselect]),
      el('label',{className:'compose-snap','title':'Select one layer inside a group instead of the entire group'},[individual,' Edit individual group member']),
      el('p',{id:'compose-missing-warning',className:'compose-warning',hidden:true,role:'status'})]));

    var identity=el('div',{id:'compose-selected-identity',className:'compose-selected-identity'});
    var duplicate=btn('Duplicate','Duplicate selected layers',duplicateSelection,'btn btn-sm','compose-duplicate');
    var reset=btn('Reset transform','Reset selected layer rotation, tilt or position',resetTransform,'btn btn-sm','compose-reset-transform');
    var order=el('div',{className:'compose-order-actions'},[
      btn('⤒','Bring selection to front',function(){SP.Compose.reorderSelected('front');},'btn btn-sm btn-ghost','compose-front'),
      btn('↑','Bring selection forward',function(){SP.Compose.reorderSelected(1);},'btn btn-sm btn-ghost','compose-forward'),
      btn('↓','Send selection backward',function(){SP.Compose.reorderSelected(-1);},'btn btn-sm btn-ghost','compose-backward'),
      btn('⤓','Send selection to back',function(){SP.Compose.reorderSelected('back');},'btn btn-sm btn-ghost','compose-back'),
      btn('Delete','Delete selected layers',deleteSelection,'btn btn-sm btn-danger-ghost','compose-delete-layer')
    ]);
    var group=btn('Group','Group selected layers',function(){SP.Compose.group();},'btn btn-sm','compose-group');
    var ungroup=btn('Ungroup','Ungroup selected layers',function(){SP.Compose.ungroup();},'btn btn-sm','compose-ungroup');
    var actions=section('Selection',[identity,order,el('div',{className:'panel-grid-2'},[duplicate,reset]),el('div',{className:'panel-grid-2'},[group,ungroup])]);
    actions.id='compose-selection-actions';
    panel.appendChild(actions);

    var alignments=[['left','Left'],['center','Center'],['right','Right'],['top','Top'],['middle','Middle'],['bottom','Bottom']];
    var alignGrid=el('div',{className:'compose-align-grid'},alignments.map(function(v){
      var b=btn(v[1],'Align selection '+v[1].toLowerCase(),function(){SP.Compose.align(v[0]);},'btn btn-sm','compose-align-'+v[0]);
      return b;
    }));
    var distributeGrid=el('div',{className:'panel-grid-2'},[
      btn('Horizontal','Distribute horizontally',function(){SP.Compose.distribute('horizontal');},'btn btn-sm','compose-distribute-horizontal'),
      btn('Vertical','Distribute vertically',function(){SP.Compose.distribute('vertical');},'btn btn-sm','compose-distribute-vertical')]);
    var multi=section('Align & distribute',[alignGrid,el('span',{className:'control-label',text:'Equal spacing'}),distributeGrid,
      el('p',{className:'helper-note',text:'Align one selection to the canvas, multiple selections to each other. Distribute at least three separate layers or groups.'})]);
    multi.id='compose-align-section';
    panel.appendChild(multi);

    var layerProps=el('div',{id:'compose-layer-properties'},[
      section('Layer details',[layerInput('name','Layer name')]),
      section('Transform',[
        layerRange('width','Width',5,200,'%',100),layerRange('x','Horizontal center',0,100,'%',100),layerRange('y','Vertical center',0,100,'%',100),
        layerRange('rotation','Rotation',-180,180,'°'),
        layerRange('tiltX','Perspective tilt X',-60,60,'°'),layerRange('tiltY','Perspective tilt Y',-60,60,'°')
      ])
    ]);
    var image=section('Image appearance',[
      layerInput('frame','Device frame',SP.Presets.FRAMES.map(function(f){return[f.id,f.label];})),
      layerInput('frameTitle','Frame title'),layerRange('radius','Corner radius',0,160,'px')
    ]);
    image.id='compose-image-properties';
    var text=section('Typography',[
      layerText(),
      layerInput('fontFamily','Typeface',[['system','Sans serif'],['serif','Serif'],['mono','Monospace']]),
      layerInput('fontWeight','Weight',[['400','Regular'],['600','Semibold'],['700','Bold']]),
      layerInput('align','Text alignment',[['left','Left'],['center','Center'],['right','Right']]),
      layerRange('fontSize','Font size',2,40,'% of width'),layerColor('color','Text color',false),
      layerRange('sourceAspect','Text box ratio',.2,8,': 1',1,.1),el('p',{className:'helper-note',text:'Text wraps and shrinks to fit the box. Increase width or reduce its aspect ratio for more room.'})
    ]);
    text.id='compose-text-properties';
    var shape=section('Shape appearance',[
      layerInput('shape','Shape',[['rectangle','Rectangle'],['ellipse','Ellipse'],['triangle','Triangle'],['diamond','Diamond'],['line','Line'],['arrow','Arrow']]),
      layerColor('fill','Fill',true),layerColor('stroke','Stroke',true),layerRange('strokeWidth','Stroke width',0,12,'% of width',1,.25),
      layerRange('radius','Corner radius',0,160,'px'),layerRange('sourceAspect','Aspect ratio',.2,8,': 1',1,.1)
    ]);
    shape.id='compose-shape-properties';
    var graphic=section('Graphic appearance',[
      layerInput('graphic','Symbol',[['star','Star'],['check','Check'],['sparkles','Sparkles'],['heart','Heart'],['bolt','Bolt'],['grid','Grid'],['arrow-up-right','Diagonal arrow']]),
      layerColor('color','Symbol color',false),layerRange('sourceAspect','Aspect ratio',.2,8,': 1',1,.1)
    ]);
    graphic.id='compose-graphic-properties';
    layerProps.append(image,text,shape,graphic,section('Layer finish',[
      layerRange('shadow','Shadow',0,100,'%'),layerRange('opacity','Opacity',0,100,'%')
    ]));
    panel.append(layerProps,el('div',{id:'compose-no-selection',className:'compose-no-selection',text:'Select a layer in the list or on the artboard to edit it.'}));

    var layouts=[['side-by-side','Side by side'],['grid','Grid'],['stack','Stack'],['overlap','Overlap']];
    var grid=el('div',{className:'compose-layout-grid'},layouts.map(function(entry){
      var b=el('button',{type:'button',className:'compose-layout-button','data-layout':entry[0],title:'Arrange visible layers: '+entry[1],'aria-label':entry[1],onClick:function(){if(!busy())SP.Compose.arrange(entry[0]);}},
        [el('span',{className:'compose-layout-thumbnail layout-'+entry[0],'aria-hidden':'true'},[el('i'),el('i'),el('i'),el('i')]),el('span',{text:entry[1]})]);
      canvasBindings.push(function(){b.disabled=busy()||!scene().layers.some(function(l){return l.visible&&!l.locked;});});return b;
    }));
    panel.appendChild(section('Quick layout',[grid,el('p',{className:'helper-note',text:'Rearrange visible, unlocked layers. Undo to restore your custom layout.'})]));
  }
  function buildCanvas(panel){
    var presets=[['Wide',1600,900],['Square',1080,1080],['Portrait',1080,1350],['Story',1080,1920],['LinkedIn',1200,627],['OG Image',1200,630]];
    var sizeGrid=el('div',{className:'compose-size-grid'},presets.map(function(p){
      var b=btn(p[0],p[0]+': '+p[1]+' × '+p[2]+' pixels',function(){SP.Compose.setSize(p[1],p[2]);},'compose-size-button');
      b.appendChild(el('span',{className:'compose-size-hint',text:p[1]+' × '+p[2]}));
      canvasBindings.push(function(){var s=scene(),yes=s.width===p[1]&&s.height===p[2];b.classList.toggle('is-active',yes);b.setAttribute('aria-pressed',String(yes));});
      return b;
    }));
    var width=el('input',{id:'compose-width',type:'number',min:1,max:4096,step:1,className:'text-input','aria-label':'Composition width'});
    var height=el('input',{id:'compose-height',type:'number',min:1,max:4096,step:1,className:'text-input','aria-label':'Composition height'});
    function applySize(){
      if(busy())return;var s=scene(),w=width.value!==''?Number(width.value):s.width,h=height.value!==''?Number(height.value):s.height;
      SP.Compose.setSize(Number.isFinite(w)?Math.round(w):s.width,Number.isFinite(h)?Math.round(h):s.height);
      width.value=scene().width;height.value=scene().height;
    }
    width.addEventListener('change',applySize);height.addEventListener('change',applySize);
    canvasBindings.push(function(){var s=scene();if(document.activeElement!==width)width.value=s.width;if(document.activeElement!==height)height.value=s.height;});
    panel.appendChild(section('Canvas dimensions',[sizeGrid,el('div',{className:'panel-grid-2'},[field('Width (px)',width),field('Height (px)',height)]),
      el('p',{className:'helper-note',text:'Exact custom canvas sizes, up to the 4096 px / 16 MP safety limit.'})]));
    var backgroundChoices=[['custom','Custom solid'],['custom-gradient','Custom gradient'],['smart','Smart color'],['image','Local photo']].concat(SP.Presets.GRADIENTS.map(function(g){return[g.id,g.name];}));
    function beautySelect(key,label,choices){
      var select=el('select',{className:'select-input','aria-label':label},choices.map(function(c){return el('option',{value:c[0],text:c[1]});}));
      canvasBindings.push(function(){select.value=state().beautify[key];});
      select.addEventListener('change',function(){
        if(busy())return;
        if(key==='bgId'&&select.value==='image'&&!state().beautify.bgImageId){
          $('bg-image-input').click();select.value=state().beautify.bgId;return;
        }
        var p={};p[key]=select.value;SP.State.updateBeautify(p);
      });
      return field(label,select);
    }
    function beautyColor(key,label){
      var input=el('input',{type:'color',className:'color-input','aria-label':label});
      var readout=el('span',{className:'color-value'});
      input.addEventListener('input',function(){if(busy())return;var p={};p[key]=input.value;SP.State.updateBeautify(p,{history:'debounce'});});
      canvasBindings.push(function(){var v=state().beautify[key];if(/^#[0-9a-f]{6}$/i.test(v)){input.value=v;readout.textContent=v.toUpperCase();}});
      return el('div',{className:'color-field'},[el('span',{className:'control-label',text:label}),el('div',{className:'panel-row'},[readout,input])]);
    }
    function beautyNumber(key,label,min,max,unit){
      var input=el('input',{type:'range',min:min,max:max,step:1,className:'range-input','aria-label':label}),value=el('span',{className:'control-value'});
      input.addEventListener('input',function(){if(busy())return;var p={};p[key]=Number(input.value);SP.State.updateBeautify(p,{history:'debounce'});});
      canvasBindings.push(function(){var v=state().beautify[key];input.value=v;value.textContent=v+unit;});
      return el('div',{className:'control-group'},[el('div',{className:'control-header'},[el('span',{className:'control-label',text:label}),value]),input]);
    }
    var solid=el('div',{className:'control-group'},beautyColor('customColor','Solid color'));
    var gradient=el('div',{className:'control-group'},[beautyColor('gradientStart','Gradient start'),beautyColor('gradientEnd','Gradient end'),beautyNumber('gradientAngle','Angle',0,360,'°')]);
    var image=el('div',{className:'control-group'},[btn('Choose photo','Choose local background photo',function(){$('bg-image-input').click();}),beautyNumber('bgImageBlur','Blur',0,100,' px'),beautyNumber('bgImageDim','Dim',0,100,'%')]);
    var pattern=beautyNumber('patternOpacity','Pattern opacity',0,100,'%');
    var swatch=el('div',{id:'compose-backdrop-sample',className:'compose-backdrop-sample canvas-checker'});
    canvasBindings.push(function(){
      var v=state().beautify,id=v.bgId,def=SP.Presets.GRADIENTS.find(function(g){return g.id===id;});
      solid.hidden=id!=='custom';gradient.hidden=id!=='custom-gradient';image.hidden=id!=='image';pattern.hidden=v.pattern==='none';
      swatch.style.background=def?def.css:id==='custom'?v.customColor:id==='custom-gradient'?'linear-gradient('+v.gradientAngle+'deg,'+v.gradientStart+','+v.gradientEnd+')':'';
      swatch.textContent=id==='image'?'Local photo':id==='smart'?'Smart color':'';
    });
    panel.appendChild(section('Backdrop',[swatch,beautySelect('bgId','Background',backgroundChoices),solid,gradient,image,
      beautySelect('pattern','Pattern',[['none','None'],['dots','Dots'],['grid','Grid'],['lines','Diagonal lines']]),pattern,
      beautyNumber('grain','Grain',0,100,'%'),
      el('p',{className:'helper-note',text:'Backdrop settings (and their style history) are shared with Beautify. Frames, perspective and shadows belong to each layer.'})]));
  }
  function buildExport(panel){
    var formats=el('div',{className:'panel-grid-2'},[['png','PNG'],['webp','WebP'],['jpeg','JPEG'],['avif','AVIF']].map(function(f){
      var b=btn(f[1],f[1]+' composition export',function(){SP.State.updateOptimize({format:f[0]});},'chip');
      exportBindings.push(function(){var yes=state().optimize.format===f[0];b.classList.toggle('is-active',yes);b.setAttribute('aria-pressed',String(yes));});
      return b;
    }));
    var q=el('input',{type:'range',min:1,max:100,step:1,className:'range-input','aria-label':'Composition export quality'}),qValue=el('span',{className:'control-value'});
    q.addEventListener('input',function(){if(!busy())SP.State.updateOptimize({quality:Number(q.value)});});
    var color=el('input',{type:'color',className:'color-input','aria-label':'Composition JPEG background'});
    color.addEventListener('input',function(){if(!busy())SP.State.updateOptimize({jpegBg:color.value});});
    var jpegRow=el('div',{className:'color-field'},[el('span',{className:'control-label',text:'JPEG background'}),color]);
    var target=el('input',{type:'number',min:0,max:1048576,step:1,className:'text-input','aria-label':'Composition target file size in KB'});
    target.addEventListener('change',function(){if(!busy())SP.State.updateOptimize({targetSizeKB:Math.max(0,Math.round(Number(target.value)||0))});});
    var note=el('p',{className:'helper-note'});
    var filename=el('input',{type:'text',maxlength:180,className:'text-input','aria-label':'Composition filename pattern'});
    filename.addEventListener('input',function(){if(!busy())SP.State.updateOptimize({filenamePattern:filename.value});});
    var ex=el('p',{className:'helper-note'});
    exportBindings.push(function(){
      var o=state().optimize,png=o.format==='png';q.value=o.quality;q.disabled=png||busy();
      qValue.textContent=png?'Lossless':o.quality+'%';color.value=o.jpegBg;color.disabled=busy();jpegRow.hidden=o.format!=='jpeg';
      if(document.activeElement!==target)target.value=o.targetSizeKB||0;target.disabled=png||busy();
      note.textContent=png?'Lossless PNG ignores quality and target file size.':o.format==='avif'&&!state().avifSupported?'AVIF encoding is not supported here. SnapPress will use WebP or PNG.':'Target size is best effort; 0 disables it. Resolution is preserved.';
      if(document.activeElement!==filename)filename.value=o.filenamePattern;
      var ext=o.format==='jpeg'?'jpg':o.format==='avif'&&!state().avifSupported?'webp':o.format;
      ex.textContent='Example: '+SP.Optimizer.formatFilename('composition.png',o.filenamePattern,ext,1);
    });
    panel.append(section('Composition export',[formats,note,el('div',{className:'control-group'},[el('div',{className:'control-header'},[el('span',{className:'control-label',text:'Quality'}),qValue]),q]),jpegRow,field('Target size (KB, 0 = off)',target)]),
      section('File name',[field('Filename pattern',filename),ex]),
      section('Output',[el('p',{className:'helper-note',text:'Download flattens the canvas into one image. Copy writes the selected output as PNG. Save project keeps editable layers and original sources.'})]));
  }
  function showTab(tab){
    if(!tabs.includes(tab))return;
    currentTab=tab;
    tabs.forEach(function(id){var yes=id===tab;$('compose-tab-'+id).setAttribute('aria-selected',String(yes));$('compose-tab-'+id).tabIndex=yes?0:-1;$('compose-panel-'+id).hidden=!yes;});
    var scroll=document.querySelector('.inspector-scroll');if(scroll)scroll.scrollTop=0;
  }
  function modeEntered(){
    // Busy project restores must preserve the saved scene exactly.
    if(!busy()&&!scene().layers.length&&state().activeId)SP.Compose.add(state().activeId);
  }
  var symbolGlyphs={'star':'★','check':'✓','sparkles':'✦','heart':'♥','bolt':'ϟ','grid':'▦','arrow-up-right':'↗'};
  var shapeGlyphs={'rectangle':'▰','ellipse':'●','triangle':'▲','diamond':'◆','line':'—','arrow':'→'};
  function renderLayerList(){
    var s=scene(),queue=state().queue,list=$('compose-layer-list'),ids=new Set(s.selectedIds||[s.selectedId]);
    var signature=JSON.stringify([s.layers.map(function(l){return[l.id,l.sourceId,l.type,l.name,l.visible,l.locked,l.groupId,l.shape,l.graphic,l.fill,l.color];}),s.selectedIds,s.selectedId,queue.map(function(q){return[q.id,q.name,q.thumbnailUrl];}),busy()]);
    if(signature===listSignature)return;listSignature=signature;
    var oldFocus=document.activeElement,oldFocusKey=oldFocus&&oldFocus.dataset&&oldFocus.dataset.layerFocus;
    list.replaceChildren();var focusTarget=null,groupNames=new Map();
    s.layers.forEach(function(l){if(l.groupId&&!groupNames.has(l.groupId))groupNames.set(l.groupId,'Group '+(groupNames.size+1));});
    s.layers.slice().reverse().forEach(function(l){
      var type=kind(l),item=type==='image'?source(l.sourceId):null,current=ids.has(l.id),canDrag=!busy()&&!l.locked&&!l.groupId;
      var row=el('li',{className:'compose-layer-row'+(current?' is-selected':'')+(!l.visible?' is-hidden-layer':'')+(l.groupId?' is-grouped':''),'data-layer-id':l.id,draggable:canDrag?'true':'false'});
      var label=type==='image'?(item?item.name:'Source missing'):type==='text'?'Text':type==='shape'?'Shape':'Graphic';
      if(l.groupId)label=groupNames.get(l.groupId)+' · '+label;
      if(l.locked)label+=' · Locked';else if(!l.visible)label+=' · Hidden';
      var thumb=item&&item.thumbnailUrl?el('img',{src:item.thumbnailUrl,alt:'',className:'compose-layer-thumb'}):el('span',{className:'compose-layer-thumb compose-thumb-empty compose-thumb-'+type,'aria-hidden':'true',text:type==='text'?'T':type==='shape'?(shapeGlyphs[l.shape]||'▰'):type==='graphic'?(symbolGlyphs[l.graphic]||'✦'):item?'◫':'!'});
      if(type!=='image'){
        var c=type==='shape'?(l.fill==='transparent'?l.stroke:l.fill):l.color;
        if(/^#[a-f0-9]{6}$/i.test(c||''))thumb.style.color=c;
      }
      var select=el('button',{type:'button',className:'compose-layer-select','aria-pressed':String(current),'aria-label':'Select '+l.name+(l.groupId?' ('+groupNames.get(l.groupId)+')':''),'data-layer-focus':'select-'+l.id,disabled:busy(),onClick:function(e){selectFromInput(l.id,e);}},[
        thumb,el('span',{className:'compose-layer-text'},[el('span',{className:'compose-layer-name',text:l.name}),el('small',{text:label})])
      ]);
      var show=btn(l.visible?'◉':'○',l.visible?'Hide '+l.name:'Show '+l.name,function(){SP.Compose.update(l.id,{visible:!l.visible});},'compose-icon-btn');
      show.setAttribute('aria-pressed',String(l.visible));show.setAttribute('data-layer-focus','visible-'+l.id);
      var lock=btn(l.locked?'🔒':'🔓',l.locked?'Unlock '+l.name:'Lock '+l.name,function(){SP.Compose.update(l.id,{locked:!l.locked});},'compose-icon-btn');
      lock.setAttribute('aria-pressed',String(l.locked));lock.setAttribute('data-layer-focus','lock-'+l.id);
      show.disabled=lock.disabled=busy();
      row.append(select,show,lock);
      row.addEventListener('dragstart',function(e){
        if(!canDrag){e.preventDefault();return;}
        draggingLayerId=l.id;
        if(e.dataTransfer){e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',l.id);}
      });
      row.addEventListener('dragover',function(e){
        if(!draggingLayerId||draggingLayerId===l.id||l.groupId)return;e.preventDefault();if(e.dataTransfer)e.dataTransfer.dropEffect='move';row.classList.toggle('is-drop-target',true);
      });
      row.addEventListener('dragleave',function(){row.classList.toggle('is-drop-target',false);});
      row.addEventListener('drop',function(e){
        if(!draggingLayerId||l.groupId)return;e.preventDefault();e.stopPropagation();
        var index=scene().layers.findIndex(function(x){return x.id===l.id;});
        if(index>=0)SP.Compose.move(draggingLayerId,index);
        draggingLayerId=null;row.classList.toggle('is-drop-target',false);
      });
      row.addEventListener('dragend',function(){draggingLayerId=null;});
      if(oldFocusKey){[select,show,lock].forEach(function(b){if(b.dataset.layerFocus===oldFocusKey)focusTarget=b;});}
      list.appendChild(row);
    });
    if(!s.layers.length)list.appendChild(el('li',{className:'compose-list-empty',text:'No layers yet. Insert an image, text, shape or graphic.'}));
    if(focusTarget)focusTarget.focus({preventScroll:true});
  }
  function sync(){
    if(!SP.Compose)return;
    var s=scene(),ls=selectedLayers(),l=ls.length===1?ls[0]:null,editable=editableSelection(),count=ls.length,missing=SP.Compose.getMissingLayers(),missingVisible=SP.Compose.getMissingLayers({visibleOnly:true});
    renderLayerList();
    $('compose-layer-count').textContent=s.layers.length+' layer'+(s.layers.length===1?'':'s')+' · '+s.layers.filter(function(a){return a.visible;}).length+' visible';
    $('compose-clear-layers').disabled=busy()||!s.layers.length;
    $('compose-select-all').disabled=busy()||!s.layers.some(function(a){return a.visible&&!a.locked;})||s.layers.filter(function(a){return a.visible&&!a.locked;}).every(function(a){return ls.indexOf(a)>=0;});
    $('compose-deselect-all').disabled=busy()||!count;
    var warning=$('compose-missing-warning');warning.hidden=!missing.length;
    warning.textContent=missing.length?(missingVisible.length?'Export blocked: ':'')+missing.length+' layer'+(missing.length===1?' references':'s reference')+' a removed source. Restore the source (Undo) or remove the layer.':'';
    $('compose-stage-selection').textContent=l?(l.locked?'Locked: ':'Selected: ')+l.name:count?count+' layers selected':'No layer selected';
    $('compose-layer-properties').hidden=!l;$('compose-no-selection').hidden=Boolean(count);
    $('compose-image-properties').hidden=!l||kind(l)!=='image';
    $('compose-text-properties').hidden=!l||kind(l)!=='text';
    $('compose-shape-properties').hidden=!l||kind(l)!=='shape';
    $('compose-graphic-properties').hidden=!l||kind(l)!=='graphic';
    $('compose-selection-actions').hidden=!count;
    $('compose-align-section').hidden=!count;
    var units=new Set(ls.map(function(a){return a.groupId||a.id;})).size;
    var selectedGroups=new Set(ls.map(function(a){return a.groupId;}).filter(Boolean));
    $('compose-selected-identity').textContent=l?l.name+(l.locked?' · locked':''):count?count+' selected'+(units===1?' · Group':editable.length!==count?' · '+(count-editable.length)+' locked':''):'';
    var indices=editable.map(function(a){return s.layers.indexOf(a);}),lowest=Math.min.apply(Math,indices),highest=Math.max.apply(Math,indices);
    ['compose-front','compose-forward'].forEach(function(id){$(id).disabled=!editable.length||highest===s.layers.length-1&&indices.length===s.layers.length-lowest;});
    ['compose-back','compose-backward'].forEach(function(id){$(id).disabled=!editable.length||lowest===0&&indices.length===highest+1;});
    ['compose-reset-transform','compose-delete-layer'].forEach(function(id){$(id).disabled=!editable.length;});
    $('compose-duplicate').disabled=!editable.length||s.layers.length+editable.length>SP.Compose.MAX_LAYERS;
    $('compose-group').disabled=editable.length<2||editable.length!==count||units<2;
    $('compose-ungroup').disabled=busy()||!selectedGroups.size||s.layers.some(function(a){return a.locked&&selectedGroups.has(a.groupId);});
    var visibleEditable=editable.filter(function(a){return a.visible;});
    var alignUnits=new Set(visibleEditable.map(function(a){return a.groupId||a.id;})).size;
    var canArrange=Boolean(visibleEditable.length)&&visibleEditable.length===count;
    ['left','center','right','top','middle','bottom'].forEach(function(side){$('compose-align-'+side).disabled=!canArrange;});
    ['horizontal','vertical'].forEach(function(axis){$('compose-distribute-'+axis).disabled=!canArrange||alignUnits<3;});
    var atLimit=s.layers.length>=SP.Compose.MAX_LAYERS;
    $('compose-add-active').disabled=busy()||!state().activeId||atLimit;
    $('compose-add-all').disabled=busy()||!state().queue.some(function(q){return !s.layers.some(function(a){return a.sourceId===q.id;});})||atLimit;
    ['compose-add-text','compose-add-shape','compose-add-graphic','compose-empty-text'].forEach(function(id){$(id).disabled=busy()||atLimit;});
    ['compose-snap','compose-multi-select','compose-individual-select'].forEach(function(id){$(id).disabled=busy();});
    $('compose-import-source').disabled=busy();
    $('compose-empty').hidden=Boolean(s.layers.length);
    $('compose-empty').querySelector('p').textContent=state().queue.length?'Add text or the selected image source to begin.':'Add text, a shape, a graphic or an image to start designing.';
    $('compose-import-source').textContent=state().queue.length?'Add selected image':'Choose images';
    layerBindings.forEach(function(fn){fn(l);});canvasBindings.forEach(function(fn){fn();});exportBindings.forEach(function(fn){fn();});
    if(SP.CreativeTemplates&&SP.CreativeTemplates.sync)SP.CreativeTemplates.sync();
  }
  function overlayContext(){
    var c=$('compose-overlay');return c&&c.getContext('2d');
  }
  function normalizedBounds(geometries,w,h){
    if(!geometries.length)return null;
    var points=[];geometries.forEach(function(g){if(g.quad)points=points.concat(g.quad);});
    if(!points.length)return null;
    var x=points.map(function(p){return p.x/w;}),y=points.map(function(p){return p.y/h;});
    return {left:Math.min.apply(null,x),right:Math.max.apply(null,x),top:Math.min.apply(null,y),bottom:Math.max.apply(null,y)};
  }
  function drawOverlay(){
    if(!layout||state().mode!=='compose')return;
    var cn=$('compose-overlay'),ctx=overlayContext();if(!ctx)return;
    if(cn.width!==layout.width)cn.width=layout.width;if(cn.height!==layout.height)cn.height=layout.height;
    ctx.clearRect(0,0,cn.width,cn.height);
    var ls=selectedLayers(),ids=new Set(ls.map(function(l){return l.id;}));
    var geoms=layout.layers.filter(function(a){return ids.has(a.id)&&a.layer.visible&&a.layer.opacity>0&&a.quad&&a.quad.length===4;});
    var k=cn.width/Math.max(1,cn.clientWidth||cn.width);
    if(drag&&(drag.snapX!==null||drag.snapY!==null)){
      ctx.save();ctx.strokeStyle='#fbc64d';ctx.lineWidth=k;
      ctx.setLineDash([5*k,4*k]);ctx.beginPath();
      if(drag.snapX!==null){ctx.moveTo(drag.snapX*cn.width,0);ctx.lineTo(drag.snapX*cn.width,cn.height);}
      if(drag.snapY!==null){ctx.moveTo(0,drag.snapY*cn.height);ctx.lineTo(cn.width,drag.snapY*cn.height);}
      ctx.stroke();ctx.restore();
    }
    if(!geoms.length||busy())return;
    geoms.forEach(function(g){
      var pts=g.quad,l=g.layer;
      ctx.save();ctx.strokeStyle='rgba(0,0,0,.8)';ctx.lineWidth=3.5*k;
      ctx.beginPath();ctx.moveTo(pts[0].x,pts[0].y);for(var i=1;i<4;i++)ctx.lineTo(pts[i].x,pts[i].y);ctx.closePath();ctx.stroke();
      ctx.strokeStyle=l.locked?'#fbc64d':'#73a7ff';ctx.lineWidth=1.8*k;
      if(l.locked||ls.length>1)ctx.setLineDash([6*k,4*k]);ctx.stroke();
      if(!l.locked&&ls.length===1){
        ctx.fillStyle='#fff';ctx.strokeStyle='#3778df';ctx.lineWidth=1.5*k;
        pts.forEach(function(p){ctx.beginPath();ctx.rect(p.x-4.5*k,p.y-4.5*k,9*k,9*k);ctx.fill();ctx.stroke();});
      }
      ctx.restore();
    });
    if(geoms.length>1){
      var b=normalizedBounds(geoms,cn.width,cn.height);
      if(b){ctx.save();ctx.strokeStyle='#73a7ff';ctx.lineWidth=1.5*k;ctx.setLineDash([6*k,5*k]);ctx.beginPath();ctx.rect(b.left*cn.width,b.top*cn.height,(b.right-b.left)*cn.width,(b.bottom-b.top)*cn.height);ctx.stroke();ctx.restore();}
    }
  }
  function render(){
    var s=scene(),zoom=state().zoomMode,opts={maxDimension:drag?1000:zoom==='fit'?MAX_PREVIEW:4096,strict:false};
    var rendered=SP.Compose.render(s,opts),cn=$('compose-canvas');
    try{
      cn.width=rendered.width;cn.height=rendered.height;var ctx=cn.getContext('2d');
      if(!ctx)throw Error('Canvas unavailable.');
      ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.clearRect(0,0,cn.width,cn.height);ctx.drawImage(rendered,0,0);
      layout=SP.Compose.getLayout(s,opts);renderOpts=opts;error=null;sync();drawOverlay();
      var output=SP.Compose.getLayout(s);
      return {w:output.width,h:output.height,previewWidth:cn.width,previewHeight:cn.height,previewCapped:output.width!==s.width||output.height!==s.height};
    }finally{if(rendered&&rendered!==cn){rendered.width=0;rendered.height=0;}}
  }
  function markError(err){error=err||true;layout=null;var c=$('compose-overlay'),ctx=c.getContext('2d');if(ctx)ctx.clearRect(0,0,c.width,c.height);}
  function point(e){
    if(!layout)return null;
    var c=$('compose-overlay'),r=c.getBoundingClientRect();
    if(r.width<=0||r.height<=0)return null;
    return {x:(e.clientX-r.left)/r.width*layout.width,y:(e.clientY-r.top)/r.height*layout.height,k:layout.width/r.width};
  }
  function cornerAt(p){
    var ls=selectedLayers(),l=ls.length===1?ls[0]:null,g=l&&layout.layers.find(function(a){return a.id===l.id;});
    if(!g||!g.quad||l.locked||!l.visible||l.opacity<=0)return null;
    return g.quad.find(function(q){return Math.hypot(p.x-q.x,p.y-q.y)<=13*p.k;})||null;
  }
  function handleDown(e){
    if(busy()||state().mode!=='compose'||e.button!==0)return;
    var p=point(e);if(!p)return;
    finishText(false);finishSlider(false);
    var resize=cornerAt(p),l=resize?selected():SP.Compose.hitTest(p.x,p.y,scene(),renderOpts);
    var overlay=$('compose-overlay');
    e.preventDefault();overlay.focus({preventScroll:true});
    if(wantsToggle(e)&&l){selectFromInput(l.id,e);return;}
    if(!l){SP.Compose.select(null);return;}
    var already=selectedLayers().some(function(a){return a.id===l.id;}),individual=e.altKey||$('compose-individual-select').checked;
    if(!resize&&(!already||individual))SP.Compose.select(l.id,{individual:Boolean(individual)});
    var movable=editableSelection().filter(function(a){return a.visible;});
    if(l.locked||!movable.length)return;
    if(!SP.Compose.begin())return;
    if(overlay.setPointerCapture)overlay.setPointerCapture(e.pointerId);
    var w=layout.width,h=layout.height,ids=new Set(movable.map(function(a){return a.id;}));
    var base=movable.map(function(a){return{id:a.id,x:a.x,y:a.y,width:a.width};});
    var bounds=normalizedBounds(layout.layers.filter(function(g){return ids.has(g.id);}),w,h);
    var targetX=[0,.5,1],targetY=[0,.5,1];
    layout.layers.forEach(function(g){
      if(ids.has(g.id)||!g.layer.visible||g.layer.opacity<=0)return;
      var b=normalizedBounds([g],w,h);if(!b)return;
      targetX.push(b.left,(b.left+b.right)/2,b.right);
      targetY.push(b.top,(b.top+b.bottom)/2,b.bottom);
    });
    drag={pointer:e.pointerId,id:l.id,resize:Boolean(resize),startX:p.x/w,startY:p.y/h,x:l.x,y:l.y,width:l.width,
      sceneW:scene().width,sceneH:scene().height,snapX:null,snapY:null,base:base,bounds:bounds,targetsX:targetX,targetsY:targetY};
    drag.startDistance=Math.max(.00001,Math.hypot((drag.startX-drag.x)*drag.sceneW,(drag.startY-drag.y)*drag.sceneH));
    overlay.style.cursor=resize?'nwse-resize':'grabbing';
  }
  function snapDelta(delta,anchors,targets,tolerance,lo,hi){
    var nearest=null,dist=tolerance;
    targets.forEach(function(target){
      anchors.forEach(function(anchor){
        var d=target-anchor,err=Math.abs(d-delta);
        if(err<dist&&d>=lo-1e-6&&d<=hi+1e-6){nearest={delta:clamp(d,lo,hi),line:target};dist=err;}
      });
    });
    return nearest||{delta:delta,line:null};
  }
  function handleMove(e){
    if(state().mode!=='compose'||busy()||!layout)return;
    var p=point(e);if(!p)return;
    if(!drag){
      $('compose-overlay').style.cursor=cornerAt(p)?'nwse-resize':SP.Compose.hitTest(p.x,p.y,scene(),renderOpts)?'grab':'default';
      return;
    }
    if(e.pointerId!==drag.pointer)return;
    e.preventDefault();
    var x=p.x/layout.width,y=p.y/layout.height;
    if(drag.resize){
      var dist=Math.hypot((x-drag.x)*drag.sceneW,(y-drag.y)*drag.sceneH);
      SP.Compose.update(drag.id,{width:clamp(drag.width*dist/drag.startDistance,.05,2)},{history:false});
    }else{
      var base=drag.base,minX=-Math.min.apply(null,base.map(function(g){return g.x;})),maxX=1-Math.max.apply(null,base.map(function(g){return g.x;}));
      var minY=-Math.min.apply(null,base.map(function(g){return g.y;})),maxY=1-Math.max.apply(null,base.map(function(g){return g.y;}));
      var dx=clamp(x-drag.startX,minX,maxX),dy=clamp(y-drag.startY,minY,maxY);
      drag.snapX=drag.snapY=null;
      if($('compose-snap').checked&&!e.altKey&&drag.bounds){
        var b=drag.bounds;
        var sx=snapDelta(dx,[b.left,(b.left+b.right)/2,b.right],drag.targetsX,8*p.k/layout.width,minX,maxX);
        var sy=snapDelta(dy,[b.top,(b.top+b.bottom)/2,b.bottom],drag.targetsY,8*p.k/layout.height,minY,maxY);
        dx=sx.delta;dy=sy.delta;drag.snapX=sx.line;drag.snapY=sy.line;
      }
      var patches=Object.create(null);
      base.forEach(function(a){patches[a.id]={x:a.x+dx,y:a.y+dy};});
      SP.Compose.updateMany(patches,{history:false});
      // Guide updates remain visible even when the layer position is unchanged.
      drawOverlay();
    }
  }
  function finishDrag(e,cancel){
    if(!drag||e&&e.pointerId!==drag.pointer)return;
    var pointer=drag.pointer;drag=null;
    var c=$('compose-overlay');if(c.hasPointerCapture&&c.hasPointerCapture(pointer))c.releasePointerCapture(pointer);
    c.style.cursor='grab';
    if(cancel)SP.Compose.cancel();else SP.Compose.commit();
    if(SP.UI)SP.UI.renderPreview();
  }
  function keydown(e){
    if(state().mode!=='compose'||busy())return;
    var key=e.key.toLowerCase(),mod=e.metaKey||e.ctrlKey;
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(drag)finishDrag(null,true);else SP.Compose.select(null);return;}
    if(mod&&['a','g','d'].includes(key)){
      e.preventDefault();e.stopPropagation();
      if(key==='a')SP.Compose.selectAll();
      else if(key==='g'){if(e.shiftKey)SP.Compose.ungroup();else SP.Compose.group();}
      else duplicateSelection();
      return;
    }
    var ls=selectedLayers(),editable=editableSelection().filter(function(a){return a.visible;});if(!ls.length)return;
    if(e.key==='Delete'||e.key==='Backspace'){
      e.preventDefault();e.stopPropagation();deleteSelection();return;
    }
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)||!editable.length)return;
    e.preventDefault();e.stopPropagation();
    var s=scene(),amount=e.shiftKey?10:1,dx=e.key==='ArrowLeft'?-amount:e.key==='ArrowRight'?amount:0,dy=e.key==='ArrowUp'?-amount:e.key==='ArrowDown'?amount:0;
    if(e.altKey&&ls.length===1){var l=editable[0];SP.Compose.update(l.id,{rotation:clamp(l.rotation+(dx||dy),-180,180)});}
    else if(mod&&ls.length===1){var l=editable[0];SP.Compose.update(l.id,{width:clamp(l.width+(dx||dy)/s.width,.05,2)});}
    else SP.Compose.moveSelection(dx/s.width,dy/s.height);
  }
  function init(){
    var root=$('inspector-compose');
    var layers=el('div',{id:'compose-panel-layers',role:'tabpanel','aria-labelledby':'compose-tab-layers'});
    var canvas=el('div',{id:'compose-panel-canvas',role:'tabpanel','aria-labelledby':'compose-tab-canvas',hidden:true});
    var designs=el('div',{id:'compose-panel-designs',role:'tabpanel','aria-labelledby':'compose-tab-designs',hidden:true});
    var output=el('div',{id:'compose-panel-export',role:'tabpanel','aria-labelledby':'compose-tab-export',hidden:true});
    root.append(layers,canvas,designs,output);buildLayers(layers);buildCanvas(canvas);buildExport(output);
    if(SP.CreativeTemplates&&SP.CreativeTemplates.mount)SP.CreativeTemplates.mount(designs);
    $('compose-tabs').addEventListener('click',function(e){var b=e.target.closest('[data-compose-tab]');if(b)showTab(b.dataset.composeTab);});
    $('compose-tabs').addEventListener('keydown',function(e){
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
      var names=tabs,i=names.indexOf(currentTab),next=e.key==='Home'?0:e.key==='End'?names.length-1:(i+(e.key==='ArrowRight'?1:-1)+names.length)%names.length;
      e.preventDefault();showTab(names[next]);$('compose-tab-'+names[next]).focus();
    });
    $('compose-add-active').addEventListener('click',function(){addSource(state().activeId);});
    $('compose-add-all').addEventListener('click',addAll);
    $('compose-add-text').addEventListener('click',function(){insert('text',{},true);});
    $('compose-empty-text').addEventListener('click',function(){insert('text',{},true);});
    $('compose-add-shape').addEventListener('change',function(){var val=this.value;this.value='';if(val)insert('shape',{shape:val});});
    $('compose-add-graphic').addEventListener('change',function(){var val=this.value;this.value='';if(val)insert('graphic',{graphic:val});});
    $('compose-import-source').addEventListener('click',function(){if(state().queue.length)addSource(state().activeId);else $('file-input').click();});
    var c=$('compose-overlay');c.addEventListener('pointerdown',handleDown);c.addEventListener('pointermove',handleMove);
    c.addEventListener('pointerup',function(e){finishDrag(e,false);});c.addEventListener('pointercancel',function(e){finishDrag(e,true);});
    c.addEventListener('lostpointercapture',function(e){if(drag)finishDrag(e,true);});c.addEventListener('keydown',keydown);
    sync();
  }
  SP.ComposeUI={init:init,sync:sync,render:render,markError:markError,canExport:canExport,addSource:addSource,modeEntered:modeEntered,
    resetTransform:resetTransform,deleteSelection:deleteSelection,duplicateSelection:duplicateSelection,showTab:showTab,drawOverlay:drawOverlay,getLayout:function(){return layout;},getSelected:function(){return selected();},finishInteraction:function(){if(drag)finishDrag(null,true);finishText(false);finishSlider(false);}};
})(window);
