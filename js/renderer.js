/** SnapPress Studio — deterministic, local-only Canvas 2D rendering engine. */
(function (global) {
  'use strict';
  var SP = global.SP = global.SP || {};
  var MAX_SIDE = 4096;
  var MAX_PIXELS = 16000000;
  var FRAME_METRICS = {
    none: {top:0,side:0,bottom:0}, border: {top:0,side:0,bottom:0},
    'macos-dark': {top:36,side:0,bottom:0}, 'macos-light': {top:36,side:0,bottom:0},
    browser: {top:42,side:0,bottom:0}, windows: {top:36,side:0,bottom:0},
    'phone-dark': {top:38,side:12,bottom:24}, 'phone-light': {top:38,side:12,bottom:24},
    'tablet-dark': {top:23,side:21,bottom:23}, 'tablet-light': {top:23,side:21,bottom:23},
    'laptop-dark': {top:19,side:16,bottom:48}, 'laptop-light': {top:19,side:16,bottom:48}
  };
  var TRAFFIC = ['#FF5F56','#FFBD2E','#27C93F'];
  var FONT = '"Avenir Next", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  var noiseCanvas, imageCounter = 0, bgAssets = new Map(), smartColors = new WeakMap();
  var BACKGROUND_LIMIT = 20, BACKGROUND_PIXEL_BUDGET=36000000;
  function clamp(v,min,max,fallback) { var n = v == null || v === '' ? NaN : Number(v); return Number.isFinite(n) ? Math.max(min,Math.min(max,n)) : fallback; }
  function color(v, fallback) { return typeof v === 'string' && /^#[\da-f]{6}$/i.test(v) ? v : fallback; }
  function text(v,max) { return typeof v === 'string' ? v.slice(0,max) : ''; }
  function dims(source) { return {width:Math.max(1,source && (source.naturalWidth || source.videoWidth || source.width) || 1),height:Math.max(1,source && (source.naturalHeight || source.videoHeight || source.height) || 1)}; }
  function newCanvas(w,h) {
    var c = document.createElement('canvas'); c.width = Math.max(1,Math.round(w)); c.height = Math.max(1,Math.round(h)); return c;
  }
  function safeScale(w,h,maxDimension) {
    return Math.min(1, MAX_SIDE / Math.max(w,h), Math.sqrt(MAX_PIXELS/(w*h)), typeof maxDimension === 'number' && maxDimension > 0 ? maxDimension/Math.max(w,h) : 1);
  }
  function safeDims(w,h,maxDimension) {
    var scale = safeScale(w,h,maxDimension);
    return {width: Math.max(1,Math.floor(w*scale+1e-7)), height: Math.max(1,Math.floor(h*scale+1e-7)), scale:scale};
  }
  function normalize(cfg) {
    cfg = cfg || {};
    var frame = Object.prototype.hasOwnProperty.call(FRAME_METRICS,cfg.frame) ? cfg.frame : 'macos-dark';
    var shadow = clamp(cfg.shadow,0,100,36);
    return {
      frame:frame, frameTitle:text(cfg.frameTitle,180), padding:clamp(cfg.padding,0,512,64),
      radius:clamp(cfg.radius == null ? cfg.borderRadius : cfg.radius,0,160,16), shadow:shadow,
      shadowBlur:clamp(cfg.shadowBlur,0,160,40), shadowOffset:clamp(cfg.shadowOffset,0,80,16),
      aspectRatio:typeof cfg.aspectRatio==='string'?cfg.aspectRatio:'auto', canvasWidth:Math.round(clamp(cfg.canvasWidth,1,4096,1600)), canvasHeight:Math.round(clamp(cfg.canvasHeight,1,4096,900)),
      contentScale:clamp(cfg.contentScale,25,100,100)/100, positionX:clamp(cfg.positionX,0,100,50)/100, positionY:clamp(cfg.positionY,0,100,50)/100,
      bgId:cfg.bgId || 'aurora', customColor:color(cfg.customColor,'#6366F1'), gradientStart:color(cfg.gradientStart,'#6366F1'), gradientEnd:color(cfg.gradientEnd,'#EC4899'), gradientAngle:clamp(cfg.gradientAngle,0,360,135),
      bgImageId:text(cfg.bgImageId,120), bgImageBlur:clamp(cfg.bgImageBlur,0,100,0), bgImageDim:clamp(cfg.bgImageDim,0,100,0)/100,
      pattern:['none','dots','grid','lines'].indexOf(cfg.pattern) !== -1 ? cfg.pattern : 'none', patternOpacity:clamp(cfg.patternOpacity,0,100,15)/100, grain:clamp(cfg.grain,0,100,12),
      watermarkText:text(cfg.watermarkText,200).trim(), watermarkPos:['top-left','top-right','bottom-left','bottom-right'].indexOf(cfg.watermarkPos)!==-1?cfg.watermarkPos:'bottom-right', watermarkOpacity:clamp(cfg.watermarkOpacity,0,100,50)/100,
      watermarkSize:clamp(cfg.watermarkSize,50,200,100)/100, watermarkColor:color(cfg.watermarkColor,'#FFFFFF')
    };
  }
  function normalizeCrop(crop,w,h) {
    var x = Math.min(w-1,Math.floor(clamp(crop&&crop.x,0,1,0)*w));
    var y = Math.min(h-1,Math.floor(clamp(crop&&crop.y,0,1,0)*h));
    var right = Math.min(w,Math.max(x+1,Math.ceil((clamp(crop&&crop.x,0,1,0)+clamp(crop&&crop.w,0,1,1))*w)));
    var bottom = Math.min(h,Math.max(y+1,Math.ceil((clamp(crop&&crop.y,0,1,0)+clamp(crop&&crop.h,0,1,1))*h)));
    return {x:x,y:y,w:right-x,h:bottom-y};
  }
  function aspect(id,cfg) {
    if(id === 'custom') return {ratio:cfg.canvasWidth/cfg.canvasHeight,width:cfg.canvasWidth,height:cfg.canvasHeight,exact:true};
    var list = SP.Presets && SP.Presets.ASPECT_RATIOS || [];
    var a = list.find(function(v){return v.id===id;});
    if(a) return a;
    var ratio = /^([1-9]\d*)[:x]([1-9]\d*)$/.exec(id);
    return ratio ? {ratio:+ratio[1]/+ratio[2],width:+ratio[1],height:+ratio[2],exact:ratio[0].indexOf('x')!==-1} : {};
  }
  // Layout is shared by preview, export, and annotation interaction. All returned
  // display rects use real output pixels, while cropRect uses original-image fractions.
  function layoutFromDims(srcW,srcH,raw,opts) {
    var cfg = normalize(raw), crop = normalizeCrop(opts && opts.crop,srcW,srcH);
    var fm = FRAME_METRICS[cfg.frame];
    var chromeScale = clamp(Math.min(crop.w,crop.h)/700,0.65,2.3,1);
    var m = {top:fm.top*chromeScale, side:fm.side*chromeScale, bottom:fm.bottom*chromeScale};
    var outerW = crop.w+m.side*2, outerH = crop.h+m.top+m.bottom;
    var logicalW = outerW+2*cfg.padding, logicalH = outerH+2*cfg.padding;
    var a = aspect(cfg.aspectRatio,cfg);
    if(a.exact) { logicalW = a.width; logicalH = a.height; }
    else if(a.ratio) {
      if(logicalW/logicalH<a.ratio) logicalW = Math.ceil(logicalH*a.ratio);
      else logicalH = Math.ceil(logicalW/a.ratio);
    }
    logicalW = Math.max(1,Math.ceil(logicalW)); logicalH = Math.max(1,Math.ceil(logicalH));
    var pad = Math.min(cfg.padding,Math.max(0,(Math.min(logicalW,logicalH)-1)/2));
    var availW = Math.max(1,logicalW-2*pad), availH = Math.max(1,logicalH-2*pad);
    var fit = Math.min(availW/outerW,availH/outerH,a.exact ? Infinity : 1)*cfg.contentScale;
    var fw = outerW*fit, fh = outerH*fit;
    var fx = pad+(availW-fw)*cfg.positionX, fy = pad+(availH-fh)*cfg.positionY;
    var safe = safeDims(logicalW,logicalH,opts&&opts.maxDimension), sx = safe.width/logicalW, sy = safe.height/logicalH;
    var shot = {x:(fx+m.side*fit)*sx,y:(fy+m.top*fit)*sy,width:crop.w*fit*sx,height:crop.h*fit*sy};
    return {width:safe.width,height:safe.height,scale:safe.scale,logicalWidth:logicalW,logicalHeight:logicalH,
      frameRect:{x:fx*sx,y:fy*sy,width:fw*sx,height:fh*sy}, screenshotRect:shot,
      cropRect:{x:crop.x/srcW,y:crop.y/srcH,w:crop.w/srcW,h:crop.h/srcH}, cropPixels:crop,
      frameHeaderH:m.top*fit*sy, innerW:fw*sx, innerH:fh*sy, frameUnit:chromeScale*fit*Math.min(sx,sy),
      radius:cfg.radius*fit*Math.min(sx,sy), sourceWidth:srcW, sourceHeight:srcH,
      safetyClamped: safe.width < logicalW || safe.height < logicalH };
  }
  function getLayout(source,cfg,opts) { var d=dims(source); return layoutFromDims(d.width,d.height,cfg,opts||{}); }
  function computeCanvasSize(w,h,cfg,opts) { return layoutFromDims(Math.max(1,Math.round(+w||1)),Math.max(1,Math.round(+h||1)),cfg,opts||{}); }
  function appendRounded(ctx,x,y,w,h,r) {
    var max = Math.max(0,Math.min(w,h)/2);
    function rad(v){return Math.min(max,Math.max(0,Number(v)||0));}
    var tl=rad(r&&typeof r==='object'?r.tl:r),tr=rad(r&&typeof r==='object'?r.tr:r),br=rad(r&&typeof r==='object'?r.br:r),bl=rad(r&&typeof r==='object'?r.bl:r);
    ctx.moveTo(x+tl,y);ctx.lineTo(x+w-tr,y);ctx.quadraticCurveTo(x+w,y,x+w,y+tr);
    ctx.lineTo(x+w,y+h-br);ctx.quadraticCurveTo(x+w,y+h,x+w-br,y+h);
    ctx.lineTo(x+bl,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-bl);
    ctx.lineTo(x,y+tl);ctx.quadraticCurveTo(x,y,x+tl,y);ctx.closePath();
  }
  function roundedRectPath(ctx,x,y,w,h,r) { ctx.beginPath(); appendRounded(ctx,x,y,w,h,r); }
  function fillRound(ctx,x,y,w,h,r,c) { if(w<=0||h<=0)return;ctx.fillStyle=c;roundedRectPath(ctx,x,y,w,h,r);ctx.fill(); }
  function fitText(ctx,t,w) {
    if (w<=0 || !t) return ''; if(ctx.measureText(t).width<=w) return t;
    if(ctx.measureText('…').width>w) return '';
    var chars=Array.from(t),lo=0,hi=chars.length;
    while(lo<hi){var m=Math.ceil((lo+hi)/2);if(ctx.measureText(chars.slice(0,m).join('')+'…').width<=w)lo=m;else hi=m-1;}
    return chars.slice(0,lo).join('')+'…';
  }
  function linearGradient(ctx,w,h,angle,stops) {
    var a=(angle-90)*Math.PI/180, dx=Math.cos(a),dy=Math.sin(a),len=Math.abs(w/2*dx)+Math.abs(h/2*dy);
    var g=ctx.createLinearGradient(w/2-len*dx,h/2-len*dy,w/2+len*dx,h/2+len*dy);
    stops.forEach(function(s){g.addColorStop(s.pos,s.color);});return g;
  }
  function noise() {
    if(noiseCanvas)return noiseCanvas;
    var c=newCanvas(128,128),ctx=c.getContext('2d'),im=ctx.createImageData(128,128),seed=0x5f3759df;
    for(var i=0;i<im.data.length;i+=4){seed=(Math.imul(seed,1664525)+1013904223)|0;var v=(seed>>>16)&255;im.data[i]=im.data[i+1]=im.data[i+2]=v;im.data[i+3]=255;}
    ctx.putImageData(im,0,0);noiseCanvas=c;return c;
  }
  function sampleSmart(source) {
    if(!source||typeof source!=='object')return ['#C7D2FE','#94A3B8'];
    if(smartColors.has(source))return smartColors.get(source);
    var result=['#C7D2FE','#94A3B8'];
    try {
      var c=newCanvas(24,24),ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(source,0,0,24,24);
      var p=ctx.getImageData(0,0,24,24).data, sum=[0,0,0],n=0;
      for(var y=0;y<24;y++)for(var x=0;x<24;x++) if(x<3||x>20||y<3||y>20){var i=(y*24+x)*4;if(p[i+3]>170){sum[0]+=p[i];sum[1]+=p[i+1];sum[2]+=p[i+2];n++;}}
      if(n){var mean=sum.map(function(v){return v/n;});function blend(t,m){return 'rgb('+mean.map(function(v){return Math.round(v*(1-t)+m*t);}).join(',')+')';}
        var bright=(mean[0]*0.2126+mean[1]*0.7152+mean[2]*0.0722)>140;
        result=bright?[blend(0.82,255),blend(0.27,105)]:[blend(0.22,180),blend(0.35,10)];}
    }catch(e){/* local decoder may not support read-back; safe fallback */}
    smartColors.set(source,result);return result;
  }
  function drawCover(ctx,im,w,h,overscan) {
    var d=dims(im),tw=w+overscan*2,th=h+overscan*2,s=Math.max(tw/d.width,th/d.height);
    var dw=d.width*s,dh=d.height*s;ctx.drawImage(im,(w-dw)/2,(h-dh)/2,dw,dh);
  }
  function lightColor(value) {
    if(typeof value!=='string'||!/^#[0-9a-f]{6}$/i.test(value))return false;
    return (parseInt(value.slice(1,3),16)*.2126+parseInt(value.slice(3,5),16)*.7152+parseInt(value.slice(5,7),16)*.0722)>165;
  }
  function patternTile(type,step,scale,ink){
    var c=newCanvas(step,step),p=c.getContext('2d');p.strokeStyle=p.fillStyle=ink;p.lineWidth=Math.max(.8,scale);
    if(type==='dots'){p.beginPath();p.arc(c.width/2,c.height/2,Math.max(.8,1.3*scale),0,Math.PI*2);p.fill();}
    else if(type==='grid'){p.beginPath();p.moveTo(.5,0);p.lineTo(.5,c.height);p.moveTo(0,.5);p.lineTo(c.width,.5);p.stroke();}
    else{p.beginPath();p.moveTo(0,0);p.lineTo(c.width,c.height);p.moveTo(-c.width,0);p.lineTo(0,c.height);p.moveTo(c.width,0);p.lineTo(c.width*2,c.height);p.stroke();}
    return c;
  }
  function drawBackground(ctx,w,h,cfg,source,opts,scale) {
    if(cfg.bgId==='transparent')return;
    var def=SP.Presets&&SP.Presets.GRADIENTS.find(function(p){return p.id===cfg.bgId;});
    if(cfg.bgId==='custom'){ctx.fillStyle=cfg.customColor;ctx.fillRect(0,0,w,h);}
    else if(cfg.bgId==='custom-gradient'||cfg.bgId==='smart'){
      var colors=cfg.bgId==='smart'?sampleSmart(source):[cfg.gradientStart,cfg.gradientEnd];
      ctx.fillStyle=linearGradient(ctx,w,h,cfg.gradientAngle,[{pos:0,color:colors[0]},{pos:1,color:colors[1]}]);ctx.fillRect(0,0,w,h);
    }else if(cfg.bgId==='image'){
      var entry=bgAssets.get(cfg.bgImageId),img=opts.backgroundImage||(entry&&entry.canvas);
      ctx.fillStyle=cfg.customColor;ctx.fillRect(0,0,w,h);
      if(img){ctx.save();var blur=cfg.bgImageBlur*scale;
        if(blur>0&&'filter' in ctx){ctx.filter='blur('+blur+'px)';drawCover(ctx,img,w,h,blur*3);}
        else if(blur>0){var factor=Math.max(2,Math.round(blur/2)),tiny=newCanvas(Math.max(1,w/factor),Math.max(1,h/factor)),tc=tiny.getContext('2d');tc.imageSmoothingQuality='high';drawCover(tc,img,tiny.width,tiny.height,0);ctx.imageSmoothingQuality='high';ctx.drawImage(tiny,0,0,w,h);tiny.width=tiny.height=1;}
        else drawCover(ctx,img,w,h,0);
        ctx.restore();if(cfg.bgImageDim){ctx.fillStyle='rgba(0,0,0,'+cfg.bgImageDim+')';ctx.fillRect(0,0,w,h);}}
    }else if(def&&def.type==='solid'){ctx.fillStyle=def.color;ctx.fillRect(0,0,w,h);}
    else if(def&&def.type==='radial'){
      ctx.fillStyle=def.base || def.stops[def.stops.length-1].color;ctx.fillRect(0,0,w,h);
      var meshes=def.meshes||[{x:0.15,y:0.15,r:0.8,color:def.stops[0].color},{x:0.85,y:0.8,r:0.75,color:def.stops[1].color}];
      meshes.forEach(function(m){var g=ctx.createRadialGradient(w*m.x,h*m.y,0,w*m.x,h*m.y,Math.max(w,h)*m.r);g.addColorStop(0,m.color);g.addColorStop(1,m.color+'00');ctx.fillStyle=g;ctx.fillRect(0,0,w,h);});
    }else {ctx.fillStyle=linearGradient(ctx,w,h,def&&def.angle||135,def&&def.stops||[{pos:0,color:cfg.gradientStart},{pos:1,color:cfg.gradientEnd}]);ctx.fillRect(0,0,w,h);}
    if(cfg.grain>0){ctx.save();ctx.globalAlpha=cfg.grain*0.0011;ctx.fillStyle=ctx.createPattern(noise(),'repeat');ctx.fillRect(0,0,w,h);ctx.restore();}
    if(cfg.pattern!=='none'&&cfg.patternOpacity>0){
      // Repeat a single tiny tile rather than drawing thousands of paths per
      // live preview; pick contrasting ink for pale and bright backdrops.
      var light=cfg.bgId==='custom'?lightColor(cfg.customColor):cfg.bgId==='custom-gradient'?lightColor(cfg.gradientStart)&&lightColor(cfg.gradientEnd):def&&def.type==='solid'?lightColor(def.color):def&&def.stops?def.stops.filter(function(s){return lightColor(s.color);}).length>def.stops.length/2:false;
      var tile=patternTile(cfg.pattern,Math.max(7,Math.round(24*scale)),scale,light?'#17243D':'#FFFFFF');
      ctx.save();ctx.globalAlpha=cfg.patternOpacity*.75;ctx.fillStyle=ctx.createPattern(tile,'repeat');ctx.fillRect(0,0,w,h);ctx.restore();
    }
  }
  function frameRadius(layout,cfg) { return /^phone/.test(cfg.frame)?Math.max(24*layout.frameUnit,layout.radius):/^tablet/.test(cfg.frame)?Math.max(18*layout.frameUnit,layout.radius):/^laptop/.test(cfg.frame)?Math.max(12*layout.frameUnit,layout.radius):layout.radius; }
  function drawShadow(ctx,l,cfg) {
    if(!cfg.shadow)return;
    var f=l.frameRect,r=frameRadius(l,cfg),scale=l.scale;
    ctx.save();
    // Cut away the shadow caster itself. This preserves input transparency in
    // the bare and bordered frame modes, including on transparent canvases.
    ctx.beginPath();ctx.rect(0,0,l.width,l.height);appendRounded(ctx,f.x,f.y,f.width,f.height,r);ctx.clip('evenodd');
    ctx.shadowColor='rgba(0,0,0,'+(cfg.shadow/100*0.7)+')';ctx.shadowBlur=cfg.shadowBlur*scale;ctx.shadowOffsetY=cfg.shadowOffset*scale;
    fillRound(ctx,f.x,f.y,f.width,f.height,r,'#000');ctx.restore();
  }
  function line(ctx,x1,y1,x2,y2){ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();}
  function drawChrome(ctx,l,cfg) {
    var f=l.frameRect,u=l.frameUnit,hh=l.frameHeaderH,r=frameRadius(l,cfg);
    if(cfg.frame==='none'||cfg.frame==='border')return;
    if(/^phone/.test(cfg.frame)){
      fillRound(ctx,f.x,f.y,f.width,f.height,r,cfg.frame==='phone-dark'?'#15171b':'#E9EDF2');
      var camW=Math.min(f.width*0.26,76*u),camH=8*u;
      fillRound(ctx,f.x+(f.width-camW)/2,f.y+14*u,camW,camH,camH/2,cfg.frame==='phone-dark'?'#454952':'#BBC3CC');
      var barW=Math.min(f.width*0.28,96*u),barH=4*u;
      fillRound(ctx,f.x+(f.width-barW)/2,f.y+f.height-12*u,barW,barH,barH/2,cfg.frame==='phone-dark'?'#CDD1D7':'#606671');
      return;
    }
    if(/^tablet|^laptop/.test(cfg.frame)){
      // Original, unbranded device shells. Chrome follows source aspect ratio,
      // so landscape and portrait screenshots stay intact instead of cropping.
      var darkDevice=/-dark$/.test(cfg.frame),isLaptop=/^laptop/.test(cfg.frame);
      var shell=darkDevice?'#242831':'#D7DCE4', edge=darkDevice?'#14171C':'#B8C1CC';
      fillRound(ctx,f.x,f.y,f.width,f.height,r,edge);
      var edgeInset=Math.min(u*2,f.width*.03,f.height*.03);
      fillRound(ctx,f.x+edgeInset,f.y+edgeInset,f.width-2*edgeInset,f.height-2*edgeInset,Math.max(1,r-edgeInset),shell);
      var camR=Math.min(3.2*u,hh*.24),camX=f.x+f.width/2,camY=f.y+hh*.47;
      ctx.beginPath();ctx.arc(camX,camY,camR,0,Math.PI*2);ctx.fillStyle=darkDevice?'#0B0F15':'#657181';ctx.fill();
      ctx.beginPath();ctx.arc(camX-.35*u,camY-.35*u,Math.max(.3,camR*.35),0,Math.PI*2);ctx.fillStyle='#7698B3';ctx.fill();
      if(isLaptop){
        var bottom=f.y+f.height,baseH=Math.min(28*u,Math.max(1,bottom-(l.screenshotRect.y+l.screenshotRect.height)-3*u));
        var baseY=bottom-baseH, grad=ctx.createLinearGradient(0,baseY,0,bottom);
        grad.addColorStop(0,darkDevice?'#535B68':'#F3F5F8');grad.addColorStop(.5,darkDevice?'#323944':'#C6CDD7');grad.addColorStop(1,darkDevice?'#1A1E25':'#9DA7B4');
        ctx.save();roundedRectPath(ctx,f.x,f.y,f.width,f.height,r);ctx.clip();ctx.fillStyle=grad;ctx.fillRect(f.x,baseY,f.width,baseH);
        var slotW=Math.min(f.width*.23,130*u),slotH=Math.min(baseH*.25,5*u);
        fillRound(ctx,f.x+(f.width-slotW)/2,baseY+baseH*.40,slotW,slotH,slotH/2,darkDevice?'#171B22':'#929DAB');ctx.restore();
      }else{
        var indicatorW=Math.min(f.width*.25,100*u);fillRound(ctx,f.x+(f.width-indicatorW)/2,f.y+f.height-10*u,indicatorW,3*u,1.5*u,darkDevice?'#77808C':'#96A1AE');
      }
      return;
    }
    ctx.save();roundedRectPath(ctx,f.x,f.y,f.width,f.height,r);ctx.clip();
    var dark=cfg.frame==='macos-dark';
    ctx.fillStyle=dark?'#292B30':cfg.frame==='windows'?'#E8EDF6':'#F0F1F3';ctx.fillRect(f.x,f.y,f.width,hh);
    ctx.fillStyle=dark?'rgba(255,255,255,.09)':'rgba(0,0,0,.09)';ctx.fillRect(f.x,f.y+hh-0.8*u,f.width,0.8*u);
    ctx.textBaseline='middle';ctx.font='500 '+13*u+'px '+FONT;ctx.textAlign='center';
    if(cfg.frame==='windows'){
      ctx.strokeStyle='#4B5563';ctx.lineWidth=Math.max(.5,u);var iy=f.y+hh/2;
      if(f.width>100*u){line(ctx,f.x+f.width-96*u,iy,f.x+f.width-85*u,iy);ctx.strokeRect(f.x+f.width-57*u,iy-5*u,10*u,10*u);line(ctx,f.x+f.width-25*u,iy-5*u,f.x+f.width-15*u,iy+5*u);line(ctx,f.x+f.width-25*u,iy+5*u,f.x+f.width-15*u,iy-5*u);}
      ctx.textAlign='left';ctx.fillStyle='#364152';ctx.fillText(fitText(ctx,cfg.frameTitle,Math.max(0,f.width-125*u)),f.x+14*u,iy);
    }else{
      for(var i=0;i<3;i++)if(f.width>(i*18+24)*u){ctx.beginPath();ctx.arc(f.x+(17+i*18)*u,f.y+hh/2,5.5*u,0,Math.PI*2);ctx.fillStyle=TRAFFIC[i];ctx.fill();}
      if(cfg.frame==='browser'&&f.width>130*u){var pillW=Math.min(f.width-100*u,f.width*0.6),pillH=26*u,pillX=Math.max(f.x+76*u,f.x+(f.width-pillW)/2);fillRound(ctx,pillX,f.y+(hh-pillH)/2,pillW,pillH,pillH/2,'#FFFFFF');ctx.fillStyle='#64748B';ctx.font='400 '+12*u+'px '+FONT;ctx.fillText(fitText(ctx,cfg.frameTitle||'Website',pillW-18*u),pillX+pillW/2,f.y+hh/2);}
      else {ctx.fillStyle=dark?'#C5C8D0':'#535964';ctx.fillText(fitText(ctx,cfg.frameTitle,Math.max(0,f.width-144*u)),f.x+f.width/2,f.y+hh/2);}
    }
    ctx.restore();
  }
  function frameBorder(ctx,l,cfg){
    if(cfg.frame==='none')return;
    var f=l.frameRect,r=frameRadius(l,cfg);ctx.save();ctx.lineWidth=Math.max(.5,(cfg.frame==='border'?4:1)*l.frameUnit);
    ctx.strokeStyle=cfg.frame==='border'?'rgba(255,255,255,.68)':/-dark$/.test(cfg.frame)?'rgba(255,255,255,.15)':'rgba(15,23,42,.13)';
    roundedRectPath(ctx,f.x+ctx.lineWidth/2,f.y+ctx.lineWidth/2,Math.max(.1,f.width-ctx.lineWidth),Math.max(.1,f.height-ctx.lineWidth),r);ctx.stroke();ctx.restore();
  }
  // Annotations share one coordinate system: original source pixels normalized to
  // [0,1]. All effects survive cropping, scaling and perspective composition.
  function annotationGeometry(screen,crop,srcW,srcH){
    var x=function(v){return screen.x+(clamp(v,0,1,0)*srcW-crop.x)*screen.width/crop.w;};
    var y=function(v){return screen.y+(clamp(v,0,1,0)*srcH-crop.y)*screen.height/crop.h;};
    return {x:x,y:y,scale:Math.min(screen.width/crop.w,screen.height/crop.h),rect:function(a){
      var x1=x(a.x1),y1=y(a.y1),x2=x(a.x2),y2=y(a.y2);
      return {x1:x1,y1:y1,x2:x2,y2:y2,x:Math.min(x1,x2),y:Math.min(y1,y2),w:Math.abs(x2-x1),h:Math.abs(y2-y1)};
    }};
  }
  function drawRedactions(ctx,annotations,g) {
    var redactions=annotations.filter(function(a){return a&&a.type==='redact';});
    if(!redactions.length)return;
    ctx.save();ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';ctx.fillStyle='#111111';
    redactions.forEach(function(a){
      var r=g.rect(a);
      // Round outward plus a whole pixel of safety. This also obscures the
      // antialiased edge of the downscaled source before magnification.
      ctx.fillRect(Math.floor(r.x)-1,Math.floor(r.y)-1,Math.ceil(r.x+r.w)-Math.floor(r.x)+2,Math.ceil(r.y+r.h)-Math.floor(r.y)+2);
    });
    ctx.restore();
  }
  // Multiple spotlights are an undimmed union, not cumulatively darkened holes.
  // Divide the image into y bands and paint the complement of their merged
  // horizontal spans. No destination-out on the image or giant mask bitmap.
  function drawSpotlights(ctx,annotations,g,screen){
    var marks=annotations.filter(function(a){return a&&a.type==='spotlight';});
    if(!marks.length)return;
    var dim=0, left=screen.x,right=left+screen.width,top=screen.y,bottom=top+screen.height, edges=[top,bottom],holes=[];
    marks.forEach(function(a){
      var r=g.rect(a),x1=Math.max(left,r.x),x2=Math.min(right,r.x+r.w),y1=Math.max(top,r.y),y2=Math.min(bottom,r.y+r.h);
      if(x2<=x1||y2<=y1)return;
      dim=Math.max(dim,clamp(a.dim,0,100,62)/100);holes.push({x1:x1,x2:x2,y1:y1,y2:y2});
      edges.push(y1,y2);
    });
    if(!holes.length||!dim)return;
    edges=Array.from(new Set(edges)).sort(function(a,b){return a-b;});
    ctx.save();ctx.fillStyle='rgba(0,0,0,'+dim+')';
    for(var i=1;i<edges.length;i++){
      var a=edges[i-1],b=edges[i];if(b<=a)continue;
      var spans=holes.filter(function(h){return h.y1<b&&h.y2>a;}).sort(function(a,b){return a.x1-b.x1;});
      var cursor=left;spans.forEach(function(h){if(h.x1>cursor)ctx.fillRect(cursor,a,h.x1-cursor,b-a);cursor=Math.max(cursor,h.x2);});
      if(cursor<right)ctx.fillRect(cursor,a,right-cursor,b-a);
    }ctx.restore();
  }
  function drawMagnifier(ctx,a,g,screen,sample){
    if(!sample)return;
    var r=g.rect(a);if(r.w<1||r.h<1)return;
    var cx=r.x+r.w/2,cy=r.y+r.h/2,zoom=clamp(a.zoom,1.5,4,2);
    // Sample only the already-redacted source raster, before other effects.
    // Sample coordinates remain correct for an offset or resized screenshot.
    var sx=(cx-screen.x-r.w/(2*zoom))*sample.width/screen.width;
    var sy=(cy-screen.y-r.h/(2*zoom))*sample.height/screen.height;
    var sw=Math.min(sample.width,r.w/zoom*sample.width/screen.width),sh=Math.min(sample.height,r.h/zoom*sample.height/screen.height);
    // Avoid sampling outside the cropped image; shift the source window.
    sx=Math.max(0,Math.min(sample.width-sw,sx));sy=Math.max(0,Math.min(sample.height-sh,sy));
    ctx.save();ctx.beginPath();ctx.ellipse(cx,cy,r.w/2,r.h/2,0,0,Math.PI*2);ctx.clip();
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
    // Clear inside the circular lens rather than letting opaque pixels bleed
    // through when a PNG lens samples transparent source pixels.
    ctx.clearRect(r.x,r.y,r.w,r.h);
    ctx.drawImage(sample,sx,sy,sw,sh,r.x,r.y,r.w,r.h);
    ctx.restore();
    ctx.save();ctx.strokeStyle=color(a.color,'#F43F5E');ctx.lineWidth=Math.max(1.5,clamp(a.width,1,100,5)*g.scale);
    ctx.beginPath();ctx.ellipse(cx,cy,r.w/2,r.h/2,0,0,Math.PI*2);ctx.stroke();ctx.restore();
  }
  function drawAnnotations(ctx,annotations,screen,crop,srcW,srcH,sample) {
    if(!Array.isArray(annotations)||!annotations.length)return;
    var g=annotationGeometry(screen,crop,srcW,srcH),pixelScale=g.scale;
    // Lens pixels come from the protected source; dim areas only once and keep
    // conventional marks crisp above effects. Redactions always win.
    annotations.filter(function(a){return a&&a.type==='magnify';}).forEach(function(a){drawMagnifier(ctx,a,g,screen,sample);});
    drawSpotlights(ctx,annotations,g,screen);
    annotations.filter(function(a){return a&&a.type!=='redact'&&a.type!=='spotlight'&&a.type!=='magnify';}).forEach(function(a){
      ctx.save();var r=g.rect(a),x1=r.x1,y1=r.y1,x2=r.x2,y2=r.y2,left=r.x,top=r.y,w=r.w,h=r.h;
      var stroke=color(a.color,'#F43F5E'),sw=Math.max(1,clamp(a.width,1,100,5)*pixelScale);
      ctx.strokeStyle=ctx.fillStyle=stroke;ctx.lineWidth=sw;ctx.lineCap='round';ctx.lineJoin='round';
      if(a.type==='highlight'){ctx.globalAlpha=.3;ctx.fillRect(left,top,w,h);ctx.globalAlpha=.85;ctx.lineWidth=Math.max(1,sw/2);ctx.strokeRect(left,top,w,h);}
      else if(a.type==='rect'){ctx.strokeRect(left,top,w,h);}
      else if(a.type==='arrow'){
        var angle=Math.atan2(y2-y1,x2-x1),head=Math.min(Math.hypot(x2-x1,y2-y1)*.45,Math.max(9,sw*4));
        line(ctx,x1,y1,x2,y2);ctx.beginPath();ctx.moveTo(x2,y2);ctx.lineTo(x2-head*Math.cos(angle-Math.PI/6),y2-head*Math.sin(angle-Math.PI/6));ctx.lineTo(x2-head*Math.cos(angle+Math.PI/6),y2-head*Math.sin(angle+Math.PI/6));ctx.closePath();ctx.fill();
      }else if(a.type==='pen'&&Array.isArray(a.points)&&a.points.length){ctx.beginPath();a.points.forEach(function(p,i){if(!p)return;var px=g.x(p.x),py=g.y(p.y);if(!i)ctx.moveTo(px,py);else ctx.lineTo(px,py);});ctx.stroke();}
      else if(a.type==='text'){
        var txt=text(a.text,300),size=Math.max(10,clamp(a.fontSize,10,160,Math.min(160,Math.max(18,clamp(a.width,1,100,5)*5)))*pixelScale);ctx.font='600 '+size+'px '+FONT;ctx.textBaseline='top';ctx.textAlign='left';
        var available=Math.max(0,screen.x+screen.width-x1);txt=fitText(ctx,txt,available);ctx.lineWidth=Math.max(1,size/10);ctx.strokeStyle='rgba(0,0,0,.72)';ctx.strokeText(txt,x1,y1);ctx.fillText(txt,x1,y1);
      }
      ctx.restore();
    });
    drawRedactions(ctx,annotations,g);
  }
  function requiresProtectedStage(annotations){
    return Array.isArray(annotations)&&annotations.some(function(a){return a&&(a.type==='redact'||a.type==='magnify');});
  }
  function drawProtectedPixels(source,crop,w,h,annotations,srcW,srcH){
    var stage=newCanvas(w,h),sc=stage.getContext('2d'),screen={x:0,y:0,width:stage.width,height:stage.height};
    if(!sc)throw new Error('Canvas unavailable. Try a smaller image.');
    sc.imageSmoothingEnabled=true;sc.imageSmoothingQuality='high';sc.drawImage(source,crop.x,crop.y,crop.w,crop.h,0,0,stage.width,stage.height);
    var sample=null;
    if(annotations.some(function(a){return a&&a.type==='magnify';})){
      // An independent, opaque-redacted sample prevents the lens from ever
      // fetching pixels from beneath a redaction, even when zoomed or moved.
      drawRedactions(sc,annotations,annotationGeometry(screen,crop,srcW,srcH));
      sample=newCanvas(stage.width,stage.height);var sampleCtx=sample.getContext('2d');
      if(!sampleCtx)throw new Error('Canvas unavailable. Try a smaller magnified image.');
      sampleCtx.drawImage(stage,0,0);
    }
    try{drawAnnotations(sc,annotations,screen,crop,srcW,srcH,sample);}
    finally{if(sample)sample.width=sample.height=1;}
    return stage;
  }
  function drawScreenshot(ctx,source,l,cfg,annotations){
    var s=l.screenshotRect,c=l.cropPixels,rr=l.radius;
    if(/^phone/.test(cfg.frame))rr=Math.max(l.frameUnit*15,rr*.7);
    else if(/^tablet/.test(cfg.frame))rr=Math.max(l.frameUnit*8,rr*.5);
    else if(/^laptop/.test(cfg.frame))rr=Math.max(l.frameUnit*3,Math.min(rr*.35,l.frameUnit*9));
    else if(l.frameHeaderH>0)rr={tl:0,tr:0,bl:rr,br:rr};
    ctx.save();roundedRectPath(ctx,s.x,s.y,s.width,s.height,rr);ctx.clip();ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
    // Precomposite effects before antialiased rounded clipping to prevent
    // partially-covered clip-edge pixels from showing under a redaction.
    if(requiresProtectedStage(annotations)){
      var stage=drawProtectedPixels(source,c,Math.ceil(s.width),Math.ceil(s.height),annotations,l.sourceWidth,l.sourceHeight);
      ctx.drawImage(stage,s.x,s.y,s.width,s.height);stage.width=stage.height=1;
    }else{ctx.drawImage(source,c.x,c.y,c.w,c.h,s.x,s.y,s.width,s.height);drawAnnotations(ctx,annotations,s,c,l.sourceWidth,l.sourceHeight);}
    ctx.restore();
  }
  function drawWatermark(ctx,l,cfg) {
    if(!cfg.watermarkText||!cfg.watermarkOpacity)return;
    var w=l.width,h=l.height,short=Math.min(w,h),size=clamp(short*.023*cfg.watermarkSize,9,50,16),margin=Math.min(short*.08,Math.max(7,short*.028));
    if(short<24)return;ctx.save();ctx.globalAlpha=cfg.watermarkOpacity;ctx.font='600 '+size+'px '+FONT;ctx.textBaseline='middle';ctx.textAlign='center';
    var px=size*.75,py=size*.42,txt=fitText(ctx,cfg.watermarkText,Math.max(0,w-2*(margin+px)));
    if(!txt){ctx.restore();return;}var pw=ctx.measureText(txt).width+px*2,ph=size+py*2;
    var x=cfg.watermarkPos.indexOf('right')!==-1?w-pw-margin:margin,y=cfg.watermarkPos.indexOf('bottom')!==-1?h-ph-margin:margin;
    fillRound(ctx,x,y,pw,ph,ph/2,'#101827');ctx.fillStyle=cfg.watermarkColor;ctx.fillText(txt,x+pw/2,y+ph/2);ctx.restore();
  }
  function renderBeautified(source,cfg,opts) {
    if(!source)throw new Error('No source image.');opts=opts||{};var c=normalize(cfg),l=getLayout(source,cfg,opts),canvas=newCanvas(l.width,l.height),ctx=canvas.getContext('2d');
    if(!ctx)throw new Error('Canvas unavailable. Try a smaller image.');
    drawBackground(ctx,l.width,l.height,c,source,opts,l.scale);drawShadow(ctx,l,c);drawChrome(ctx,l,c);drawScreenshot(ctx,source,l,c,opts.annotations);frameBorder(ctx,l,c);drawWatermark(ctx,l,c);return canvas;
  }
  function renderAnnotated(source,annotations,crop,opts){
    if(!source)throw new Error('No source image.');var d=dims(source),c=normalizeCrop(crop,d.width,d.height),sz=safeDims(c.w,c.h,opts&&opts.maxDimension);
    if(requiresProtectedStage(annotations))return drawProtectedPixels(source,c,sz.width,sz.height,annotations,d.width,d.height);
    var canvas=newCanvas(sz.width,sz.height),ctx=canvas.getContext('2d');
    if(!ctx)throw new Error('Canvas unavailable. Try a smaller image.');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(source,c.x,c.y,c.w,c.h,0,0,canvas.width,canvas.height);drawAnnotations(ctx,annotations,{x:0,y:0,width:canvas.width,height:canvas.height},c,d.width,d.height);return canvas;
  }
  // Shared backdrop implementation for the composition canvas: all existing
  // gradient, image, transparency, grain and texture settings are supported.
  function renderBackdrop(cfg,w,h,source,opts){
    opts=opts||{};
    var size=safeDims(Math.max(1,Number(w)||1),Math.max(1,Number(h)||1),opts.maxDimension);
    var canvas=newCanvas(size.width,size.height),ctx=canvas.getContext('2d');
    if(!ctx)throw new Error('Canvas unavailable. Try a smaller composition.');
    drawBackground(ctx,canvas.width,canvas.height,normalize(cfg),source,opts,size.scale);
    return canvas;
  }
  // Header-only dimensions for common raster formats: reject decompression bombs
  // before allocating decoded pixel memory. Full decode is still checked later.
  async function inspectImageDimensions(file) {
    var bytes=new Uint8Array(await file.slice(0,Math.min(file.size,2*1024*1024)).arrayBuffer());
    var v=new DataView(bytes.buffer), n=bytes.length;
    function str(i,t){if(i+t.length>n)return false;for(var j=0;j<t.length;j++)if(bytes[i+j]!==t.charCodeAt(j))return false;return true;}
    function result(w,h){return w>0&&h>0?{width:w,height:h}:null;}
    function le24(i){return bytes[i]|bytes[i+1]<<8|bytes[i+2]<<16;}
    if(n>=24&&bytes[0]===137&&str(1,'PNG')&&str(12,'IHDR'))return result(v.getUint32(16),v.getUint32(20));
    if(n>=10&&str(0,'GIF8'))return result(v.getUint16(6,true),v.getUint16(8,true));
    if(n>=26&&str(0,'BM')){var dib=v.getUint32(14,true);return dib===12?result(v.getUint16(18,true),v.getUint16(20,true)):result(Math.abs(v.getInt32(18,true)),Math.abs(v.getInt32(22,true)));}
    if(n>=12&&bytes[0]===255&&bytes[1]===216){
      var i=2;while(i<n-4){if(bytes[i]!==255){i++;continue;}while(i<n&&bytes[i]===255)i++;var m=bytes[i++];
        if(m===217||m===218)break;if(m===0||m===1||(m>=208&&m<=215))continue;if(i+2>n)break;
        var len=v.getUint16(i);if(len<2||i+len>n)break;
        if([192,193,194,195,197,198,199,201,202,203,205,206,207].indexOf(m)!==-1&&len>=7)return result(v.getUint16(i+5),v.getUint16(i+3));i+=len;
      }return null;
    }
    if(n>=30&&str(0,'RIFF')&&str(8,'WEBP')){
      if(str(12,'VP8X'))return result(le24(24)+1,le24(27)+1);
      if(str(12,'VP8 ')&&bytes[23]===157&&bytes[24]===1&&bytes[25]===42)return result(v.getUint16(26,true)&16383,v.getUint16(28,true)&16383);
      if(str(12,'VP8L')&&bytes[20]===47){var bits=v.getUint32(21,true);return result((bits&16383)+1,((bits>>>14)&16383)+1);}
    }
    // AVIF/HEIF: the ispe property stores spatial extents. Choose the largest
    // valid extent; there may be thumbnails and auxiliary images too.
    if(n>=24&&str(4,'ftyp')){var best=null;for(var k=4;k<=n-16;k++)if(str(k,'ispe')&&v.getUint32(k-4)>=20){var prop=result(v.getUint32(k+8),v.getUint32(k+12));if(prop&&(!best||prop.width*prop.height>best.width*best.height))best=prop;}return best;}
    // TIFF's first IFD (classic little/big endian) can disclose dimensions.
    if(n>=8&&(str(0,'II')||str(0,'MM'))){var little=str(0,'II');if(v.getUint16(2,little)===42){var off=v.getUint32(4,little);if(off+2>n)return null;var count=v.getUint16(off,little),w=0,h=0;for(var j=0;j<count&&off+2+(j+1)*12<=n;j++){var e=off+2+j*12,tag=v.getUint16(e,little),type=v.getUint16(e+2,little),num=v.getUint32(e+4,little);if((tag===256||tag===257)&&num===1){var val=type===3?v.getUint16(e+8,little):type===4?v.getUint32(e+8,little):0;if(tag===256)w=val;else h=val;}}return result(w,h);}}
    return null;
  }
  async function setBackgroundImage(file){
    if(!(file instanceof Blob)||!file.size)throw new Error('Choose a local image file.');
    if(file.size>128*1024*1024)throw new Error('Background exceeds the 128 MB limit.');
    var header=await inspectImageDimensions(file);
    if(!header)throw new Error('Choose a readable raster background: PNG, JPG, WebP, GIF, BMP or AVIF.');
    if(header.width*header.height>64000000)throw new Error('Background exceeds the 64 megapixel safety limit.');
    var im,url,canvas;
    try{if(global.createImageBitmap){try{im=await global.createImageBitmap(file);}catch(e){/* fallback */}}
      if(!im){url=URL.createObjectURL(file);im=await new Promise(function(resolve,reject){var i=new Image();i.onload=function(){resolve(i);};i.onerror=function(){reject(new Error('Could not decode background image.'));};i.src=url;});}
      var d=dims(im);if(d.width*d.height>64000000)throw new Error('Background exceeds the 64 megapixel safety limit.');var s=safeDims(d.width,d.height,1920);canvas=newCanvas(s.width,s.height);var ctx=canvas.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(im,0,0,s.width,s.height);
    }finally{if(im&&typeof im.close==='function')im.close();if(url)URL.revokeObjectURL(url);}
    var id='bg-'+Date.now().toString(36)+'-'+(++imageCounter);bgAssets.set(id,{canvas:canvas,file:file});
    var totalPixels=0;bgAssets.forEach(function(entry){totalPixels+=entry.canvas.width*entry.canvas.height;});
    while(bgAssets.size>1&&(bgAssets.size>BACKGROUND_LIMIT||totalPixels>BACKGROUND_PIXEL_BUDGET)){var oldest=bgAssets.keys().next().value,old=bgAssets.get(oldest);totalPixels-=old.canvas.width*old.canvas.height;old.canvas.width=old.canvas.height=1;bgAssets.delete(oldest);}return id;
  }
  SP.Renderer={computeCanvasSize:computeCanvasSize,getLayout:getLayout,renderBeautified:renderBeautified,renderAnnotated:renderAnnotated,renderBackdrop:renderBackdrop,roundedRectPath:roundedRectPath,setBackgroundImage:setBackgroundImage,inspectImageDimensions:inspectImageDimensions,getBackgroundFile:function(id){var e=bgAssets.get(id);return e?e.file:null;}};
})(window);
