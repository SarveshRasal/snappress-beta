/**
 * Portable, local-only editable SnapPress projects.
 * Format: 8-byte magic, uint32 LE JSON header length, UTF-8 manifest, original image payloads.
 * No base64 duplication of file bytes; project files deliberately retain original metadata.
 */
(function (global) {
  'use strict';
  var SP=global.SP=global.SP||{};
  var MAGIC=[83,78,65,80,80,82,83,49]; // SNAPPRS1
  var MAX_HEADER=4*1024*1024, MAX_PROJECT=512*1024*1024, MAX_ITEMS=150;
  var safeName=function(name){return String(name||'image.png').replace(/[\x00-\x1f\x7f/\\]/g,'_').slice(0,220)||'image.png';};
  function queuePixelLimit(){return typeof navigator!=='undefined'&&navigator.deviceMemory&&navigator.deviceMemory<=4?80000000:160000000;}
  function clone(value){return JSON.parse(JSON.stringify(value));}
  function clamp(v,min,max,fallback){var n=Number(v);return Number.isFinite(n)?Math.max(min,Math.min(max,n)):fallback;}
  function allowedColor(v,fallback){return typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)?v:fallback;}
  function cleanCrop(c) {
    if(!c||typeof c!=='object')return null;
    var x=clamp(c.x,0,1,0),y=clamp(c.y,0,1,0);
    var w=clamp(c.w,0,1-x,1-x),h=clamp(c.h,0,1-y,1-y);
    return w>0.000001&&h>0.000001?{x:x,y:y,w:w,h:h}:null;
  }
  function cleanAnnotations(list) {
    if(!Array.isArray(list))return [];
    return list.slice(0,500).filter(function(a){return a&&['rect','arrow','text','redact','highlight','pen','spotlight','magnify'].includes(a.type);}).map(function(a){
      var result={type:a.type,color:allowedColor(a.color,'#ff453a'),width:clamp(a.width,1,100,5),text:String(a.text||'').slice(0,250)};
      ['x1','y1','x2','y2'].forEach(function(k){result[k]=clamp(a[k],0,1,0);});
      if(a.type==='spotlight')result.dim=clamp(a.dim,0,100,62);
      if(a.type==='magnify')result.zoom=clamp(a.zoom,1.5,4,2);
      if(typeof a.fontSize==='number'&&Number.isFinite(a.fontSize))result.fontSize=clamp(a.fontSize,10,160,18);
      if(a.type==='pen')result.points=Array.isArray(a.points)?a.points.slice(0,5000).filter(function(p){return p&&typeof p==='object';}).map(function(p){return{x:clamp(p.x,0,1,0),y:clamp(p.y,0,1,0)};}):[];
      return result;
    });
  }
  function descriptor(file) {
    return {name:safeName(file.name),type:String(file.type||'').slice(0,80),size:file.size};
  }
  function create(state) {
    var st=state||SP.State.get(), queue=st.queue.slice();
    var hasScene=SP.Compose&&SP.Compose.get&&SP.Compose.get().layers.length>0;
    if(!queue.length&&!hasScene)throw new Error('Add an image or a design layer before saving a project.');
    if(queue.length>MAX_ITEMS)throw new Error('A project can contain up to '+MAX_ITEMS+' images.');
    var files=[], entries=[];
    queue.forEach(function(item){
      if(!item.file||typeof item.file.size!=='number')throw new Error('Original image file is unavailable.');
      if((item.annotations||[]).length>500)throw new Error('An image contains more than 500 marks. Reduce annotations before saving.');
      files.push(item.file);
      entries.push({file:descriptor(item.file),annotations:cleanAnnotations(item.annotations),crop:cleanCrop(item.crop)});
    });
    var beauty=clone(st.beautify);
    var bg=null;
    if(beauty.bgId==='image'&&beauty.bgImageId&&SP.Renderer.getBackgroundFile){
      var original=SP.Renderer.getBackgroundFile(beauty.bgImageId);
      if(original){bg=descriptor(original);files.push(original);}
      else throw new Error('The selected background is no longer available. Choose the original background again before saving.');
    }
    // Serialize layers by queue position, never by ephemeral runtime item IDs.
    var composition=SP.Compose&&SP.Compose.serialize?SP.Compose.serialize(queue.map(function(item){return item.id;})):null;
    var manifest={version:3,created:new Date().toISOString(),mode:queue.length?st.mode:'compose',beautify:beauty,optimize:clone(st.optimize),
      activeIndex:queue.length?Math.max(0,queue.findIndex(function(item){return item.id===st.activeId;})):-1,entries:entries,background:bg,composition:composition};
    var header=new TextEncoder().encode(JSON.stringify(manifest));
    if(header.byteLength>MAX_HEADER)throw new Error('Project contains too many annotation points. Save smaller groups of images.');
    var prefix=new Uint8Array(12);prefix.set(MAGIC);new DataView(prefix.buffer).setUint32(8,header.byteLength,true);
    var total=prefix.byteLength+header.byteLength+files.reduce(function(sum,file){return sum+file.size;},0);
    if(total>MAX_PROJECT)throw new Error('Project exceeds the 512 MB portability limit. Save smaller groups of images.');
    return new Blob([prefix,header].concat(files),{type:'application/octet-stream'});
  }
  function cleanConfig(candidate,defaults,kind) {
    var out=clone(defaults);candidate=candidate&&typeof candidate==='object'?candidate:{};
    var numericLimits=kind==='beautify'?{
      grain:[0,100],gradientAngle:[0,360],bgImageBlur:[0,100],bgImageDim:[0,100],patternOpacity:[0,100],
      padding:[0,512],radius:[0,160],shadow:[0,100],shadowBlur:[0,160],shadowOffset:[0,80],
      canvasWidth:[1,4096],canvasHeight:[1,4096],contentScale:[25,100],positionX:[0,100],positionY:[0,100],
      watermarkOpacity:[0,100],watermarkSize:[50,200]
    }:{quality:[1,100],resizeValue:[1,8192],resizeWidth:[1,8192],resizeHeight:[1,8192],targetSizeKB:[0,1000000]};
    var enums=kind==='beautify'?{
      bgId:SP.Presets.GRADIENTS.map(function(p){return p.id;}).concat(['custom','custom-gradient','smart','image']),
      pattern:['none','dots','grid','lines'],
      frame:SP.Presets.FRAMES.map(function(p){return p.id;}),
      aspectRatio:SP.Presets.ASPECT_RATIOS.map(function(p){return p.id;}),
      watermarkPos:['top-left','top-right','bottom-left','bottom-right']
    }:{sourceMode:['raw','beautified'],format:['png','webp','avif','jpeg'],resizeMode:['original','maxWidth','maxHeight','longEdge','maxEdge','percent','percentage','fit','exactFit']};
    Object.keys(defaults).forEach(function(key){
      if(!Object.prototype.hasOwnProperty.call(candidate,key))return;
      var value=candidate[key];
      if(typeof value!==typeof defaults[key])return;
      if(typeof value==='number'&&Number.isFinite(value)){
        var limits=numericLimits[key]||[-100000,100000];out[key]=clamp(value,limits[0],limits[1],defaults[key]);
      } else if(typeof value==='string'){
        if(enums[key]&&!enums[key].includes(value))return;
        if(/Color$|^gradient(Start|End)$|^jpegBg$/.test(key))out[key]=allowedColor(value,defaults[key]);
        else out[key]=value.slice(0,500);
      } else if(typeof value==='boolean')out[key]=value;
    });
    if(kind==='optimize')out.stripExif=true;
    return out;
  }
  async function open(file,onProgress) {
    if(!file||file.size<14||file.size>MAX_PROJECT)throw new Error('Invalid or oversized SnapPress project.');
    var prefix=new Uint8Array(await file.slice(0,12).arrayBuffer());
    if(!MAGIC.every(function(byte,index){return prefix[index]===byte;}))throw new Error('This is not a SnapPress project file.');
    var headerLength=new DataView(prefix.buffer).getUint32(8,true);
    if(!headerLength||headerLength>MAX_HEADER||12+headerLength>file.size)throw new Error('Invalid project header.');
    var manifest;
    try{manifest=JSON.parse(await file.slice(12,12+headerLength).text());}catch(_){throw new Error('Project header could not be read.');}
    if(!manifest||![1,2,3].includes(manifest.version)||!Array.isArray(manifest.entries)||(manifest.version<3&&!manifest.entries.length)||manifest.entries.length>MAX_ITEMS)throw new Error('Unsupported project version or image count.');
    var offset=12+headerLength, items=[],totalPixels=0;
    function extract(desc){
      if(!desc||!Number.isSafeInteger(desc.size)||desc.size<=0||offset+desc.size>file.size)throw new Error('Project image data is incomplete.');
      var slice=file.slice(offset,offset+desc.size,String(desc.type||'').slice(0,80));offset+=desc.size;
      return new File([slice],safeName(desc.name),{type:slice.type});
    }
    try{
      for(var i=0;i<manifest.entries.length;i++){
        var entry=manifest.entries[i];
        if(!entry||typeof entry!=='object')throw new Error('Invalid project image entry.');
        var source=extract(entry.file);
        var item=await SP.Batch.createItemFromFile(source);
        items.push(item);totalPixels+=item.width*item.height;
        if(totalPixels>queuePixelLimit())throw new Error('Project exceeds the workspace pixel limit on this device.');
        item.annotations=cleanAnnotations(entry.annotations);item.crop=cleanCrop(entry.crop);
        if(onProgress)onProgress(i+1,manifest.entries.length);
      }
      var bgFile=manifest.background?extract(manifest.background):null;
      if(offset!==file.size)throw new Error('Unexpected data after project images.');
      var composition=null;
      if(manifest.version>=2&&manifest.composition!=null){
        if(!SP.Compose||!SP.Compose.validateSerialized)throw new Error('This project requires the SnapPress composition engine.');
        composition=SP.Compose.validateSerialized(manifest.composition,items.map(function(item){return item.id;}));
      }
      if(!items.length&&(!composition||!composition.layers.length))throw new Error('A source-less project must contain design layers.');
      var defaults=SP.State.getDefaults?SP.State.getDefaults():SP.State.get();
      var beauty=cleanConfig(manifest.beautify,defaults.beautify,'beautify'),optimize=cleanConfig(manifest.optimize,defaults.optimize,'optimize');
      if(beauty.bgId==='image'){
        if(bgFile&&SP.Renderer.setBackgroundImage)beauty.bgImageId=await SP.Renderer.setBackgroundImage(bgFile);
        else{beauty.bgId='custom';beauty.bgImageId='';}
      }else beauty.bgImageId='';
      return {items:items,beautify:beauty,optimize:optimize,mode:!items.length?'compose':manifest.mode==='optimize'?'optimize':manifest.mode==='compose'&&manifest.version>=2?'compose':'beautify',composition:composition,
        activeIndex:items.length?Math.floor(clamp(manifest.activeIndex,0,items.length-1,0)):-1};
    }catch(err){
      items.forEach(function(item){SP.Batch.disposeItem(item);});throw err;
    }
  }
  SP.Projects={create:create,open:open,cleanCrop:cleanCrop,cleanAnnotations:cleanAnnotations,MAX_PROJECT:MAX_PROJECT,queuePixelLimit:queuePixelLimit};
})(window);
