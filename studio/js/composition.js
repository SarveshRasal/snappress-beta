/**
 * SnapPress Studio — v2.2 universal non-destructive scene compositor.
 *
 * A scene owns an ordered array of image, text, shape and graphic layers (bottom to top).
 * Each layer stores center x/y as fractions of the scene dimensions, width
 * as a fraction of scene width, and X/Y tilt and Z rotation in degrees.
 * Geometry is shared by hit testing, preview and full-resolution raster export.
 */
(function (global) {
  'use strict';
  var SP = global.SP = global.SP || {};
  var MAX_LAYERS = 60, MAX_HISTORY = 60, MAX_SIDE = 4096, MAX_PIXELS = 16000000;
  var FRAME_NAMES = ['none','border','macos-dark','macos-light','browser','windows','phone-dark','phone-light','tablet-dark','tablet-light','laptop-dark','laptop-light'];
  var TYPES=['image','text','shape','graphic'];
  var SHAPES=['rectangle','ellipse','triangle','diamond','line','arrow'];
  var GRAPHICS=['star','check','sparkles','heart','bolt','grid','arrow-up-right'];
  var DEFAULT_SIZE = {width:1600,height:900};
  var scene = freshScene(), past = [], future = [], transaction = null, listeners = [];
  var idCounter = 0;
  var cachedRasters = new Map(), cachedPixels = 0, CACHE_PIXELS = 8000000, CACHE_ITEMS = 12;
  var cachedWarps = new Map(), warpedPixels = 0, WARP_PIXELS = 6000000, WARP_ITEMS = 8;
  var bitmapIds = new WeakMap(), bitmapIdCounter = 0;

  function freshScene() { return {width:DEFAULT_SIZE.width,height:DEFAULT_SIZE.height,layers:[],selectedId:null,selectedIds:[]}; }
  function copy(v) { return JSON.parse(JSON.stringify(v)); }
  function clamp(v,min,max,fallback) {
    if(v===null||v===''||typeof v==='boolean')return fallback;
    var n=Number(v);return Number.isFinite(n)?Math.max(min,Math.min(max,n)):fallback;
  }
  function dimension(v,fallback){return Math.round(clamp(v,1,MAX_SIDE,fallback));}
  function string(v,limit,fallback){return typeof v==='string'&&v.trim()?v.slice(0,limit):fallback;}
  function appState(){return SP.State&&typeof SP.State.get==='function'?SP.State.get():{};}
  function sourceQueue(opts){return opts&&Array.isArray(opts.queue)?opts.queue:appState().queue||[];}
  function currentBeauty(opts){return opts&&opts.beautify?opts.beautify:appState().beautify||{};}
  function resolveSource(id,opts){return sourceQueue(opts).find(function(item){return item&&item.id===id;})||null;}
  function usable(item){return !!(item&&item.bitmap&&!item._disposed);}
  function isDrawn(layer){return layer.visible!==false&&layer.opacity>0;}
  function typeOf(layer){return layer.type||'image';}
  function isImage(layer){return typeOf(layer)==='image';}
  function find(id){return scene.layers.find(function(l){return l.id===id;})||null;}
  function serialized(s){return JSON.stringify({width:s.width,height:s.height,layers:s.layers});}
  function same(a,b){return serialized(a)===serialized(b);}
  function isBusy(){return !!appState().busy;}
  function makeId(){
    var id;
    do { id='layer-'+Date.now().toString(36)+'-'+(++idCounter).toString(36); } while(find(id));
    return id;
  }
  function notify(reason){
    var info={scope:'composition',reason:reason||'update'};
    listeners.slice().forEach(function(fn){try{fn(scene,info);}catch(err){if(global.console)global.console.error('[SP.Compose listener error]',err);}});
    if(SP.State&&typeof SP.State.notify==='function')SP.State.notify(info);
  }
  function subscribe(fn){
    if(typeof fn!=='function')return function(){};
    listeners.push(fn);return function(){var i=listeners.indexOf(fn);if(i>=0)listeners.splice(i,1);};
  }
  function remember(before){
    if(same(before,scene))return false;
    past.push(before);if(past.length>MAX_HISTORY)past.shift();future=[];return true;
  }
  function edit(reason,fn,opts){
    if(isBusy())return false;
    var before=transaction?null:copy(scene);
    var result=fn();
    if(!transaction&&(!opts||opts.history!==false))remember(before);
    else if(!transaction&&!same(before,scene))future=[];
    if(result!==false)notify(reason);
    return result;
  }
  function begin(){
    if(isBusy())return false;
    if(transaction)return false;transaction=copy(scene);return true;
  }
  function commit(){
    if(!transaction)return false;var old=transaction;transaction=null;
    var changed=remember(old);notify('commit');return changed;
  }
  function cancel(){
    if(!transaction)return false;scene=transaction;transaction=null;notify('cancel');return true;
  }
  function undo(){
    if(isBusy())return false;
    if(transaction)commit();if(!past.length)return false;
    future.push(copy(scene));scene=past.pop();notify('undo');return true;
  }
  function redo(){
    if(isBusy())return false;
    if(transaction)commit();if(!future.length)return false;
    past.push(copy(scene));scene=future.pop();notify('redo');return true;
  }
  function selectionIds(){
    return Array.isArray(scene.selectedIds)?scene.selectedIds.filter(function(id){return !!find(id);}):scene.selectedId&&find(scene.selectedId)?[scene.selectedId]:[];
  }
  function applySelection(ids,primary){
    var seen=new Set();
    ids=(ids||[]).filter(function(id){if(!find(id)||seen.has(id))return false;seen.add(id);return true;});
    scene.selectedIds=ids;scene.selectedId=ids.indexOf(primary)>=0?primary:(ids[ids.length-1]||null);
  }
  function selectedLayers(){var ids=new Set(selectionIds());return scene.layers.filter(function(l){return ids.has(l.id);});}
  function expandedSelection(layer,individual){
    if(!layer)return [];
    return !individual&&layer.groupId?scene.layers.filter(function(l){return l.groupId===layer.groupId;}).map(function(l){return l.id;}):[layer.id];
  }
  function select(id,opts){
    if(isBusy())return false;opts=opts||{};
    var layer=find(id), ids=expandedSelection(layer,opts.individual), prior=selectionIds(), chosen=ids;
    if(layer&&(opts.add||opts.toggle)){
      chosen=prior.slice();
      if(opts.toggle&&ids.every(function(v){return chosen.indexOf(v)>=0;}))chosen=chosen.filter(function(v){return ids.indexOf(v)<0;});
      else ids.forEach(function(v){if(chosen.indexOf(v)<0)chosen.push(v);});
    }
    var primary=chosen.indexOf(id)>=0?id:chosen[chosen.length-1]||null;
    if(primary===scene.selectedId&&JSON.stringify(chosen)===JSON.stringify(prior))return false;
    applySelection(chosen,primary);notify('select');return true;
  }
  function selectAll(){
    if(isBusy())return false;var ids=scene.layers.filter(function(l){return l.visible&&!l.locked;}).map(function(l){return l.id;});
    applySelection(ids);notify('select');return true;
  }
  function selectMany(ids,opts){
    if(isBusy()||!Array.isArray(ids))return false;
    var result=[];ids.forEach(function(id){expandedSelection(find(id),opts&&opts.individual).forEach(function(v){if(result.indexOf(v)<0)result.push(v);});});
    applySelection(result,ids[ids.length-1]);notify('select');return true;
  }
  function cleanSingletonGroups(){
    var counts=new Map();scene.layers.forEach(function(l){if(l.groupId)counts.set(l.groupId,(counts.get(l.groupId)||0)+1);});
    scene.layers.forEach(function(l){if(l.groupId&&counts.get(l.groupId)<2)l.groupId='';});
  }

  function sourceRatio(item){
    var w=Number(item&&item.width)||Number(item&&item.bitmap&&(item.bitmap.naturalWidth||item.bitmap.width))||1600;
    var h=Number(item&&item.height)||Number(item&&item.bitmap&&(item.bitmap.naturalHeight||item.bitmap.height))||900;
    if(item&&item.crop){w*=clamp(item.crop.w,.000001,1,1);h*=clamp(item.crop.h,.000001,1,1);}
    return clamp(w/h,.001,1000,16/9);
  }
  function cleanFrame(v,fallback){return FRAME_NAMES.indexOf(v)>=0?v:fallback;}
  function styleConfig(layer,beauty){
    return Object.assign({},beauty,{
      bgId:'transparent',grain:0,pattern:'none',frame:layer.frame,
      frameTitle:layer.frameTitle||'',padding:0,radius:layer.radius,shadow:0,
      aspectRatio:'auto',contentScale:100,positionX:50,positionY:50,watermarkText:''
    });
  }
  function layerRatio(layer,item,beauty){
    if(!isImage(layer))return clamp(layer.sourceAspect,.2,8,1);
    if(usable(item)&&SP.Renderer&&typeof SP.Renderer.getLayout==='function'){
      var info=SP.Renderer.getLayout(item.bitmap,styleConfig(layer,beauty),{crop:item.crop||null});
      // logical dimensions avoid ratio drift after the browser canvas pixel cap.
      var w=info.logicalWidth||info.width,h=info.logicalHeight||info.height;
      if(w>0&&h>0)return clamp(w/h,.001,1000,1.5);
    }
    return clamp(layer.sourceAspect,.001,1000,sourceRatio(item));
  }
  function pick(v,choices,fallback){return choices.indexOf(v)>=0?v:fallback;}
  function color(v,fallback){
    if(v==='transparent')return v;
    return typeof v==='string'&&/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v)?v:fallback;
  }
  function sanitizeLayer(raw,defaults){
    defaults=defaults||{};
    var type=pick(raw.type,TYPES,pick(defaults.type,TYPES,'image')), isPhoto=type==='image';
    var l={
      id:string(raw.id,120,defaults.id||'layer'),type:type,groupId:typeof raw.groupId==='string'?raw.groupId.slice(0,120):defaults.groupId||'',
      name:string(raw.name,200,defaults.name||({image:'Screenshot',text:'Text',shape:'Shape',graphic:'Graphic'})[type]),
      x:clamp(raw.x,0,1,defaults.x==null?.5:defaults.x),
      y:clamp(raw.y,0,1,defaults.y==null?.5:defaults.y),
      width:clamp(raw.width,.05,2,defaults.width==null?.6:defaults.width),
      rotation:clamp(raw.rotation,-180,180,defaults.rotation||0),
      tiltX:clamp(raw.tiltX,-60,60,defaults.tiltX||0),
      tiltY:clamp(raw.tiltY,-60,60,defaults.tiltY||0),
      opacity:clamp(raw.opacity,0,100,defaults.opacity==null?100:defaults.opacity),
      visible:typeof raw.visible==='boolean'?raw.visible:defaults.visible!==false,
      locked:typeof raw.locked==='boolean'?raw.locked:defaults.locked===true,
      frame:isPhoto?cleanFrame(raw.frame,cleanFrame(defaults.frame,'macos-dark')):'none',
      frameTitle:isPhoto?(typeof raw.frameTitle==='string'?raw.frameTitle.slice(0,180):defaults.frameTitle||''):'',
      radius:clamp(raw.radius,0,160,defaults.radius==null?(isPhoto?16:0):defaults.radius),
      shadow:clamp(raw.shadow,0,100,defaults.shadow==null?(isPhoto?36:0):defaults.shadow),
      sourceAspect:clamp(raw.sourceAspect==null?raw.ratio:raw.sourceAspect,isPhoto?.001:.2,isPhoto?1000:8,defaults.sourceAspect||(type==='text'?3:1))
    };
    if(isPhoto)l.sourceId=string(raw.sourceId,250,defaults.sourceId||'');
    if(type==='text'){
      l.text=typeof raw.text==='string'?raw.text.slice(0,4000):typeof defaults.text==='string'?defaults.text:'Your headline';
      l.fontFamily=pick(raw.fontFamily,['system','serif','mono'],defaults.fontFamily||'system');
      l.fontSize=clamp(raw.fontSize,2,40,defaults.fontSize||12);
      l.fontWeight=pick(String(raw.fontWeight),['400','600','700'],defaults.fontWeight||'700');
      l.align=pick(raw.align,['left','center','right'],defaults.align||'center');
      l.color=color(raw.color,defaults.color||'#FFFFFF');
    }else if(type==='shape'){
      l.shape=pick(raw.shape,SHAPES,defaults.shape||'rectangle');
      l.fill=color(raw.fill,defaults.fill||'#6D5CF5');
      l.stroke=color(raw.stroke,defaults.stroke||'transparent');
      l.strokeWidth=clamp(raw.strokeWidth,0,12,defaults.strokeWidth==null?1:defaults.strokeWidth);
    }else if(type==='graphic'){
      l.graphic=pick(raw.graphic,GRAPHICS,defaults.graphic||'star');
      l.color=color(raw.color,defaults.color||'#FFFFFF');
    }
    return l;
  }
  function createLayer(item,overrides){
    var beauty=currentBeauty(), n=scene.layers.length;
    var l=sanitizeLayer(Object.assign({},overrides||{},{id:makeId(),sourceId:item.id,type:"image"}),{
      name:item.name||'Screenshot',x:n?0.5+((n%5)-2)*.06:.5,y:n?0.5+((n%5)-2)*.045:.5,
      width:.7,frame:beauty.frame,frameTitle:beauty.frameTitle,radius:beauty.radius,shadow:beauty.shadow,
      sourceAspect:sourceRatio(item)
    });
    l.sourceAspect=layerRatio(l,item,beauty);
    if(!overrides||!Number.isFinite(Number(overrides.width)))l.width=clamp(Math.min(.72,scene.height/scene.width*l.sourceAspect*.82),.05,2,.6);
    return l;
  }
  function add(sourceId,overrides){
    var item=resolveSource(sourceId);if(!usable(item)||scene.layers.length>=MAX_LAYERS)return null;
    return edit('add',function(){var l=createLayer(item,overrides);scene.layers.push(l);applySelection([l.id],l.id);return l;})||null;
  }
  function addAll(sourceIds){
    var ids=Array.isArray(sourceIds)?sourceIds:sourceQueue().map(function(q){return q.id;});
    var present=new Set(scene.layers.map(function(l){return l.sourceId;})),toAdd=[];
    ids.forEach(function(id){var q=resolveSource(id);if(!present.has(id)&&usable(q)&&scene.layers.length+toAdd.length<MAX_LAYERS){present.add(id);toAdd.push(q);}});
    if(!toAdd.length)return [];
    return edit('add-all',function(){
      var result=toAdd.map(function(q){var l=createLayer(q);scene.layers.push(l);applySelection([l.id],l.id);return l;});
      return result;
    })||[];
  }
  function addLayer(type,overrides){
    overrides=overrides||{};
    if(type==='image')return add(overrides.sourceId,overrides);
    if(TYPES.indexOf(type)<0||scene.layers.length>=MAX_LAYERS)return null;
    return edit('add-'+type,function(){
      var defaults={type:type,name:type==='text'?'Text':type==='shape'?'Shape':'Graphic',width:type==='text'?.5:type==='shape'?.32:.2,sourceAspect:type==='text'?3:1,x:.5,y:.5,shadow:0,radius:0};
      if(type==='shape'&&(overrides.shape==='line'||overrides.shape==='arrow'))defaults.sourceAspect=4;
      var l=sanitizeLayer(Object.assign({},overrides,{type:type,id:makeId()}),defaults);
      scene.layers.push(l);applySelection([l.id],l.id);return l;
    })||null;
  }
  function remove(id){
    var pos=scene.layers.findIndex(function(l){return l.id===id;});if(pos<0)return false;
    return edit('remove',function(){
      var remaining=selectionIds().filter(function(v){return v!==id;});scene.layers.splice(pos,1);cleanSingletonGroups();
      if(!remaining.length&&(scene.selectedId===id))remaining=[(scene.layers[Math.min(pos,scene.layers.length-1)]||{}).id].filter(Boolean);
      applySelection(remaining);return true;
    });
  }
  function removeSelected(){
    var chosen=new Set(selectedLayers().filter(function(l){return !l.locked;}).map(function(l){return l.id;}));
    if(!chosen.size)return false;
    return edit('remove-selected',function(){var keep=selectionIds().filter(function(id){return !chosen.has(id);});scene.layers=scene.layers.filter(function(l){return !chosen.has(l.id);});cleanSingletonGroups();applySelection(keep);return true;});
  }
  function clonedLayer(original,group){
    var l=copy(original);l.id=makeId();l.name=(original.name+' copy').slice(0,200);l.groupId=group||'';
    l.x=clamp(original.x+.035,0,1,.5);l.y=clamp(original.y+.035,0,1,.5);l.locked=false;return l;
  }
  function duplicate(id){
    var original=find(id);if(!original||scene.layers.length>=MAX_LAYERS)return null;
    return edit('duplicate',function(){
      var l=clonedLayer(original);scene.layers.splice(scene.layers.indexOf(original)+1,0,l);applySelection([l.id],l.id);return l;
    })||null;
  }
  function duplicateSelected(){
    var chosen=selectedLayers().filter(function(l){return !l.locked;});if(!chosen.length||scene.layers.length+chosen.length>MAX_LAYERS)return [];
    return edit('duplicate-selected',function(){
      var newIds=new Map(),counts=new Map();
      chosen.forEach(function(l){if(l.groupId)counts.set(l.groupId,(counts.get(l.groupId)||0)+1);});
      var result=chosen.map(function(l){
        var group=l.groupId&&counts.get(l.groupId)>1;
        if(group&&!newIds.has(l.groupId))newIds.set(l.groupId,'group-'+makeId());
        var n=clonedLayer(l,group?newIds.get(l.groupId):'');
        scene.layers.splice(scene.layers.indexOf(l)+1,0,n);return n;
      });
      applySelection(result.map(function(l){return l.id;}));return result;
    })||[];
  }
  function move(id,toIndex){
    var a=scene.layers.findIndex(function(l){return l.id===id;});
    var b=Math.round(clamp(toIndex,0,Math.max(0,scene.layers.length-1),a));
    if(a<0||a===b)return false;
    return edit('reorder',function(){var l=scene.layers.splice(a,1)[0];scene.layers.splice(b,0,l);return true;});
  }
  function reorder(id,direction){
    var a=scene.layers.findIndex(function(l){return l.id===id;});if(a<0)return false;
    var b=direction==='front'?scene.layers.length-1:direction==='back'?0:direction==='up'||direction==='forward'?a+1:direction==='down'||direction==='backward'?a-1:a+(Number(direction)>0?1:Number(direction)<0?-1:0);
    return move(id,b);
  }
  function reorderSelected(direction){
    var ids=new Set(selectedLayers().filter(function(l){return !l.locked;}).map(function(l){return l.id;}));
    if(!ids.size)return false;
    return edit('reorder-selected',function(){
      var all=scene.layers,chosen=all.filter(function(l){return ids.has(l.id);}),other=all.filter(function(l){return !ids.has(l.id);});
      if(direction==='front')scene.layers=other.concat(chosen);
      else if(direction==='back')scene.layers=chosen.concat(other);
      else if(direction==='up'||direction==='forward'||Number(direction)>0){
        for(var i=all.length-2;i>=0;i--)if(ids.has(all[i].id)&&!ids.has(all[i+1].id)){var tmp=all[i+1];all[i+1]=all[i];all[i]=tmp;}
      }else if(direction==='down'||direction==='backward'||Number(direction)<0){
        for(var j=1;j<all.length;j++)if(ids.has(all[j].id)&&!ids.has(all[j-1].id)){var t=all[j-1];all[j-1]=all[j];all[j]=t;}
      }else return false;
      return true;
    });
  }
  var UPDATE_FIELDS=['name','x','y','width','rotation','tiltX','tiltY','opacity','visible','locked','frame','frameTitle','radius','shadow','sourceAspect','ratio','text','fontFamily','fontSize','fontWeight','align','color','shape','fill','stroke','strokeWidth','graphic'];
  function patchedLayer(layer,patch){
    if(!layer||!patch||typeof patch!=='object')return null;
    var next=copy(layer);
    UPDATE_FIELDS.forEach(function(k){
      if(!Object.prototype.hasOwnProperty.call(patch,k))return;
      if(layer.locked&&['name','visible','locked'].indexOf(k)<0)return;
      if(k==='ratio')next.sourceAspect=patch[k];else next[k]=patch[k];
    });
    next=sanitizeLayer(next,layer);return JSON.stringify(next)===JSON.stringify(layer)?null:next;
  }
  function update(id,patch,opts){
    var layer=find(id),next=patchedLayer(layer,patch);if(!next)return false;
    return edit('update',function(){Object.assign(layer,next);return true;},opts);
  }
  function updateMany(ids,patch,opts){
    var mapped=!Array.isArray(ids)&&ids&&typeof ids==='object';
    if(mapped){opts=patch;patch=ids;ids=Object.keys(patch);}
    if(!Array.isArray(ids)||!patch)return false;
    var changes=[],seen=new Set();
    ids.forEach(function(id){if(seen.has(id))return;seen.add(id);var l=find(id),next=patchedLayer(l,mapped?patch[id]:patch);if(next)changes.push([l,next]);});
    if(!changes.length)return false;
    return edit('update-many',function(){changes.forEach(function(pair){Object.assign(pair[0],pair[1]);});return true;},opts);
  }
  function movableSelection(){return selectedLayers().filter(function(l){return l.visible&&!l.locked;});}
  function moveSelection(dx,dy,opts){
    var layers=movableSelection();if(!layers.length)return false;
    dx=clamp(dx,-2,2,0);dy=clamp(dy,-2,2,0);
    // Clamp the entire selection together, preserving its internal offsets.
    dx=clamp(dx,-Math.min.apply(null,layers.map(function(l){return l.x;})),1-Math.max.apply(null,layers.map(function(l){return l.x;})),0);
    dy=clamp(dy,-Math.min.apply(null,layers.map(function(l){return l.y;})),1-Math.max.apply(null,layers.map(function(l){return l.y;})),0);
    var patches=Object.create(null);layers.forEach(function(l){patches[l.id]={x:l.x+dx,y:l.y+dy};});return updateMany(patches,opts);
  }
  function group(){
    var chosen=selectedLayers();if(chosen.length<2||chosen.some(function(l){return l.locked;}))return false;
    return edit('group',function(){
      var id='group-'+makeId();chosen.forEach(function(l){l.groupId=id;});cleanSingletonGroups();return id;
    });
  }
  function ungroup(){
    var ids=new Set(selectedLayers().map(function(l){return l.groupId;}).filter(Boolean));if(!ids.size)return false;
    var members=scene.layers.filter(function(l){return ids.has(l.groupId);});if(members.some(function(l){return l.locked;}))return false;
    return edit('ungroup',function(){members.forEach(function(l){l.groupId='';});return true;});
  }
  function selectionUnits(){
    var selected=new Set(movableSelection().map(function(l){return l.id;})),layout=getLayout(),units=new Map();
    layout.layers.forEach(function(g){
      if(!selected.has(g.id))return;var key=g.layer.groupId?'group:'+g.layer.groupId:'layer:'+g.id,unit=units.get(key);
      if(!unit){unit={layers:[],left:Infinity,right:-Infinity,top:Infinity,bottom:-Infinity};units.set(key,unit);}
      unit.layers.push(g.layer);unit.left=Math.min(unit.left,g.bounds.x);unit.right=Math.max(unit.right,g.bounds.x+g.bounds.width);
      unit.top=Math.min(unit.top,g.bounds.y);unit.bottom=Math.max(unit.bottom,g.bounds.y+g.bounds.height);
    });
    return {layout:layout,units:Array.from(units.values())};
  }
  function setUnitDelta(unit,dx,dy,layout,patches){
    var nx=dx/layout.width,ny=dy/layout.height;
    nx=clamp(nx,-Math.min.apply(null,unit.layers.map(function(l){return l.x;})),1-Math.max.apply(null,unit.layers.map(function(l){return l.x;})),0);
    ny=clamp(ny,-Math.min.apply(null,unit.layers.map(function(l){return l.y;})),1-Math.max.apply(null,unit.layers.map(function(l){return l.y;})),0);
    unit.layers.forEach(function(l){patches[l.id]={x:l.x+nx,y:l.y+ny};});
  }
  function align(kind){
    if(['left','center','right','top','middle','bottom'].indexOf(kind)<0)return false;
    var data=selectionUnits(),u=data.units,d=data.layout;if(!u.length)return false;
    var left=u.length===1?0:Math.min.apply(null,u.map(function(v){return v.left;}));
    var right=u.length===1?d.width:Math.max.apply(null,u.map(function(v){return v.right;}));
    var top=u.length===1?0:Math.min.apply(null,u.map(function(v){return v.top;}));
    var bottom=u.length===1?d.height:Math.max.apply(null,u.map(function(v){return v.bottom;}));
    var patches=Object.create(null);
    u.forEach(function(v){var dx=kind==='left'?left-v.left:kind==='right'?right-v.right:kind==='center'?(left+right-v.left-v.right)/2:0;
      var dy=kind==='top'?top-v.top:kind==='bottom'?bottom-v.bottom:kind==='middle'?(top+bottom-v.top-v.bottom)/2:0;setUnitDelta(v,dx,dy,d,patches);});
    return updateMany(patches);
  }
  function distribute(kind){
    if(['horizontal','vertical'].indexOf(kind)<0)return false;
    var data=selectionUnits(),u=data.units,d=data.layout;if(u.length<3)return false;
    var horizontal=kind==='horizontal',a=horizontal?'left':'top',b=horizontal?'right':'bottom';
    u.sort(function(x,y){return (x[a]+x[b])-(y[a]+y[b]);});
    var start=u[0][a],end=u[u.length-1][b],length=u.reduce(function(sum,v){return sum+v[b]-v[a];},0);
    var gap=(end-start-length)/(u.length-1),pos=start,patches=Object.create(null);
    u.forEach(function(v){var diff=pos-v[a];setUnitDelta(v,horizontal?diff:0,horizontal?0:diff,d,patches);pos+=v[b]-v[a]+gap;});
    return updateMany(patches);
  }
  function clear(){
    if(!scene.layers.length)return false;
    return edit('clear',function(){scene.layers=[];applySelection([]);return true;});
  }
  function setSize(w,h){
    if(w&&typeof w==='object'){h=w.height;w=w.width;}
    w=dimension(w,scene.width);h=dimension(h,scene.height);
    if(w===scene.width&&h===scene.height)return false;
    return edit('size',function(){scene.width=w;scene.height=h;return true;});
  }
  function arrange(kind){
    if(['side-by-side','grid','stack','overlap'].indexOf(kind)<0)return false;
    // Groups are layout units, not independent children. Preserve relative
    // positions, perspective and proportion while fitting the group box.
    // A locked member protects the whole group from layout presets.
    var lockedGroups=new Set(scene.layers.filter(function(l){return l.locked&&l.groupId;}).map(function(l){return l.groupId;}));
    var visibleGroups=new Set(scene.layers.filter(function(l){return l.visible&&l.groupId;}).map(function(l){return l.groupId;}));
    var groupUnits=new Map(),units=[],geometry=getLayout();
    scene.layers.forEach(function(l){
      if(l.locked)return;
      if(l.groupId){
        if(lockedGroups.has(l.groupId)||!visibleGroups.has(l.groupId))return;
        var u=groupUnits.get(l.groupId);if(!u){u={members:[],group:true};groupUnits.set(l.groupId,u);units.push(u);}
        u.members.push(l);
      }else if(l.visible)units.push({members:[l],group:false});
    });
    if(!units.length)return false;
    var byId=new Map(geometry.layers.map(function(g){return [g.id,g];}));
    return edit('arrange',function(){
      var n=units.length, cols,rows,ar=scene.width/scene.height,beauty=currentBeauty();
      if(kind==='side-by-side'){cols=Math.min(n,12);rows=Math.ceil(n/cols);}
      else if(kind==='grid'){cols=Math.min(n,Math.max(1,Math.ceil(Math.sqrt(n*ar))));rows=Math.ceil(n/cols);}
      units.forEach(function(u,i){
        var l=u.members[0],ratio=layerRatio(l,resolveSource(l.sourceId),beauty),w=.68,x=.5,y=.5,z=0,box;
        if(u.group){
          var gs=u.members.map(function(m){return byId.get(m.id);}),left=Math.min.apply(null,gs.map(function(g){return g.bounds.x;})),
            right=Math.max.apply(null,gs.map(function(g){return g.bounds.x+g.bounds.width;})),
            top=Math.min.apply(null,gs.map(function(g){return g.bounds.y;})),
            bottom=Math.max.apply(null,gs.map(function(g){return g.bounds.y+g.bounds.height;}));
          box={left:left,right:right,top:top,bottom:bottom};ratio=(right-left)/Math.max(.001,bottom-top);
        }
        if(cols){
          var cellW=.92/cols,cellH=.86/rows,row=Math.floor(i/cols),rowCount=Math.min(cols,n-row*cols);
          x=.5+(i%cols-(rowCount-1)/2)*cellW;y=.5+(row-(rows-1)/2)*cellH;
          w=Math.min(cellW*.88,cellH*.9*ratio/ar);
        }else if(kind==='stack'){
          var t=n===1?0:i/(n-1)-.5;x=.5+t*.10;y=.5+t*.14;w=Math.min(.7,.66*ratio/ar);
        }else{
          var a=n===1?0:i/(n-1)-.5;x=.5+a*.38;y=.5+a*.24;w=Math.min(.66,.65*ratio/ar);z=a*16;
        }
        w=clamp(w,.05,2,.6);
        if(!u.group){l.tiltX=0;l.tiltY=0;l.rotation=z;l.x=x;l.y=y;l.width=w;return;}
        var cx=(box.left+box.right)/2/geometry.width,cy=(box.top+box.bottom)/2/geometry.height;
        var xs=u.members.map(function(m){return m.x;}),ys=u.members.map(function(m){return m.y;});
        var minScale=Math.max.apply(null,u.members.map(function(m){return .05/m.width;}));
        var maxScale=Math.min(Math.min.apply(null,u.members.map(function(m){return 2/m.width;})),
          1/Math.max(.000001,Math.max.apply(null,xs)-Math.min.apply(null,xs)),
          1/Math.max(.000001,Math.max.apply(null,ys)-Math.min.apply(null,ys)));
        var scale=clamp(w*geometry.width/Math.max(.001,box.right-box.left),minScale,maxScale,1);
        var ox=xs.map(function(v){return (v-cx)*scale;}),oy=ys.map(function(v){return (v-cy)*scale;});
        x=clamp(x,-Math.min.apply(null,ox),1-Math.max.apply(null,ox),x);
        y=clamp(y,-Math.min.apply(null,oy),1-Math.max.apply(null,oy),y);
        u.members.forEach(function(m,j){m.x=clamp(x+ox[j],0,1,.5);m.y=clamp(y+oy[j],0,1,.5);m.width=clamp(m.width*scale,.05,2,m.width);});
      });
      return true;
    });
  }

  // Serialized projects use queue indices, never filesystem paths. A scene with
  // deleted originals cannot be saved silently; undo the removal or remove the layers.
  function sourceIdsList(ids){return Array.isArray(ids)?ids.map(function(v){return typeof v==='string'?v:v&&v.id;}):null;}
  function serialize(ids){
    var order=sourceIdsList(ids), result=copy(scene);
    if(order)result.layers.forEach(function(layer){
      if(!isImage(layer))return;
      var idx=order.indexOf(layer.sourceId);
      if(idx<0)throw new Error('A composition layer is missing its original image. Restore the image or remove the layer before saving.');
      delete layer.sourceId;layer.sourceIndex=idx;
    });
    return result;
  }
  function validateSerialized(data,ids){
    if(data==null)return freshScene();
    if(!data||typeof data!=='object'||Array.isArray(data)||!Array.isArray(data.layers)||data.layers.length>MAX_LAYERS)throw new Error('Invalid composition: expected at most '+MAX_LAYERS+' layers.');
    if(!Number.isFinite(data.width)||!Number.isFinite(data.height)||data.width<1||data.height<1||data.width>MAX_SIDE||data.height>MAX_SIDE)throw new Error('Invalid composition canvas dimensions.');
    var order=sourceIdsList(ids), used=new Set(), result={width:dimension(data.width,DEFAULT_SIZE.width),height:dimension(data.height,DEFAULT_SIZE.height),layers:[],selectedId:null,selectedIds:[]};
    data.layers.forEach(function(raw){
      if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Invalid composition layer.');
      var id=string(raw.id,120,'');
      if(!id||id!==raw.id||used.has(id))throw new Error('Invalid or duplicate composition layer ID.');
      used.add(id);var src;
      if(raw.type!==undefined&&TYPES.indexOf(raw.type)<0)throw new Error('Invalid composition layer type.');
      if(!isImage(raw)){result.layers.push(sanitizeLayer(Object.assign({},raw,{id:id})));return;}
      if(Object.prototype.hasOwnProperty.call(raw,'sourceIndex')){
        if(!order||!Number.isInteger(raw.sourceIndex)||raw.sourceIndex<0||raw.sourceIndex>=order.length||!order[raw.sourceIndex])throw new Error('Composition layer refers to an unavailable image.');
        src=order[raw.sourceIndex];
      }else{
        src=string(raw.sourceId,250,'');
        if(!src||src!==raw.sourceId||(order&&order.indexOf(src)<0))throw new Error('Composition layer refers to an unavailable image.');
      }
      result.layers.push(sanitizeLayer(Object.assign({},raw,{id:id,sourceId:src})));
    });
    result.selectedId=used.has(data.selectedId)?data.selectedId:(result.layers.length?result.layers[result.layers.length-1].id:null);
    if(data.selectedId===null)result.selectedId=null;
    var seen=new Set();
    if(Array.isArray(data.selectedIds))result.selectedIds=data.selectedIds.filter(function(id){if(!used.has(id)||seen.has(id))return false;seen.add(id);return true;});
    if(result.selectedId&&result.selectedIds.indexOf(result.selectedId)<0)result.selectedIds.push(result.selectedId);
    if(!result.selectedId&&result.selectedIds.length)result.selectedId=result.selectedIds[result.selectedIds.length-1];
    return result;
  }
  function restore(data,ids){
    var validated=validateSerialized(data,ids);scene=validated;past=[];future=[];transaction=null;releaseRasterCache();notify('restore');return scene;
  }
  function getMissingLayers(opts){
    return scene.layers.filter(function(l){return isImage(l)&&(!opts||!opts.visibleOnly||isDrawn(l))&&!usable(resolveSource(l.sourceId,opts));});
  }
  function hasRenderableLayers(opts){return scene.layers.some(function(l){return isDrawn(l)&&(!isImage(l)||usable(resolveSource(l.sourceId,opts)));});}

  // Rendering geometry ----------------------------------------------------
  function dimensions(s,maxDimension){
    var w=dimension(s.width,DEFAULT_SIZE.width),h=dimension(s.height,DEFAULT_SIZE.height);
    var scale=Math.min(1,MAX_SIDE/Math.max(w,h),Math.sqrt(MAX_PIXELS/(w*h)));
    if(Number.isFinite(maxDimension)&&maxDimension>0)scale=Math.min(scale,maxDimension/Math.max(w,h));
    return {width:Math.max(1,Math.floor(w*scale+1e-7)),height:Math.max(1,Math.floor(h*scale+1e-7)),scale:scale,safetyClamped:w*h>MAX_PIXELS};
  }
  function radians(degrees){return degrees*Math.PI/180;}
  // Rotate the local plane about X, Y and Z, then project through a camera in
  // front of the plane. The camera distance is derived from the layer's longest
  // side, keeping all corners in front of the near plane even at max tilt.
  function projector(cx,cy,w,h,layer){
    var ax=radians(layer.tiltX||0),ay=radians(layer.tiltY||0),az=radians(layer.rotation||0);
    var cosX=Math.cos(ax),sinX=Math.sin(ax),cosY=Math.cos(ay),sinY=Math.sin(ay),cosZ=Math.cos(az),sinZ=Math.sin(az);
    var camera=Math.max(1,Math.max(w,h)*2.4);
    return function(u,v){
      var x=(u-.5)*w,y=(v-.5)*h;
      var yy=y*cosX,zz=y*sinX;
      var xx=x*cosY+zz*sinY;zz=-x*sinY+zz*cosY;
      var px=xx*cosZ-yy*sinZ,py=xx*sinZ+yy*cosZ;
      var perspect=camera/(camera-zz);
      return {x:cx+px*perspect,y:cy+py*perspect};
    };
  }
  function projectedQuad(cx,cy,w,h,layer){
    var p=projector(cx,cy,w,h,layer);
    return [p(0,0),p(1,0),p(1,1),p(0,1)];
  }
  function bounds(quad){
    var xs=quad.map(function(p){return p.x;}),ys=quad.map(function(p){return p.y;});
    var left=Math.min.apply(null,xs),top=Math.min.apply(null,ys);
    return {x:left,y:top,width:Math.max.apply(null,xs)-left,height:Math.max.apply(null,ys)-top};
  }
  function getLayout(input,opts){
    var s=input&&Array.isArray(input.layers)?input:scene, d=dimensions(s,opts&&opts.maxDimension),beauty=currentBeauty(opts);
    var sx=d.width/s.width,sy=d.height/s.height;
    var layers=s.layers.map(function(l){
      var item=isImage(l)?resolveSource(l.sourceId,opts):null,ratio=layerRatio(l,item,beauty);
      var cx=l.x*d.width,cy=l.y*d.height,w=l.width*d.width,h=(l.width*s.width/ratio)*sy;
      var q=projectedQuad(cx,cy,w,h,l);
      return {id:l.id,layer:l,quad:q,bounds:bounds(q),center:{x:cx,y:cy},width:w,height:h,missing:isImage(l)&&!usable(item),source:item,ratio:ratio,scaleX:sx,scaleY:sy};
    });
    return Object.assign(d,{layers:layers,sceneWidth:s.width,sceneHeight:s.height});
  }
  function contains(quad,x,y){
    if(!Array.isArray(quad)||quad.length!==4||!Number.isFinite(x)||!Number.isFinite(y))return false;
    var positive=false,negative=false;
    for(var i=0;i<4;i++){var a=quad[i],b=quad[(i+1)%4],cross=(b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x);
      if(cross>1e-7)positive=true;else if(cross< -1e-7)negative=true;if(positive&&negative)return false;}
    return true;
  }
  function hitTest(x,y,input,opts){
    var layout=getLayout(input,opts);
    for(var i=layout.layers.length-1;i>=0;i--){var l=layout.layers[i];if(isDrawn(l.layer)&&contains(l.quad,x,y))return l.layer;}
    return null;
  }

  function canvas(w,h){
    var c=global.document.createElement('canvas');c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));return c;
  }
  function release(c){if(c){c.width=1;c.height=1;}}
  function dropRaster(key){
    var e=cachedRasters.get(key);if(!e)return;
    cachedPixels-=e.pixels;cachedRasters.delete(key);release(e.canvas);
  }
  function dropWarp(key){
    var e=cachedWarps.get(key);if(!e)return;
    warpedPixels-=e.pixels;cachedWarps.delete(key);release(e.canvas);
  }
  function releaseRasterCache(){
    Array.from(cachedRasters.keys()).forEach(dropRaster);
    Array.from(cachedWarps.keys()).forEach(dropWarp);
  }
  function trimWarps(){
    while(cachedWarps.size>WARP_ITEMS||warpedPixels>WARP_PIXELS){
      var key=cachedWarps.keys().next().value;if(key===undefined)break;dropWarp(key);
    }
  }
  function trimCache(){
    while(cachedRasters.size>CACHE_ITEMS||cachedPixels>CACHE_PIXELS){var key=cachedRasters.keys().next().value;if(key===undefined)break;dropRaster(key);}
  }
  function cacheKey(item,cfg,limit){
    var image=item.bitmap;if(!bitmapIds.has(image))bitmapIds.set(image,++bitmapIdCounter);
    // The cache includes all edits. A changing crop or redaction cannot reuse
    // an unedited raster, even if the layer/source ID and dimensions match.
    return JSON.stringify([item.id,bitmapIds.get(image),cfg.frame,cfg.radius,cfg.frameTitle,limit,item.crop||null,item.annotations||[]]);
  }
  function vectorRasterSize(g,limit){
    // Vector sources have no native-pixel ceiling; render at a resolution
    // derived from their projected output footprint using the same raster cap.
    var w=g.width,h=g.height,scale=Math.min(limit/Math.max(w,h),Math.sqrt(MAX_PIXELS/(w*h)));
    return {width:Math.max(1,Math.round(w*scale)),height:Math.max(1,Math.round(h*scale))};
  }
  function pointPath(ctx,coords){
    ctx.beginPath();ctx.moveTo(coords[0][0],coords[0][1]);
    coords.slice(1).forEach(function(p){ctx.lineTo(p[0],p[1]);});ctx.closePath();
  }
  function widthOf(ctx,value,size){
    var measure=typeof ctx.measureText==='function'?ctx.measureText(value):null;
    return measure&&Number.isFinite(measure.width)?measure.width:Array.from(value).length*size*.56;
  }
  function wrapLines(ctx,value,size,width){
    var lines=[];
    value.split(/\r?\n/).forEach(function(paragraph){
      if(!paragraph){lines.push('');return;}
      var words=paragraph.split(/\s+/),line='';
      words.forEach(function(word){
        if(!word)return;
        var candidate=line?line+' '+word:word;
        if(widthOf(ctx,candidate,size)<=width){line=candidate;return;}
        if(line){lines.push(line);line='';}
        if(widthOf(ctx,word,size)<=width){line=word;return;}
        // A single long URL, word or CJK phrase wraps without clipping a
        // surrogate pair or ever mutating the source text.
        Array.from(word).forEach(function(ch){
          if(line&&widthOf(ctx,line+ch,size)>width){lines.push(line);line='';}
          line+=ch;
        });
      });
      lines.push(line);
    });
    return lines;
  }
  function paintText(ctx,l,w,h){
    var padding=Math.min(w,h)*.06,availableW=Math.max(1,w-padding*2),availableH=Math.max(1,h-padding*2);
    var fonts={system:'system-ui, sans-serif',serif:'Georgia, serif',mono:'ui-monospace, monospace'};
    var requested=Math.max(.01,w*l.fontSize/100),font=requested,lines,lineHeight;
    // Font size is relative to width. Long content fits within its explicit
    // frame; reduce only when needed, preserving explicit line breaks.
    for(var attempt=0;attempt<24;attempt++){
      ctx.font=l.fontWeight+' '+font+'px '+fonts[l.fontFamily];
      lines=wrapLines(ctx,l.text,font,availableW);lineHeight=font*1.17;
      if(lines.length*lineHeight<=availableH+.01)break;
      font=Math.max(.00001,font*Math.max(.35,Math.min(.94,availableH/(lines.length*lineHeight))));
    }
    // At extremely small output sizes dense text can be unreadable, but
    // never discard a line. If the last wrapping iteration reached its guard,
    // scale the already-wrapped lines to fit the height without reflowing.
    if(lines.length*lineHeight>availableH){
      font=availableH/(Math.max(1,lines.length)*1.17);lineHeight=font*1.17;
      ctx.font=l.fontWeight+' '+font+'px '+fonts[l.fontFamily];
    }
    ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
    ctx.fillStyle=l.color;ctx.textAlign=l.align;ctx.textBaseline='middle';
    var x=l.align==='left'?padding:l.align==='right'?w-padding:w/2;
    var y=(h-lines.length*lineHeight)/2+lineHeight/2;
    lines.forEach(function(line,i){if(line)ctx.fillText(line,x,y+i*lineHeight,availableW);});ctx.restore();
  }
  function roundPath(ctx,x,y,w,h,r){
    r=Math.max(0,Math.min(r,w/2,h/2));
    ctx.beginPath();ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);ctx.quadraticCurveTo(x+w,y,x+w,y+r);
    ctx.lineTo(x+w,y+h-r);ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
    ctx.lineTo(x+r,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-r);
    ctx.lineTo(x,y+r);ctx.quadraticCurveTo(x,y,x+r,y);ctx.closePath();
  }
  function paintShape(ctx,l,w,h,logicalWidth){
    var stroke=l.stroke!=='transparent'&&l.strokeWidth>0;
    var sw=Math.max(0,Math.min(w*l.strokeWidth/100,Math.min(w,h)*.85)),inset=stroke?sw/2:0;
    var x=inset,y=inset,ww=Math.max(.01,w-2*inset),hh=Math.max(.01,h-2*inset);
    var mx=x+ww/2,my=y+hh/2;
    if(l.shape==='line'){
      ctx.beginPath();ctx.moveTo(Math.max(1,sw/2),h/2);ctx.lineTo(w-Math.max(1,sw/2),h/2);
      ctx.lineCap='round';ctx.strokeStyle=l.stroke!=='transparent'?l.stroke:l.fill;
      ctx.lineWidth=Math.max(1,Math.min(h,sw||h*.15));if(ctx.strokeStyle!=='transparent')ctx.stroke();return;
    }
    if(l.shape==='ellipse'){ctx.beginPath();ctx.ellipse(mx,my,ww/2,hh/2,0,0,Math.PI*2);ctx.closePath();}
    else if(l.shape==='triangle')pointPath(ctx,[[mx,y],[x+ww,y+hh],[x,y+hh]]);
    else if(l.shape==='diamond')pointPath(ctx,[[mx,y],[x+ww,my],[mx,y+hh],[x,my]]);
    else if(l.shape==='arrow')pointPath(ctx,[[x,y+hh*.32],[x+ww*.62,y+hh*.32],[x+ww*.62,y],[x+ww,my],[x+ww*.62,y+hh],[x+ww*.62,y+hh*.68],[x,y+hh*.68]]);
    else roundPath(ctx,x,y,ww,hh,l.radius*w/Math.max(1,logicalWidth));
    ctx.lineJoin='round';ctx.fillStyle=l.fill;ctx.strokeStyle=l.stroke;ctx.lineWidth=sw;
    if(l.fill!=='transparent')ctx.fill();
    if(stroke)ctx.stroke();
  }
  function starPoints(cx,cy,r,inner,n){
    var arr=[];for(var i=0;i<n*2;i++){var a=-Math.PI/2+i*Math.PI/n,rr=i%2?inner:r;arr.push([cx+Math.cos(a)*rr,cy+Math.sin(a)*rr]);}return arr;
  }
  function paintGraphic(ctx,l,w,h){
    // Small built-in original geometric symbols. Shapes are drawn with
    // native Canvas paths, never external SVG files, fonts or assets.
    var size=Math.min(w,h);ctx.save();ctx.translate((w-size)/2,(h-size)/2);ctx.scale(size/100,size/100);
    ctx.fillStyle=ctx.strokeStyle=l.color;ctx.lineWidth=9;ctx.lineCap='round';ctx.lineJoin='round';
    if(l.graphic==='star'){pointPath(ctx,starPoints(50,50,46,21,5));ctx.fill();}
    else if(l.graphic==='check'){ctx.beginPath();ctx.moveTo(17,53);ctx.lineTo(42,76);ctx.lineTo(83,27);ctx.stroke();}
    else if(l.graphic==='sparkles'){
      pointPath(ctx,starPoints(38,54,36,10,4));ctx.fill();pointPath(ctx,starPoints(78,23,18,5,4));ctx.fill();pointPath(ctx,starPoints(82,75,10,3,4));ctx.fill();
    }else if(l.graphic==='heart'){
      ctx.beginPath();ctx.moveTo(50,88);ctx.bezierCurveTo(9,61,4,43,13,26);ctx.bezierCurveTo(24,6,43,13,50,29);
      ctx.bezierCurveTo(57,13,76,6,87,26);ctx.bezierCurveTo(96,43,91,61,50,88);ctx.closePath();ctx.fill();
    }else if(l.graphic==='bolt'){pointPath(ctx,[[55,4],[14,57],[43,57],[37,96],[87,42],[57,42]]);ctx.fill();}
    else if(l.graphic==='grid'){for(var i=0;i<3;i++)for(var j=0;j<3;j++){ctx.beginPath();ctx.arc(22+i*28,22+j*28,9,0,Math.PI*2);ctx.fill();}}
    else if(l.graphic==='arrow-up-right'){ctx.beginPath();ctx.moveTo(22,78);ctx.lineTo(77,23);ctx.moveTo(35,23);ctx.lineTo(77,23);ctx.lineTo(77,65);ctx.stroke();}
    ctx.restore();
  }
  function vectorRaster(g,size){
    var c=canvas(size.width,size.height),ctx=c.getContext('2d');if(!ctx){release(c);throw new Error('Canvas unavailable.');}
    var l=g.layer;
    try{
      if(l.type==='text')paintText(ctx,l,c.width,c.height);
      else if(l.type==='shape')paintShape(ctx,l,c.width,c.height,g.width/g.scaleX);
      else paintGraphic(ctx,l,c.width,c.height);
      return c;
    }catch(err){release(c);throw err;}
  }
  function rasterFor(g,beauty){
    var item=g.source, cfg=styleConfig(g.layer,beauty),l=g.layer;
    var want=Math.max(g.bounds.width,g.bounds.height,g.width,g.height);
    var limit=Math.max(128,Math.min(MAX_SIDE,Math.ceil(want*1.12/256)*256));
    var vector=!isImage(l),size=vector?vectorRasterSize(g,limit):null;
    var content=vector?[l.type,l.text,l.fontFamily,l.fontSize,l.fontWeight,l.align,l.color,l.shape,l.fill,l.stroke,l.strokeWidth,l.graphic,l.radius,g.width/g.scaleX]:null;
    var key=vector?JSON.stringify(['vector',content,size]):cacheKey(item,cfg,limit),existing=cachedRasters.get(key);
    if(existing){cachedRasters.delete(key);cachedRasters.set(key,existing);return {canvas:existing.canvas,cached:true,key:key};}
    var raster=vector?vectorRaster(g,size):SP.Renderer.renderBeautified(item.bitmap,cfg,{annotations:item.annotations||[],crop:item.crop||null,maxDimension:limit});
    var pixels=raster.width*raster.height;
    if(pixels<=CACHE_PIXELS){
      cachedRasters.set(key,{canvas:raster,pixels:pixels,sourceId:vector?null:item.id});cachedPixels+=pixels;trimCache();
      return {canvas:raster,cached:true,key:key};
    }
    return {canvas:raster,cached:false,key:key};
  }
  function polygon(ctx,points){
    ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);
    for(var i=1;i<points.length;i++)ctx.lineTo(points[i].x,points[i].y);ctx.closePath();
  }
  function shadowFor(ctx,layer,layout){
    var opacity=layer.shadow/100;
    if(opacity>0){
      ctx.shadowColor='rgba(0, 0, 0, '+(.65*opacity)+')';
      // Derive shadow blur from the layer width, not source resolution.
      var unit=Math.max(.3,Math.min(2.5,layout.width/700));
      ctx.shadowBlur=(12+36*opacity)*unit;ctx.shadowOffsetX=0;ctx.shadowOffsetY=(4+15*opacity)*unit;
    }
  }
  function affineTriangle(ctx,image,src,dst){
    var u0=src[0].x,v0=src[0].y,u1=src[1].x,v1=src[1].y,u2=src[2].x,v2=src[2].y;
    var du1=u1-u0,dv1=v1-v0,du2=u2-u0,dv2=v2-v0,det=du1*dv2-du2*dv1;
    if(Math.abs(det)<1e-12)return;
    var dx1=dst[1].x-dst[0].x,dy1=dst[1].y-dst[0].y,dx2=dst[2].x-dst[0].x,dy2=dst[2].y-dst[0].y;
    var a=(dx1*dv2-dx2*dv1)/det,b=(dy1*dv2-dy2*dv1)/det;
    var c=(du1*dx2-du2*dx1)/det,d=(du1*dy2-du2*dy1)/det;
    var e=dst[0].x-a*u0-c*v0,f=dst[0].y-b*u0-d*v0;
    if(![a,b,c,d,e,f].every(Number.isFinite))return;
    // Slightly overlap internal triangle edges to avoid antialias pinholes.
    // Outer quad clipping still protects the actual silhouette.
    var cx=(dst[0].x+dst[1].x+dst[2].x)/3,cy=(dst[0].y+dst[1].y+dst[2].y)/3;
    var expanded=dst.map(function(p){var vx=p.x-cx,vy=p.y-cy,len=Math.hypot(vx,vy)||1;return {x:p.x+vx/len*.8,y:p.y+vy/len*.8};});
    ctx.save();polygon(ctx,expanded);ctx.clip();ctx.setTransform(a,b,c,d,e,f);ctx.drawImage(image,0,0);ctx.restore();
  }
  function drawWarped(ctx,buffer,x,y,layer,g){
    ctx.save();ctx.globalAlpha=layer.opacity/100;shadowFor(ctx,layer,g);ctx.drawImage(buffer,x,y);ctx.restore();
  }
  function warpLayer(ctx,raster,g,layout){
    var image=raster.canvas,layer=g.layer,b=g.bounds,tilt=Math.max(Math.abs(layer.tiltX),Math.abs(layer.tiltY));
    if(tilt<.0001){
      ctx.save();ctx.globalAlpha=layer.opacity/100;shadowFor(ctx,layer,g);ctx.translate(g.center.x,g.center.y);ctx.rotate(radians(layer.rotation));
      ctx.drawImage(image,-g.width/2,-g.height/2,g.width,g.height);ctx.restore();return;
    }
    // A normal-sized warped surface is translation-invariant: retain it while
    // dragging instead of tessellating the same tilted mesh every animation frame.
    var lx0=Math.floor(b.x-g.center.x),ly0=Math.floor(b.y-g.center.y);
    var lx1=Math.ceil(b.x+b.width-g.center.x),ly1=Math.ceil(b.y+b.height-g.center.y);
    var fullW=Math.max(1,lx1-lx0),fullH=Math.max(1,ly1-ly0),fullPixels=fullW*fullH;
    var cacheable=fullW<=MAX_SIDE&&fullH<=MAX_SIDE&&fullPixels<=WARP_PIXELS;
    var warpKey=cacheable?JSON.stringify([raster.key,g.width,g.height,layer.rotation,layer.tiltX,layer.tiltY]):null;
    var hit=cacheable&&cachedWarps.get(warpKey);
    if(hit){
      cachedWarps.delete(warpKey);cachedWarps.set(warpKey,hit);
      drawWarped(ctx,hit.canvas,g.center.x+hit.x,g.center.y+hit.y,layer,g);return;
    }
    // Very tall / large sources use a bounded screen-intersection scratch
    // rather than ever allocating their potentially enormous full quad.
    var x0=cacheable?g.center.x+lx0:Math.max(0,Math.floor(b.x));
    var y0=cacheable?g.center.y+ly0:Math.max(0,Math.floor(b.y));
    var w=cacheable?fullW:Math.min(layout.width,Math.ceil(b.x+b.width))-x0;
    var h=cacheable?fullH:Math.min(layout.height,Math.ceil(b.y+b.height))-y0;
    if(w<=0||h<=0)return;
    var scratch=canvas(w,h),sc=scratch.getContext('2d'),retained=false;
    if(!sc){release(scratch);throw new Error('Canvas unavailable. Try a smaller composition.');}
    try{
      var project=projector(g.center.x-x0,g.center.y-y0,g.width,g.height,layer);
      var quad=[project(0,0),project(1,0),project(1,1),project(0,1)];
      sc.imageSmoothingEnabled=true;sc.imageSmoothingQuality='high';sc.save();polygon(sc,quad);sc.clip();
      var steps=Math.min(20,Math.max(4,Math.ceil(4+tilt/60*8+Math.max(g.width,g.height)/1300*2)));
      var uw=image.width/steps,vh=image.height/steps;
      var grid=[];
      for(var row=0;row<=steps;row++){
        var line=[];for(var col=0;col<=steps;col++)line.push(project(col/steps,row/steps));grid.push(line);
      }
      for(var j=0;j<steps;j++)for(var i=0;i<steps;i++){
        var tl={x:i*uw,y:j*vh},tr={x:(i+1)*uw,y:j*vh},br={x:(i+1)*uw,y:(j+1)*vh},bl={x:i*uw,y:(j+1)*vh};
        affineTriangle(sc,image,[tl,tr,br],[grid[j][i],grid[j][i+1],grid[j+1][i+1]]);
        affineTriangle(sc,image,[tl,br,bl],[grid[j][i],grid[j+1][i+1],grid[j+1][i]]);
      }
      sc.restore();drawWarped(ctx,scratch,x0,y0,layer,g);
      if(cacheable){
        cachedWarps.set(warpKey,{canvas:scratch,pixels:fullPixels,x:lx0,y:ly0,sourceId:layer.sourceId});
        warpedPixels+=fullPixels;trimWarps();retained=true;
      }
    }finally{if(!retained)release(scratch);}
  }
  function placeholder(ctx,g,layout){
    ctx.save();ctx.globalAlpha=.85;ctx.fillStyle='#263548';polygon(ctx,g.quad);ctx.fill();ctx.lineWidth=Math.max(1,layout.scale*2);ctx.strokeStyle='#fca5a5';ctx.stroke();
    ctx.beginPath();ctx.moveTo(g.quad[0].x,g.quad[0].y);ctx.lineTo(g.quad[2].x,g.quad[2].y);ctx.moveTo(g.quad[1].x,g.quad[1].y);ctx.lineTo(g.quad[3].x,g.quad[3].y);ctx.stroke();
    ctx.fillStyle='#ffffff';ctx.font='600 '+Math.max(11,Math.min(22,g.bounds.width*.06))+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText('Missing original image',g.center.x,g.center.y,Math.max(20,g.bounds.width*.8));ctx.restore();
  }
  function render(input,opts){
    opts=opts||{};var s=input&&Array.isArray(input.layers)?input:scene;
    var layout=getLayout(s,opts),beauty=currentBeauty(opts);
    var missing=layout.layers.filter(function(g){return isDrawn(g.layer)&&g.missing;});
    if(missing.length&&opts.strict!==false)throw new Error('A visible layer is missing its original image. Restore it, hide it, or remove it before exporting.');
    var smartSource=(layout.layers.find(function(g){return isDrawn(g.layer)&&!g.missing&&isImage(g.layer);})||{}).source;
    // Shared backdrop uses existing renderer color, pattern, image and smart
    // background logic; the scene itself decides the exact output dimensions.
    var out=SP.Renderer&&typeof SP.Renderer.renderBackdrop==='function'?SP.Renderer.renderBackdrop(beauty,s.width,s.height,smartSource&&smartSource.bitmap,{maxDimension:opts.maxDimension}):canvas(layout.width,layout.height);
    var ctx=out.getContext('2d');if(!ctx){release(out);throw new Error('Canvas unavailable. Try a smaller composition.');}
    try{
      ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
      layout.layers.forEach(function(g){
        if(!isDrawn(g.layer))return;
        if(g.missing){placeholder(ctx,g,layout);return;}
        var b=g.bounds;
        if(b.x+b.width<0||b.y+b.height<0||b.x>layout.width||b.y>layout.height)return;
        var r=rasterFor(g,beauty);
        try{warpLayer(ctx,r,g,layout);}finally{if(!r.cached)release(r.canvas);}
      });
      return out;
    }catch(err){release(out);throw err;}
  }
  // Queue removal/restore and annotation changes cannot keep stale cached
  // rasters alive. Scene references themselves remain, enabling queue undo.
  if(SP.State&&typeof SP.State.subscribe==='function')SP.State.subscribe(function(s,info){
    if(!info)return;
    if(info.scope==='queue'){
      var present=new Set((s.queue||[]).map(function(q){return q.id;}));
      Array.from(cachedRasters.entries()).forEach(function(entry){if(entry[1].sourceId&&!present.has(entry[1].sourceId))dropRaster(entry[0]);});
      Array.from(cachedWarps.entries()).forEach(function(entry){if(entry[1].sourceId&&!present.has(entry[1].sourceId))dropWarp(entry[0]);});
    }else if(info.scope==='annotations') {
      Array.from(cachedRasters.entries()).forEach(function(entry){if(!info.id||info.id===entry[1].sourceId)dropRaster(entry[0]);});
      Array.from(cachedWarps.entries()).forEach(function(entry){if(!info.id||info.id===entry[1].sourceId)dropWarp(entry[0]);});
    }
  });

  SP.Compose={
    MAX_LAYERS:MAX_LAYERS,get:function(){return scene;},selected:function(){return find(scene.selectedId);},subscribe:subscribe,
    add:add,addAll:addAll,addLayer:addLayer,addText:function(p){return addLayer('text',p);},addShape:function(p){return addLayer('shape',p);},addGraphic:function(p){return addLayer('graphic',p);},
    remove:remove,removeSelected:removeSelected,removeSelection:removeSelected,duplicate:duplicate,duplicateSelected:duplicateSelected,duplicateSelection:duplicateSelected,move:move,reorder:reorder,reorderSelected:reorderSelected,
    select:select,selectMany:selectMany,selectAll:selectAll,selectedLayers:selectedLayers,update:update,updateMany:updateMany,moveSelection:moveSelection,
    group:group,ungroup:ungroup,align:align,distribute:distribute,TYPES:TYPES.slice(),SHAPES:SHAPES.slice(),GRAPHICS:GRAPHICS.slice(),
    setVisible:function(id,value){return update(id,{visible:!!value});},setLocked:function(id,value){return update(id,{locked:!!value});},
    setSize:setSize,arrange:arrange,clear:clear,begin:begin,commit:commit,cancel:cancel,undo:undo,redo:redo,
    canUndo:function(){return past.length>0||!!(transaction&&!same(transaction,scene));},canRedo:function(){return future.length>0;},
    serialize:serialize,validateSerialized:validateSerialized,deserialize:validateSerialized,restore:restore,
    getMissingLayers:getMissingLayers,hasRenderableLayers:hasRenderableLayers,
    getLayout:getLayout,projectedQuad:projectedQuad,hitTest:hitTest,contains:contains,render:render,releaseRasterCache:releaseRasterCache
  };
})(window);
