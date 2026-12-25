/* SnapPress Studio 2.2 — local design templates and brand kits.
 * Template records contain no original files, source ids, thumbnails, URLs or
 * generated screenshots. All inserts use the editable Compose layer engine.
 */
(function (global) {
  'use strict';
  var SP=global.SP=global.SP||{}, MAX_TEMPLATES=30, MAX_KITS=20, MAX_LAYERS=60;
  var TEMPLATE_KEY='snappress.creative.templates.v1', KIT_KEY='snappress.creative.brands.v1';
  var TYPES=['image','text','shape','graphic'];
  var SHAPES=['rectangle','ellipse','triangle','diamond','line','arrow'];
  var GRAPHICS=['star','check','sparkles','heart','bolt','grid','arrow-up-right'];
  var FONTS=['system','serif','mono'];
  var FRAMES=['none','border','macos-dark','macos-light','browser','windows','phone-dark','phone-light','tablet-dark','tablet-light','laptop-dark','laptop-light'];
  var DEFAULT_PALETTE=['#141C2F','#625BF6','#F3F6FF','#50D9AC','#ECA0F0'];
  var BACKDROP='Canvas backdrop', SLOT='Screenshot slot';
  var templates=[],kits=[],panel=null,refs={},selectedKit='',selectedSwatch=0,editingTemplate=null,seq=0;
  function clone(v){return JSON.parse(JSON.stringify(v));}
  function bounded(v,min,max,d){var n=typeof v==='number'?v:typeof v==='string'&&v.trim()?Number(v):NaN;return Number.isFinite(n)?Math.max(min,Math.min(max,n)):d;}
  function choice(v,items,d){return items.indexOf(v)>=0?v:d;}
  function string(v,n,d){return typeof v==='string'&&v.trim()?v.trim().slice(0,n):d;}
  function color(v,d,transparent){
    if(transparent&&v==='transparent')return v;
    if(typeof v==='string'&&/^#[a-f0-9]{3}$/i.test(v))return ('#'+v.slice(1).split('').map(function(c){return c+c;}).join('')).toUpperCase();
    return typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v)?v.toUpperCase():d;
  }
  function id(kind){return kind+'-'+Date.now().toString(36)+'-'+(++seq).toString(36)+'-'+Math.random().toString(36).slice(2,8);}
  function storedId(v,prefix){return typeof v==='string'&&new RegExp('^'+prefix+'-[a-z0-9-]{1,90}$').test(v)?v:null;}
  function state(){return SP.State&&SP.State.get?SP.State.get():{queue:[],busy:false};}
  function compose(){return SP.Compose;}
  function scene(){return compose()&&compose().get?compose().get():{layers:[],width:1600,height:900};}
  function toast(message,type){if(SP.UI&&SP.UI.toast)SP.UI.toast(message,type||'info');}
  function read(key){
    try{var raw=global.localStorage&&global.localStorage.getItem(key);return typeof raw==='string'&&raw.length<=2000000?JSON.parse(raw):[];}
    catch(_){return [];}
  }
  function write(key,records){
    try{if(!global.localStorage)return false;var encoded=JSON.stringify(records);if(encoded.length>2000000)return false;global.localStorage.setItem(key,encoded);return true;}
    catch(_){return false;}
  }
  function sanitizeLayer(raw,groups){
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
    var slotFrame=slotInfo(raw),type=slotFrame?'image':raw.type==null?'image':choice(raw.type,TYPES,null);if(!type)return null;
    var layer={type:type,name:type==='image'?'Screenshot':string(raw.name,100,type[0].toUpperCase()+type.slice(1)),
      x:bounded(raw.x,0,1,.5),y:bounded(raw.y,0,1,.5),width:bounded(raw.width,.05,2,.4),
      sourceAspect:bounded(raw.sourceAspect,type==='image'?.001:.2,type==='image'?1000:8,bounded(raw.ratio,type==='image'?.001:.2,type==='image'?1000:8,1)),
      rotation:bounded(raw.rotation,-180,180,0),tiltX:bounded(raw.tiltX,-60,60,0),tiltY:bounded(raw.tiltY,-60,60,0),
      opacity:bounded(raw.opacity,0,100,100),visible:raw.visible!==false,locked:raw.locked===true,
      shadow:bounded(raw.shadow,0,100,type==='image'?30:0),radius:bounded(raw.radius,0,160,type==='image'?16:0)};
    if(typeof raw.groupId==='string'&&raw.groupId.trim()&&raw.groupId.length<=160){
      if(!groups.has(raw.groupId))groups.set(raw.groupId,'group-'+(groups.size+1));layer.groupId=groups.get(raw.groupId);
    }
    if(type==='image'){layer.frame=slotFrame||choice(raw.frame,FRAMES,'macos-dark');}
    if(type==='text'){
      // User-authored editable words are intentionally retained. Image titles
      // and queue filenames are not, since they can reveal source identity.
      layer.text=typeof raw.text==='string'?raw.text.slice(0,4000):'Your text';
      layer.fontFamily=choice(raw.fontFamily,FONTS,'system');layer.fontWeight=choice(String(raw.fontWeight),['400','600','700'],'600');
      layer.fontSize=bounded(raw.fontSize,2,40,12);layer.align=choice(raw.align,['left','center','right'],'left');
      layer.color=color(raw.color,'#FFFFFF',false);
    }
    if(type==='shape'){
      layer.shape=choice(raw.shape,SHAPES,'rectangle');layer.fill=color(raw.fill,'#625BF6',true);
      layer.stroke=color(raw.stroke,'transparent',true);layer.strokeWidth=bounded(raw.strokeWidth,0,12,0);
    }
    if(type==='graphic'){layer.graphic=choice(raw.graphic,GRAPHICS,'sparkles');layer.color=color(raw.color,'#FFFFFF',false);}
    return layer;
  }
  function cleanLayers(raw){
    if(!Array.isArray(raw))return [];
    var groups=new Map();return raw.slice(0,MAX_LAYERS).map(function(l){return sanitizeLayer(l,groups);}).filter(Boolean);
  }
  function cleanTemplate(raw){
    if(!raw||typeof raw!=='object')return null;
    var ident=storedId(raw.id,'tpl'),name=string(raw.name,60,null),layers=cleanLayers(raw.layers);
    if(!ident||!name||!layers.length)return null;
    return {id:ident,name:name,width:Math.round(bounded(raw.width,1,4096,1600)),height:Math.round(bounded(raw.height,1,4096,900)),layers:layers};
  }
  function cleanKit(raw){
    if(!raw||typeof raw!=='object')return null;
    var ident=storedId(raw.id,'kit'),name=string(raw.name,60,null);
    if(!ident||!name)return null;
    var palette=DEFAULT_PALETTE.map(function(c,i){return color(Array.isArray(raw.palette)?raw.palette[i]:null,c,false);});
    return {id:ident,name:name,palette:palette,fontFamily:choice(raw.fontFamily,FONTS,'system')};
  }
  function cleanList(raw,cleaner,limit){
    var seen=new Set();if(!Array.isArray(raw))return [];
    return raw.slice(0,limit*3).map(cleaner).filter(function(v){if(!v||seen.has(v.id))return false;seen.add(v.id);return true;}).slice(0,limit);
  }
  templates=cleanList(read(TEMPLATE_KEY),cleanTemplate,MAX_TEMPLATES);
  kits=cleanList(read(KIT_KEY),cleanKit,MAX_KITS);

  // Curated, editable designs intentionally use a locked full-artboard native
  // shape rather than mutating the shared Beautify background/history.
  function rect(name,x,y,width,ratio,fill,extra){return Object.assign({type:'shape',name:name,x:x,y:y,width:width,sourceAspect:ratio,shape:'rectangle',fill:fill,stroke:'transparent',strokeWidth:0,radius:0},extra||{});}
  function backdrop(w,h,fill){return rect(BACKDROP,.5,.5,Math.max(1,.2/(w/h)),Math.max(.2,Math.min(8,w/h)),fill,{locked:true});}
  function text(name,x,y,width,ratio,words,c,size,weight,align,family){return {type:'text',name:name,x:x,y:y,width:width,sourceAspect:ratio,text:words,color:c,fontSize:size,fontWeight:weight||'600',align:align||'left',fontFamily:family||'system'};}
  function image(x,y,width,ratio,frame,extra){return Object.assign({type:'image',name:'Screenshot',x:x,y:y,width:width,sourceAspect:ratio,frame:frame||'macos-dark',radius:18,shadow:38},extra||{});}
  function symbol(name,x,y,width,graphic,c){return {type:'graphic',name:name,x:x,y:y,width:width,sourceAspect:1,graphic:graphic,color:c};}
  var BUILTINS=[
    {id:'design-product',name:'Product reveal',description:'Wide launch graphic',width:1600,height:900,layers:[
      backdrop(1600,900,'#111B31'),rect('Accent panel',.79,.5,.43,.76,'#273758',{radius:80}),
      rect('Accent line',.12,.24,.10,8,'#7B89FD',{shape:'line'}),text('Headline',.275,.38,.43,2.0,'Introducing your\nnext big thing.','#FFFFFF',11.3,'700'),
      text('Description',.265,.59,.40,4.4,'Beautifully simple. Built for the way you work.','#B8C7E8',5.2,'400'),
      rect('Callout background',.174,.76,.19,4.1,'#7B89FD',{radius:24}),text('Callout',.174,.76,.17,5.1,'Explore what’s new','#101A39',7.6,'700','center'),
      image(.735,.515,.46,1.5,'macos-dark')
    ]},
    {id:'design-app',name:'App showcase',description:'App feature overview',width:1600,height:1000,layers:[
      backdrop(1600,1000,'#E9ECE7'),rect('Image panel',.5,.59,.88,1.75,'#D4DFD3',{radius:50}),
      text('Title',.5,.13,.83,7.5,'A better way to get things done.','#122B24',5.7,'700','center'),
      text('Subtitle',.5,.225,.74,11,'Your app. Your workflow. One beautifully simple experience.','#3D5C53',2.8,'400','center'),
      image(.50,.61,.71,1.7,'laptop-light'),symbol('Detail graphic',.84,.865,.05,'sparkles','#2F7055')
    ]},
    {id:'design-comparison',name:'Before / after',description:'Side-by-side results',width:1600,height:900,layers:[
      backdrop(1600,900,'#F1F3F8'),text('Headline',.5,.13,.9,8.5,'Small changes. Big difference.','#202C42',5.9,'700','center'),
      rect('Before card',.253,.59,.45,1.25,'#E0E4EC',{radius:35}),rect('After card',.747,.59,.45,1.25,'#CCF1E6',{radius:35}),
      text('Before label',.253,.275,.38,10,'BEFORE','#59677F',4.4,'700','center'),text('After label',.747,.275,.38,10,'AFTER','#126B55',4.4,'700','center'),
      image(.253,.605,.41,1.4,'macos-light',{shadow:15}),image(.747,.605,.41,1.4,'macos-light',{shadow:15})
    ]},
    {id:'design-social',name:'Social announcement',description:'Square post',width:1080,height:1080,layers:[
      backdrop(1080,1080,'#27224A'),rect('Accent circle',.78,.22,.48,1,'#48447E',{shape:'ellipse'}),rect('Accent rule',.245,.16,.35,8,'#A5F3E0',{shape:'line'}),
      text('Headline',.49,.29,.84,2.6,'Something exciting\nis here.','#FFFFFF',9.4,'700'),
      text('Description',.49,.48,.84,8.5,'A new chapter starts today. Make it yours.','#C4C2E5',3.6,'400'),
      image(.55,.735,.79,1.8,'macos-dark',{shadow:40,rotation:-3}),symbol('Sparkle',.90,.10,.075,'sparkles','#A5F3E0')
    ]},
    {id:'design-portfolio',name:'Portfolio feature',description:'Editorial project cover',width:1600,height:1000,layers:[
      backdrop(1600,1000,'#EFE8DC'),rect('Dark image field',.69,.50,.57,1.0,'#24292B',{radius:12}),
      text('Project title',.225,.35,.34,1.7,'Selected\nwork.','#262C2D',17,'700','left','serif'),
      text('Project description',.225,.57,.34,3.2,'A closer look at the details behind your latest project.','#535956',6.5,'400'),
      rect('Divider',.225,.71,.34,8,'#8B8F84',{shape:'line'}),text('Project info',.225,.78,.34,10,'PROJECT  /  YOUR NAME','#535956',4.8,'600'),
      image(.69,.50,.52,1.45,'macos-dark',{shadow:34})
    ]},
    {id:'design-mobile',name:'Mobile spotlight',description:'Portrait story',width:1080,height:1920,layers:[
      backdrop(1080,1920,'#C8DDFC'),rect('Accent halo',.50,.56,.92,.92,'#A8C7FA',{shape:'ellipse'}),
      text('Headline',.50,.14,.86,3.0,'Good things\nin your pocket.','#122F62',9.8,'700','center'),
      text('Subtitle',.50,.235,.80,7.1,'Designed to fit the way you live.','#3B5F94',4.4,'400','center'),
      image(.50,.59,.61,.53,'phone-dark',{radius:30}),text('Footer',.50,.91,.81,10,'AVAILABLE TO EXPLORE','#254B87',4.4,'700','center'),
      symbol('Sparkle',.85,.30,.10,'sparkles','#FFFFFF')
    ]}
  ].map(function(t){return Object.assign({},t,{layers:cleanLayers(t.layers)});});
  function lookupTemplate(ident){return BUILTINS.concat(templates).find(function(t){return t.id===ident;})||null;}
  function usableSource(q){return !!(q&&q.id&&q.bitmap&&!q._disposed);}
  function sources(){
    var s=state(),items=(s.queue||[]).filter(usableSource),active=items.find(function(q){return q.id===s.activeId;});
    return active?[active].concat(items.filter(function(q){return q!==active;})):items;
  }
  function actualRatio(item,frame){
    var image=item.bitmap||{},w=Number(item.width)||Number(image.naturalWidth||image.width)||1600,h=Number(item.height)||Number(image.naturalHeight||image.height)||900;
    if(item.crop){w*=bounded(item.crop.w,.000001,1,1);h*=bounded(item.crop.h,.000001,1,1);}
    // Fit using the same frame/crop layout engine where available.
    try{if(SP.Renderer&&SP.Renderer.getLayout){var l=SP.Renderer.getLayout(image,Object.assign({},state().beautify,{frame:frame,padding:0,aspectRatio:'auto',contentScale:100}),{crop:item.crop||null});var rw=l.logicalWidth||l.width,rh=l.logicalHeight||l.height;if(rw>0&&rh>0)return rw/rh;}}catch(_){}
    return w/h;
  }
  function fittedWidth(layer,item){return bounded(Math.min(layer.width,layer.width*actualRatio(item,layer.frame)/Math.max(.001,layer.sourceAspect)),.05,2,.3);}
  function placeholder(layer){
    return Object.assign({},layer,{type:'shape',name:SLOT+' ('+layer.frame+')',shape:'rectangle',fill:'#75829A',stroke:'#C1CAEB',strokeWidth:.5,radius:layer.radius,opacity:layer.opacity});
  }
  function slotInfo(layer){var match=layer&&layer.type==='shape'&&typeof layer.name==='string'&&layer.name.match(/^Screenshot slot \(([a-z-]+)\)$/);return match&&FRAMES.indexOf(match[1])>=0?match[1]:null;}
  function freshLayers(layers){
    var groupMap=new Map();return layers.map(function(l){var next=Object.assign({},l);if(l.groupId){if(!groupMap.has(l.groupId))groupMap.set(l.groupId,id('grp'));next.groupId=groupMap.get(l.groupId);}return next;});
  }
  function applyTemplate(ident,options){
    var t=lookupTemplate(ident),C=compose(),s=scene();
    if(!t||!C||state().busy)return {ok:false,reason:'Unavailable'};
    if(s.layers.length&&(!options||options.replace!==true))return {ok:false,reason:'confirmation-required'};
    if(!C.begin())return {ok:false,reason:'Finish the current edit first'};
    var items=sources(),index=0,placeholders=0;
    try{
      C.clear();C.setSize(t.width,t.height);
      freshLayers(t.layers).forEach(function(layer){
        var result;
        if(layer.type==='image'){
          var item=items[index++];
          if(item){var cfg=Object.assign({},layer,{name:item.name||'Screenshot',width:fittedWidth(layer,item)});result=C.add(item.id,cfg);}
          else{placeholders++;result=C.addLayer('shape',placeholder(layer));}
        }else result=C.addLayer(layer.type,layer);
        if(!result)throw Error('An editable layer could not be inserted.');
      });
      C.commit();return {ok:true,placeholders:placeholders};
    }catch(e){C.cancel();return {ok:false,reason:String(e&&e.message||'Could not apply design')};}
  }
  function selectedLayers(){var C=compose();return !C?[]:C.selectedLayers?C.selectedLayers():C.selected&&C.selected()?[C.selected()]:[];}
  function fillSlot(){
    var C=compose(),targets=selectedLayers(),target=targets.length===1?targets[0]:null,frame=slotInfo(target),s=state(),item=(s.queue||[]).find(function(q){return q.id===s.activeId&&usableSource(q);});
    if(!C||s.busy||!frame||!item||target.locked)return {ok:false,reason:'Select an unlocked screenshot slot and a source image'};
    var oldIndex=scene().layers.findIndex(function(l){return l.id===target.id;}),groupPeers=target.groupId?scene().layers.filter(function(l){return l.id!==target.id&&l.groupId===target.groupId;}):[];if(oldIndex<0||!C.begin())return {ok:false,reason:'Finish the current edit first'};
    try{
      var cfg=Object.assign({},target,{type:'image',name:item.name||'Screenshot',frame:frame});
      cfg.width=fittedWidth(cfg,item);delete cfg.id;delete cfg.sourceId;delete cfg.fill;delete cfg.stroke;delete cfg.shape;
      var atLimit=scene().layers.length>=MAX_LAYERS;
      if(atLimit&&!C.remove(target.id))throw Error('Could not replace slot');
      var created=C.add(item.id,cfg);if(!created)throw Error('Could not add selected source');
      if(!atLimit&&!C.remove(target.id))throw Error('Could not replace slot');
      // Removing a two-member group's old slot first at the layer limit
      // dissolves its singleton. Restore the grouping without moving peers.
      if(atLimit&&groupPeers.length===1){
        var peer=groupPeers[0],wasLocked=peer.locked;if(wasLocked)C.update(peer.id,{locked:false});
        C.select(peer.id,{individual:true});C.select(created.id,{add:true,individual:true});
        if(!C.group())throw Error('Could not restore slot group');if(wasLocked)C.update(peer.id,{locked:true});
      }
      C.move(created.id,oldIndex);C.select(created.id,{individual:true});C.commit();return {ok:true};
    }catch(e){C.cancel();return {ok:false,reason:String(e&&e.message||'Could not fill slot')};}
  }
  function saveCurrentTemplate(name,existingId){
    var s=scene(),existing=existingId&&templates.find(function(t){return t.id===existingId;});
    if(state().busy||!s.layers.length||(!existing&&templates.length>=MAX_TEMPLATES))return null;
    var record=cleanTemplate({id:existing?existing.id:id('tpl'),name:name,width:s.width,height:s.height,layers:s.layers});if(!record)return null;
    if(existing)templates=templates.map(function(t){return t.id===existing.id?record:t;});else templates.push(record);
    var persisted=write(TEMPLATE_KEY,templates);renderTemplateList();return {template:clone(record),persisted:persisted};
  }
  function renameTemplate(ident,name){
    name=string(name,60,null);var existing=templates.find(function(t){return t.id===ident;});if(!existing||!name)return false;
    existing.name=name;var persisted=write(TEMPLATE_KEY,templates);renderTemplateList();return {persisted:persisted};
  }
  function deleteTemplate(ident){var before=templates.length;templates=templates.filter(function(t){return t.id!==ident;});if(before===templates.length)return false;var persisted=write(TEMPLATE_KEY,templates);renderTemplateList();return {persisted:persisted};}
  function saveKit(raw){
    var existing=raw&&kits.find(function(k){return k.id===raw.id;}),record=cleanKit(Object.assign({},raw,{id:existing?existing.id:id('kit')}));
    if(!record||(!existing&&kits.length>=MAX_KITS))return null;
    if(existing)kits=kits.map(function(k){return k.id===existing.id?record:k;});else kits.push(record);
    var persisted=write(KIT_KEY,kits);renderKitList();return {kit:clone(record),persisted:persisted};
  }
  function deleteKit(ident){var before=kits.length;kits=kits.filter(function(k){return k.id!==ident;});if(before===kits.length)return false;var persisted=write(KIT_KEY,kits);renderKitList();return {persisted:persisted};}
  function applySelection(value,kind){
    var C=compose(),eligible=selectedLayers().filter(function(l){return !l.locked&&(kind==='font'?l.type==='text':['text','graphic','shape'].indexOf(l.type)>=0);});
    if(!C||state().busy||!eligible.length)return false;
    if(kind==='font'&&FONTS.indexOf(value)<0)return false;
    if(kind==='color'&&!color(value,null,false))return false;
    if(!C.begin())return false;
    try{eligible.forEach(function(l){var patch=kind==='font'?{fontFamily:value}:l.type==='shape'?((l.shape==='line'||l.fill==='transparent')&&l.stroke!=='transparent'?{stroke:color(value)}:{fill:color(value)}):{color:color(value)};C.update(l.id,patch);});C.commit();return true;}
    catch(_){C.cancel();return false;}
  }
  function applyBackground(value){
    var C=compose(),c=color(value,null,false),s=scene(),prior=selectedLayers().map(function(l){return l.id;});
    if(!C||!c||state().busy||s.width/s.height<.1||!C.begin())return false;
    try{
      var existing=s.layers[0];
      if(existing&&existing.type==='shape'&&existing.name===BACKDROP){
        if(existing.locked)C.update(existing.id,{locked:false});
        C.update(existing.id,{fill:c,x:.5,y:.5,width:Math.max(1,.2/(s.width/s.height)),sourceAspect:Math.max(.2,Math.min(8,s.width/s.height)),rotation:0,tiltX:0,tiltY:0,visible:true,opacity:100,shape:'rectangle',stroke:'transparent',strokeWidth:0,radius:0});
        C.update(existing.id,{locked:true});
      }else{
        var result=C.addLayer('shape',backdrop(s.width,s.height,c));if(!result)throw Error('Layer limit');C.move(result.id,0);
        if(prior.length){C.select(prior[0],{individual:true});prior.slice(1).forEach(function(ident){C.select(ident,{add:true,individual:true});});}
        else C.select(null);
      }
      C.commit();return true;
    }catch(_){C.cancel();return false;}
  }

  // Native, focus-preserving DOM: only rebuild template/kit lists on CRUD,
  // never on each canvas slider update. All displayed text is textContent.
  function el(tag,attrs,children){
    var n=global.document.createElement(tag);Object.keys(attrs||{}).forEach(function(k){var v=attrs[k];if(v==null||v===false)return;if(k==='className')n.className=v;else if(k==='text')n.textContent=v;else if(k==='style')Object.assign(n.style,v);else if(k.indexOf('on')===0&&typeof v==='function')n.addEventListener(k.slice(2).toLowerCase(),v);else n.setAttribute(k,v===true?'':String(v));});
    (Array.isArray(children)?children:[children]).forEach(function(c){if(c==null||c===false)return;n.appendChild(typeof c==='string'?global.document.createTextNode(c):c);});return n;
  }
  function btn(text,fn,extra){return el('button',Object.assign({type:'button',className:'btn btn-sm',text:text,onClick:fn},extra||{}));}
  function section(title,children){return el('section',{className:'panel-section'},[el('h3',{className:'section-title',text:title})].concat(children));}
  function note(text){return el('p',{className:'helper-note',text:text});}
  function field(label,input){return el('label',{className:'control-group'},[el('span',{className:'control-label',text:label}),input]);}
  function notifyPersist(result,message){if(result)toast(result.persisted?message:message+' for this session; device storage is unavailable.',result.persisted?'success':'warning');}
  function confirmAction(message){return typeof global.confirm==='function'&&global.confirm(message);}
  function launchDesign(t){
    if(state().busy)return;var replace=scene().layers.length>0;
    if(replace&&!confirmAction('Replace all current composition layers and artboard dimensions with “'+t.name+'”? Source images stay in the queue. You can undo this.'))return;
    var result=applyTemplate(t.id,{replace:replace});
    if(result.ok)toast('Applied '+t.name+(result.placeholders?' · '+result.placeholders+' screenshot slot'+(result.placeholders===1?'':'s')+' ready to fill':''),'success');else toast(result.reason,'warning');sync();
  }
  function thumbnail(t,user){
    var ar=t.width/t.height,thumb=el('div',{className:'creative-thumbnail','aria-hidden':'true',style:{aspectRatio:String(ar),maxWidth:Math.max(5,Math.min(500,ar*(user?54:95)))+'px'}});
    t.layers.filter(function(l){return l.visible!==false&&l.opacity>0;}).forEach(function(l){
      var style={left:l.x*100+'%',top:l.y*100+'%',width:l.width*100+'%',height:(l.width*ar/l.sourceAspect*100)+'%',transform:'translate(-50%, -50%) rotate('+l.rotation+'deg)',opacity:String(l.opacity/100)};
      var kind=l.type,children=[];
      if(kind==='image'){style.background='#43516B';style.border='1px solid #A6B3CE';style.borderRadius='5px';children=[el('i',{className:'creative-thumb-windowbar'}),el('i',{className:'creative-thumb-windowbody'})];}
      else if(kind==='shape'){style.background=l.fill;style.borderRadius=l.shape==='ellipse'?'50%':Math.min(9,l.radius/7)+'px';if(l.stroke!=='transparent'&&l.strokeWidth>0)style.border='1px solid '+l.stroke;if(l.shape==='triangle')style.clipPath='polygon(50% 0,100% 100%,0 100%)';if(l.shape==='diamond')style.clipPath='polygon(50% 0,100% 50%,50% 100%,0 50%)';}
      else if(kind==='text'){style.color=l.color;style.fontWeight=l.fontWeight;style.textAlign=l.align;style.justifyContent=l.align==='left'?'flex-start':l.align==='right'?'flex-end':'center';style.fontSize=Math.max(4,Math.min(13,l.fontSize*l.width*.95))+'px';style.fontFamily=l.fontFamily==='serif'?'Georgia, serif':l.fontFamily==='mono'?'monospace':'system-ui';children=[String(l.text||'').replace(/\n/g,' ')];}
      else if(kind==='graphic'){style.color=l.color;children=[{star:'✦',check:'✓',sparkles:'✦',heart:'♥',bolt:'ϟ',grid:'▦','arrow-up-right':'↗'}[l.graphic]||'✦'];}
      thumb.appendChild(el('span',{className:'creative-thumb-layer creative-thumb-'+kind,style:style},children));
    });return el('div',{className:'creative-thumb-shell','aria-hidden':'true'},thumb);
  }
  function card(t,user){
    var action=btn('',function(){launchDesign(t);},{className:'creative-design-btn','aria-label':'Apply '+t.name});
    action.append(thumbnail(t,user),el('span',{className:'creative-design-name',text:t.name}),el('small',{text:user?t.width+' × '+t.height:t.description}));
    var wrapper=el('article',{className:'creative-design-card'},[action]);
    if(user)wrapper.appendChild(el('div',{className:'creative-design-actions'},[
      btn('Rename',function(){editingTemplate=t.id;refs.templateName.value=t.name;refs.saveTemplate.textContent='Save name';refs.cancelRename.hidden=false;refs.templateName.focus();},{'aria-label':'Rename '+t.name}),
      btn('Update',function(){if(!scene().layers.length)return toast('Add layers before updating a template','warning');if(!confirmAction('Replace the saved design “'+t.name+'” with this canvas?'))return;var result=saveCurrentTemplate(t.name,t.id);if(result)notifyPersist(result,'Template updated');else toast('Could not update template','warning');sync();},{'aria-label':'Update '+t.name+' from current composition'}),
      btn('Delete',function(){if(confirmAction('Delete saved design “'+t.name+'”?')){if(editingTemplate===t.id)cancelRename();notifyPersist(deleteTemplate(t.id),'Template deleted');sync();}},{'aria-label':'Delete '+t.name})
    ]));
    return wrapper;
  }
  function renderTemplateList(){
    if(!refs.savedTemplates)return;
    refs.savedTemplates.replaceChildren();if(!templates.length)refs.savedTemplates.appendChild(note('No saved designs yet.'));
    templates.forEach(function(t){refs.savedTemplates.appendChild(card(t,true));});
  }
  function cancelRename(){editingTemplate=null;refs.templateName.value='';refs.saveTemplate.textContent='Save current design';refs.cancelRename.hidden=true;}
  function renderKitList(){
    if(!refs.kitSelect)return;refs.kitSelect.replaceChildren(el('option',{value:'',text:'New brand kit'}));
    kits.forEach(function(k){refs.kitSelect.appendChild(el('option',{value:k.id,text:k.name}));});
    if(!kits.some(function(k){return k.id===selectedKit;}))selectedKit='';refs.kitSelect.value=selectedKit;
  }
  function readKitForm(){return {id:selectedKit,name:refs.kitName.value,palette:refs.swatches.map(function(input){return input.value;}),fontFamily:refs.font.value};}
  function loadKitForm(ident){
    selectedKit=ident;var found=kits.find(function(k){return k.id===ident;}),c=found||{name:'',palette:DEFAULT_PALETTE,fontFamily:'system'};
    refs.kitName.value=c.name;refs.font.value=c.fontFamily;c.palette.forEach(function(v,i){refs.swatches[i].value=v;});refs.kitSelect.value=found?found.id:'';selectedSwatch=0;updateSwatches();sync();
  }
  function updateSwatches(){if(!refs.paletteButtons)return;refs.paletteButtons.forEach(function(b,i){var c=color(refs.swatches[i].value,DEFAULT_PALETTE[i]);b.style.background=c;b.setAttribute('title','Select '+c);b.setAttribute('aria-label','Use color '+c);b.setAttribute('aria-pressed',String(i===selectedSwatch));});refs.selectedColor.textContent=color(refs.swatches[selectedSwatch].value,DEFAULT_PALETTE[selectedSwatch]);}
  function mount(target){
    if(!target||target===panel)return;panel=target;refs={};
    var grid=el('div',{className:'creative-design-grid'},BUILTINS.map(function(t){return card(t,false);}));
    refs.fillSlot=btn('Fill selected screenshot slot',function(){var result=fillSlot();toast(result.ok?'Screenshot slot filled':result.reason,result.ok?'success':'warning');sync();},{id:'creative-fill-slot',className:'btn btn-sm btn-primary'});
    panel.appendChild(section('Ready-to-use designs',[note('Choose an editable design. Your queue stays untouched; vacant image slots can be filled with the selected source.'),grid,refs.fillSlot]));
    refs.savedTemplates=el('div',{className:'creative-saved-designs'});refs.templateName=el('input',{type:'text',id:'creative-template-name',maxlength:60,className:'text-input',placeholder:'Design name','aria-label':'Saved design name'});
    refs.saveTemplate=btn('Save current design',function(){
      var name=string(refs.templateName.value,60,null);if(!name)return toast('Enter a design name','warning');
      if(editingTemplate){var result=renameTemplate(editingTemplate,name);if(result)notifyPersist(result,'Template renamed');else toast('Could not rename template','warning');cancelRename();}
      else{var saved=saveCurrentTemplate(name);if(saved){notifyPersist(saved,'Design saved');refs.templateName.value='';}else toast('Add layers first or remove a saved design; maximum '+MAX_TEMPLATES,'warning');}sync();
    },{id:'creative-save-template',className:'btn btn-sm btn-primary'});
    refs.cancelRename=btn('Cancel rename',function(){cancelRename();sync();},{hidden:true});
    panel.appendChild(section('My designs',[note('Designs are stored on this device. Editable text, shapes, geometry, layer colors and artboard size are retained. Shared Beautify backdrop settings and original images, filenames or frame titles are omitted; use a backdrop layer to preserve a solid canvas color.'),refs.savedTemplates,field('Design name',refs.templateName),refs.saveTemplate,refs.cancelRename]));
    refs.kitSelect=el('select',{id:'creative-kit-select',className:'select-input','aria-label':'Saved brand kit',onChange:function(){loadKitForm(refs.kitSelect.value);}});
    refs.kitName=el('input',{id:'creative-kit-name',type:'text',maxlength:60,placeholder:'e.g. Studio palette',className:'text-input','aria-label':'Brand kit name'});
    refs.swatches=DEFAULT_PALETTE.map(function(c,i){return el('input',{type:'color',value:c,'aria-label':'Brand color '+(i+1),onInput:updateSwatches});});
    var colors=el('div',{className:'creative-color-editors'},refs.swatches.map(function(s,i){return el('label',{title:'Edit color '+(i+1)},[s,el('span',{text:String(i+1)})]);}));
    refs.font=el('select',{className:'select-input','aria-label':'Brand font'},[['system','System sans'],['serif','Classic serif'],['mono','Monospace']].map(function(pair){return el('option',{value:pair[0],text:pair[1]});}));
    refs.saveKit=btn('Save kit',function(){var r=saveKit(readKitForm());if(r){selectedKit=r.kit.id;renderKitList();loadKitForm(selectedKit);notifyPersist(r,'Brand kit saved');}else toast('Enter a kit name or remove a saved kit; maximum '+MAX_KITS,'warning');sync();},{id:'creative-save-kit',className:'btn btn-sm btn-primary'});
    refs.deleteKit=btn('Delete kit',function(){var found=kits.find(function(k){return k.id===selectedKit;});if(found&&confirmAction('Delete brand kit “'+found.name+'”?')){notifyPersist(deleteKit(found.id),'Brand kit deleted');loadKitForm('');}sync();},{id:'creative-delete-kit'});
    refs.paletteButtons=DEFAULT_PALETTE.map(function(_,i){return btn('',function(){selectedSwatch=i;updateSwatches();},{className:'creative-pal-swatch'});});
    refs.selectedColor=el('span',{className:'creative-color-value'});
    refs.applyColor=btn('Color selected layers',function(){toast(applySelection(refs.swatches[selectedSwatch].value,'color')?'Color applied':'Select editable text, shape or graphic layers','info');sync();},{id:'creative-color-selection'});
    refs.applyFont=btn('Font selected text',function(){toast(applySelection(refs.font.value,'font')?'Font applied':'Select an editable text layer','info');sync();},{id:'creative-font-selection'});
    refs.applyBackground=btn('Set canvas backdrop',function(){toast(applyBackground(refs.swatches[selectedSwatch].value)?'Backdrop color applied':'Could not add backdrop; check artboard proportions or layer limit','info');sync();},{id:'creative-color-backdrop'});
    refs.applyHint=note('Select a color, then apply it to your selection or backdrop.');
    panel.appendChild(section('Brand kits',[note('Keep brand palettes and fonts locally. Apply them only when you choose.'),field('Saved kit',refs.kitSelect),field('Kit name',refs.kitName),el('div',{className:'control-group'},[el('span',{className:'control-label',text:'Edit five colors'}),colors]),field('Font family',refs.font),el('div',{className:'panel-grid-2'},[refs.saveKit,refs.deleteKit]),el('div',{className:'creative-kit-apply'},[el('div',{className:'creative-color-select'},refs.paletteButtons),refs.selectedColor,refs.applyHint,refs.applyColor,refs.applyFont,refs.applyBackground])]));
    renderTemplateList();renderKitList();loadKitForm('');sync();
  }
  function sync(){
    if(!panel)return;var s=state(),layers=selectedLayers(),first=layers.length===1?layers[0]:null,editable=layers.filter(function(l){return !l.locked;});
    refs.fillSlot.disabled=!!s.busy||!slotInfo(first)||first.locked||!(s.queue||[]).some(function(q){return q.id===s.activeId&&usableSource(q);});
    refs.saveTemplate.disabled=!!s.busy||(!editingTemplate&&(!scene().layers.length||templates.length>=MAX_TEMPLATES));
    refs.deleteKit.disabled=!!s.busy||!selectedKit;refs.saveKit.disabled=!!s.busy||(!selectedKit&&kits.length>=MAX_KITS);
    refs.applyColor.disabled=!!s.busy||!editable.some(function(l){return ['shape','text','graphic'].indexOf(l.type)>=0;});refs.applyFont.disabled=!!s.busy||!editable.some(function(l){return l.type==='text';});
    refs.applyBackground.disabled=!!s.busy||scene().width/scene().height<.1||(scene().layers.length>=MAX_LAYERS&&!(scene().layers[0]&&scene().layers[0].name===BACKDROP));
    refs.applyHint.textContent=editable.length?'Changes apply only to '+editable.length+' unlocked selected layer'+(editable.length===1?'':'s')+'.':'Select layers to apply a color or font; the backdrop action works independently.';
  }
  SP.CreativeTemplates={mount:mount,sync:sync,getTemplates:function(){return clone(BUILTINS.concat(templates));},getUserTemplates:function(){return clone(templates);},getBrandKits:function(){return clone(kits);},applyTemplate:applyTemplate,fillSlot:fillSlot,saveCurrentTemplate:saveCurrentTemplate,renameTemplate:renameTemplate,deleteTemplate:deleteTemplate,saveKit:saveKit,deleteKit:deleteKit,applySelection:applySelection,applyBackground:applyBackground,isSlot:function(layer){return !!slotInfo(layer);}};
})(window);
