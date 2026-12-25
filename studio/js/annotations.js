/**
 * SnapPress — editable, non-destructive, per-image annotations and crop.
 * All geometry is normalized to the original source image. Nothing rewrites it.
 */
(function (global, document) {
  'use strict';
  var SP = global.SP = global.SP || {};
  var tool='select',canvas,active,layout,overlay,ctx,draft,keyboardPoint,editDrag;
  var tools=['select','rect','arrow','text','redact','highlight','pen','crop','spotlight','magnify'];
  var names={rect:'Rectangle',arrow:'Arrow',text:'Text',redact:'Redaction',highlight:'Highlight',pen:'Pen',spotlight:'Spotlight',magnify:'Magnifier'};
  var histories=new WeakMap(),selections=new WeakMap(),MAX_HISTORY=40;
  var effectDefaults={spotlight:62,magnify:2};
  function byId(id){return document.getElementById(id);}
  function clone(value){return JSON.parse(JSON.stringify(value));}
  function clamp(n,lo,hi){return Math.max(lo,Math.min(hi,n));}
  function finite(n,fallback){return typeof n==='number'&&Number.isFinite(n)?n:fallback;}
  function getCurrent(){return SP.State.getActiveItem();}
  function enabled(){return !!getCurrent()&&SP.State.get().mode==='beautify'&&!SP.State.get().busy;}
  function history(item){
    if(!histories.has(item))histories.set(item,{past:[],future:[]});
    return histories.get(item);
  }
  function snapshot(item){return {annotations:clone(item.annotations||[]),crop:item.crop?clone(item.crop):null};}
  function saveHistory(item){
    var h=history(item);h.past.push(snapshot(item));h.future.length=0;
    if(h.past.length>MAX_HISTORY)h.past.shift();
  }
  function selectedIndex(item){
    var i=item&&selections.get(item);return Number.isInteger(i)&&i>=0&&i<(item.annotations||[]).length?i:-1;
  }
  function selected(item){var i=selectedIndex(item);return i>=0?item.annotations[i]:null;}
  function selectIndex(item,i){
    if(!item)return;
    if(i<0||i>=(item.annotations||[]).length)selections.delete(item);else selections.set(item,i);
  }
  function changed(item){
    item.editRevision=(item.editRevision||0)+1;
    if(SP.Batch&&SP.Batch.invalidateOutputs)SP.Batch.invalidateOutputs([item]);
    SP.State.notify({scope:'annotations',reason:'update',id:item.id});
    if(SP.UI&&SP.UI.renderPreview)SP.UI.renderPreview();
    sync();
  }
  function undo(){
    var item=getCurrent();if(!item||!enabled())return;
    var h=history(item);if(!h.past.length)return;
    cancel();selectIndex(item,-1);h.future.push(snapshot(item));Object.assign(item,h.past.pop());changed(item);
  }
  function redo(){
    var item=getCurrent();if(!item||!enabled())return;
    var h=history(item);if(!h.future.length)return;
    cancel();selectIndex(item,-1);h.past.push(snapshot(item));Object.assign(item,h.future.pop());changed(item);
  }
  function clearAll(){
    var item=getCurrent();if(!item||!enabled()||!(item.annotations||[]).length)return;
    cancel();saveHistory(item);item.annotations=[];selectIndex(item,-1);changed(item);
  }
  function resetCrop(){
    var item=getCurrent();if(!item||!enabled()||!item.crop)return;
    cancel();saveHistory(item);item.crop=null;changed(item);
  }
  function deleteSelected(){
    var item=getCurrent(),i=selectedIndex(item);
    if(!enabled()||tool!=='select'||i<0)return false;
    cancel();saveHistory(item);
    item.annotations=item.annotations.filter(function(_,j){return j!==i;});
    selectIndex(item,-1);changed(item);return true;
  }
  function updateSelected(patch){
    var item=getCurrent(),i=selectedIndex(item);
    if(!enabled()||tool!=='select'||i<0)return false;
    var before=item.annotations[i],after=Object.assign({},before,patch);
    if(JSON.stringify(before)===JSON.stringify(after))return false;
    saveHistory(item);item.annotations=item.annotations.slice();item.annotations[i]=after;changed(item);return true;
  }
  function setSelection(i){
    if(!enabled())return false;
    cancel();tool='select';selectIndex(getCurrent(),i);sync();return selectedIndex(getCurrent())!==-1;
  }
  function sync(){
    var item=getCurrent(),on=enabled();
    var mark=tool==='select'&&item?selected(item):null,type=mark?mark.type:tool;
    var root=byId('annotation-tools');
    if(root)root.querySelectorAll('[data-tool]').forEach(function(button){
      var pressed=button.dataset.tool===tool;
      button.setAttribute('aria-pressed',String(pressed));button.classList.toggle('is-active',pressed);button.disabled=!on;
    });
    var h=item&&history(item);
    [['annotation-undo',h&&h.past.length],['annotation-redo',h&&h.future.length],
      ['annotation-clear',item&&(item.annotations||[]).length],['annotation-reset-crop',item&&item.crop],
      ['annotation-delete',mark]].forEach(function(entry){var b=byId(entry[0]);if(b)b.disabled=!on||!entry[1];});
    var txt=byId('annotation-text'),color=byId('annotation-color'),width=byId('annotation-width'),effect=byId('annotation-effect'),effectLabel=byId('annotation-effect-label');
    if(txt){txt.disabled=!on||type!=='text';if(mark&&type==='text'&&document.activeElement!==txt)txt.value=mark.text||'';}
    if(color){color.disabled=!on||!['rect','arrow','pen','text','highlight','magnify'].includes(type);if(mark&&/^#[0-9a-f]{6}$/i.test(mark.color||'')&&document.activeElement!==color)color.value=mark.color;}
    if(width){
      width.disabled=!on||!['rect','arrow','pen','text','magnify'].includes(type);
      width.setAttribute('aria-label',type==='text'?'Text size':'Stroke width');
      if(mark&&document.activeElement!==width)width.value=type==='text'&&mark.fontSize?clamp(Math.round(mark.fontSize/5),1,100):clamp(finite(mark.width,5),1,100);
    }
    var isEffect=type==='magnify'||type==='spotlight';
    if(effect){
      effect.hidden=!isEffect;effect.disabled=!on||!isEffect;
      if(isEffect){
        var magnify=type==='magnify';
        effect.min=magnify?'1.5':'0';effect.max=magnify?'4':'100';effect.step=magnify?'.5':'1';
        effect.setAttribute('aria-label',magnify?'Magnification factor':'Spotlight dim percent');
        if(document.activeElement!==effect)effect.value=mark?finite(mark[magnify?'zoom':'dim'],effectDefaults[type]):effectDefaults[type];
      }
    }
    if(effectLabel){
      effectLabel.hidden=!isEffect;
      var labelText=effectLabel.querySelector&&effectLabel.querySelector('span');
      if(labelText)labelText.textContent=type==='magnify'?'Zoom ×':'Dim %';
      else if(!effectLabel.querySelector||!effectLabel.querySelector('input'))effectLabel.textContent=type==='magnify'?'Zoom ×':'Dim %';
    }
    var status=byId('annotation-selection');
    if(status)status.textContent=mark?names[mark.type]+' selected · '+(selectedIndex(item)+1)+' of '+item.annotations.length:'';
    if(canvas){
      canvas.style.cursor=on?(tool==='select'?(mark?'move':'default'):'crosshair'):'';
      canvas.style.touchAction=on?'none':'';
      canvas.tabIndex=on?0:-1;
      canvas.setAttribute('aria-label',on?(tool==='select'
        ?'Annotation editor. Enter cycles through marks; arrows move selected marks; Alt plus arrows resize; Delete removes; Escape deselects.'
        :'Screenshot annotation canvas. Arrow keys move cursor; Enter starts and finishes; Escape cancels.'):'Processed screenshot preview');
    }
    var note=byId('annotation-instructions');
    if(note)note.textContent=tool==='select'?(mark?'Drag to move; drag handles to resize. Arrow keys move, Alt + arrows resize, Delete removes.':'Click a mark to edit it, or press Enter with the canvas focused to cycle marks.')
      :tool==='text'?'Enter text, then click the screenshot to place it.'
      :tool==='redact'?'Draw an opaque black box over private information. Export to permanently flatten it.'
      :tool==='crop'?'Drag a rectangle to crop the source image. Reset crop restores the original.'
      :tool==='spotlight'?'Draw a clear focus area; the screenshot outside it is dimmed.'
      :tool==='magnify'?'Draw a lens to enlarge the detail underneath. Redacted pixels stay covered.'
      :'Drag on the screenshot to draw. Keyboard: focus preview, arrows move, Enter starts/finishes.';
    if(!on)cancel();else paint();
  }
  function choose(next){
    if(!tools.includes(next))return;
    cancel();tool=next;
    if(next!=='select')selectIndex(getCurrent(),-1);
    sync();
    if(tool==='text'){var t=byId('annotation-text');if(t)t.focus();}
  }
  function cropOf(item){return item&&item.crop?item.crop:{x:0,y:0,w:1,h:1};}
  function geometry(){
    if(!canvas||canvas.hidden||!active||active!==getCurrent()||!layout||!canvas.width||!canvas.height)return null;
    var sr=layout.screenshotRect||layout.imageRect;if(!sr)return null;
    var rect=canvas.getBoundingClientRect();if(!rect.width||!rect.height)return null;
    var sx=rect.width/canvas.width,sy=rect.height/canvas.height,w=(sr.width||sr.w)*sx,h=(sr.height||sr.h)*sy;
    if(!w||!h)return null;
    return {x:rect.left+sr.x*sx,y:rect.top+sr.y*sy,w:w,h:h,crop:layout.cropRect||cropOf(active)};
  }
  function toSource(e,constrain){
    var g=geometry();if(!g)return null;
    var x=(e.clientX-g.x)/g.w,y=(e.clientY-g.y)/g.h;
    if(!constrain&&(x<0||x>1||y<0||y>1))return null;
    return {x:g.crop.x+clamp(x,0,1)*g.crop.w,y:g.crop.y+clamp(y,0,1)*g.crop.h};
  }
  function toScreen(p,g){return{x:g.x+(p.x-g.crop.x)/g.crop.w*g.w,y:g.y+(p.y-g.crop.y)/g.crop.h*g.h};}
  function textSize(d){return clamp(finite(d.fontSize,Math.max(18,finite(d.width,5)*5)),10,160);}
  function bounds(d,item){
    var l=Math.min(finite(d.x1,0),finite(d.x2,d.x1||0)),r=Math.max(finite(d.x1,0),finite(d.x2,d.x1||0));
    var t=Math.min(finite(d.y1,0),finite(d.y2,d.y1||0)),b=Math.max(finite(d.y1,0),finite(d.y2,d.y1||0));
    if(d.type==='pen'&&Array.isArray(d.points)&&d.points.length){
      l=r=finite(d.points[0].x,0);t=b=finite(d.points[0].y,0);
      d.points.forEach(function(p){if(!p)return;l=Math.min(l,finite(p.x,l));r=Math.max(r,finite(p.x,r));t=Math.min(t,finite(p.y,t));b=Math.max(b,finite(p.y,b));});
    }
    if(d.type==='text'){
      var size=textSize(d);l=finite(d.x1,0);t=finite(d.y1,0);
      // Measure text against its source-pixel font for matching hit targets.
      var measured=String(d.text||'').length*size*.6;
      try{
        var c=canvas&&canvas.getContext('2d');
        if(c&&c.measureText&&c.save&&c.restore){
          c.save();c.font='600 '+size+'px "Avenir Next", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          var m=c.measureText(String(d.text||'')).width;if(Number.isFinite(m)&&m>0)measured=m;c.restore();
        }
      }catch(_){}
      r=Math.min(1,l+Math.max(size*.65,measured)/Math.max(1,item.width));
      b=Math.min(1,t+size*1.25/Math.max(1,item.height));
    }
    return {l:l,t:t,r:r,b:b};
  }
  function screenBounds(d,g){var b=bounds(d,active),a=toScreen({x:b.l,y:b.t},g),z=toScreen({x:b.r,y:b.b},g);return{x:a.x,y:a.y,w:z.x-a.x,h:z.y-a.y};}
  function handles(d){
    if(d.type==='arrow')return[{key:'start',x:d.x1,y:d.y1},{key:'end',x:d.x2,y:d.y2}];
    var b=bounds(d,active);
    if(d.type==='text')return[{key:'se',x:b.r,y:b.b}];
    return [{key:'nw',x:b.l,y:b.t},{key:'ne',x:b.r,y:b.t},{key:'sw',x:b.l,y:b.b},{key:'se',x:b.r,y:b.b}];
  }
  function segmentDistance(p,a,b){
    var dx=b.x-a.x,dy=b.y-a.y,denom=dx*dx+dy*dy,t=denom?clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/denom,0,1):0;
    return Math.hypot(p.x-a.x-dx*t,p.y-a.y-dy*t);
  }
  function strokePixels(d,g){return Math.max(1,finite(d.width,5)*g.w/(Math.max(1,active.width)*g.crop.w));}
  function hitTest(e){
    var g=geometry(),list=(active&&active.annotations)||[];
    if(!g)return -1;
    var p={x:e.clientX,y:e.clientY};
    // Redactions are always drawn last, so their hit targets are on top too.
    var order=[];for(var i=list.length-1;i>=0;i--)if(list[i].type==='redact')order.push(i);
    for(var j=list.length-1;j>=0;j--)if(list[j].type!=='redact')order.push(j);
    for(var k=0;k<order.length;k++){
      var idx=order[k],d=list[idx],b=screenBounds(d,g),tol=Math.max(7,strokePixels(d,g)/2+3);
      if(p.x<b.x-tol||p.x>b.x+b.w+tol||p.y<b.y-tol||p.y>b.y+b.h+tol)continue;
      if(d.type==='arrow'){
        if(segmentDistance(p,toScreen({x:d.x1,y:d.y1},g),toScreen({x:d.x2,y:d.y2},g))<=tol)return idx;
      }else if(d.type==='pen'&&d.points&&d.points.length>1){
        for(var n=1;n<d.points.length;n++)if(segmentDistance(p,toScreen(d.points[n-1],g),toScreen(d.points[n],g))<=tol)return idx;
      }else if(d.type==='magnify'){
        if(((p.x-b.x-b.w/2)/(b.w/2+tol))**2+((p.y-b.y-b.h/2)/(b.h/2+tol))**2<=1)return idx;
      }else return idx;
    }
    return -1;
  }
  function hitHandle(e,d){
    var g=geometry();if(!g||!d)return null;
    var list=handles(d),best=null,distance=11;
    list.forEach(function(h){var p=toScreen(h,g),dis=Math.hypot(e.clientX-p.x,e.clientY-p.y);if(dis<=distance){best=h.key;distance=dis;}});
    return best;
  }
  function translate(d,dx,dy,item){
    var b=bounds(d,item),a=clone(d);
    dx=clamp(dx,-b.l,1-b.r);dy=clamp(dy,-b.t,1-b.b);
    a.x1=clamp(finite(a.x1,b.l)+dx,0,1);a.x2=clamp(finite(a.x2,b.r)+dx,0,1);
    a.y1=clamp(finite(a.y1,b.t)+dy,0,1);a.y2=clamp(finite(a.y2,b.b)+dy,0,1);
    if(a.points)a.points=a.points.map(function(p){return{x:clamp(p.x+dx,0,1),y:clamp(p.y+dy,0,1)};});
    return a;
  }
  function resize(d,key,p,item){
    var a=clone(d),b=bounds(d,item);
    if(d.type==='arrow'){
      var end=key==='start'?'1':'2';
      a['x'+end]=clamp(p.x,0,1);a['y'+end]=clamp(p.y,0,1);return a;
    }
    if(d.type==='text'){
      var w=Math.max(1,(b.r-b.l)*item.width),h=Math.max(1,(b.b-b.t)*item.height),dx=(p.x-b.l)*item.width,dy=(p.y-b.t)*item.height;
      var factor=(dx*w+dy*h)/(w*w+h*h);
      a.fontSize=clamp(Math.round(textSize(d)*factor),10,160);a.width=clamp(Math.round(a.fontSize/5),1,100);return a;
    }
    var l=b.l,r=b.r,t=b.t,bot=b.b,mw=Math.min(r-l||1,2/item.width),mh=Math.min(bot-t||1,2/item.height);
    if(key.indexOf('w')!==-1)l=clamp(p.x,0,Math.max(0,r-mw));
    if(key.indexOf('e')!==-1)r=clamp(p.x,Math.min(1,l+mw),1);
    if(key.indexOf('n')!==-1)t=clamp(p.y,0,Math.max(0,bot-mh));
    if(key.indexOf('s')!==-1)bot=clamp(p.y,Math.min(1,t+mh),1);
    function x(v){return b.r>b.l?l+(v-b.l)/(b.r-b.l)*(r-l):(l+r)/2;}
    function y(v){return b.b>b.t?t+(v-b.t)/(b.b-b.t)*(bot-t):(t+bot)/2;}
    a.x1=clamp(x(finite(a.x1,b.l)),0,1);a.x2=clamp(x(finite(a.x2,b.r)),0,1);
    a.y1=clamp(y(finite(a.y1,b.t)),0,1);a.y2=clamp(y(finite(a.y2,b.b)),0,1);
    if(a.points)a.points=a.points.map(function(p){return{x:clamp(x(p.x),0,1),y:clamp(y(p.y),0,1)};});
    return a;
  }
  function newDraft(p){
    var color=byId('annotation-color'),width=byId('annotation-width'),text=byId('annotation-text'),effect=byId('annotation-effect');
    var d={type:tool,x1:p.x,y1:p.y,x2:p.x,y2:p.y,color:color?color.value:'#ff453a',
      width:clamp(Number(width&&width.value)||5,1,100),text:String(text&&text.value||'').slice(0,250),
      points:tool==='pen'?[{x:p.x,y:p.y}]:undefined};
    if(tool==='magnify')d.zoom=clamp(effect&&effect.value!==''?finite(Number(effect.value),effectDefaults.magnify):effectDefaults.magnify,1.5,4);
    if(tool==='spotlight')d.dim=clamp(effect&&effect.value!==''?finite(Number(effect.value),effectDefaults.spotlight):effectDefaults.spotlight,0,100);
    return d;
  }
  function setEnd(p){
    if(!draft||!p)return;
    draft.x2=p.x;draft.y2=p.y;
    if(draft.points&&draft.points.length<5000){
      var last=draft.points[draft.points.length-1];if(Math.hypot(p.x-last.x,p.y-last.y)>.0004)draft.points.push({x:p.x,y:p.y});
    }
  }
  function commit(){
    var item=getCurrent(),d=draft;
    if(!d||item!==active||!enabled()){cancel();return;}
    draft=null;hideOverlay();
    var dx=Math.abs(d.x2-d.x1),dy=Math.abs(d.y2-d.y1);
    if(d.type==='text'){
      if(!d.text.trim()){SP.UI.toast('Enter annotation text first.','warning');return;}
    }else if(['crop','rect','redact','highlight','spotlight','magnify'].includes(d.type)){
      if(dx<2/item.width||dy<2/item.height)return;
    }else if(Math.hypot(dx,dy)<.001&&(!d.points||d.points.length<2))return;
    if(d.type!=='crop'&&(item.annotations||[]).length>=500){SP.UI.toast('This image already has 500 marks. Undo or clear marks before adding more.','warning');return;}
    saveHistory(item);
    if(d.type==='crop'){item.crop={x:Math.min(d.x1,d.x2),y:Math.min(d.y1,d.y2),w:dx,h:dy};choose('select');}
    else item.annotations=(item.annotations||[]).concat(d);
    changed(item);
  }
  function beginEdit(e,p){
    var item=getCurrent(),mark=selected(item),handle=hitHandle(e,mark),i=handle?selectedIndex(item):hitTest(e);
    selectIndex(item,i);keyboardPoint=null;
    if(i<0){editDrag=null;sync();return false;}
    var original=clone(item.annotations[i]),origin=handle&&handles(original).find(function(h){return h.key===handle;});
    editDrag={index:i,before:original,preview:original,start:p,screenStart:{x:e.clientX,y:e.clientY},moved:false,handle:handle,origin:origin,pointerId:e.pointerId};
    sync();return true;
  }
  function moveEdit(e,p){
    if(!editDrag||!p||editDrag.pointerId!==e.pointerId)return;
    var d=editDrag;if(!d.moved&&Math.hypot(e.clientX-d.screenStart.x,e.clientY-d.screenStart.y)<2)return;
    d.moved=true;var dx=p.x-d.start.x,dy=p.y-d.start.y;
    d.preview=d.handle&&d.origin?resize(d.before,d.handle,{x:d.origin.x+dx,y:d.origin.y+dy},active):translate(d.before,dx,dy,active);
  }
  function commitEdit(){
    var item=getCurrent(),d=editDrag;editDrag=null;
    if(!d||!item||item!==active||!enabled())return;
    if(JSON.stringify(d.before)!==JSON.stringify(d.preview))updateSelected(d.preview);
    else paint();
  }
  function hideOverlay(){if(overlay)overlay.hidden=true;}
  function cancel(){draft=null;keyboardPoint=null;editDrag=null;hideOverlay();}
  function ensureOverlay(){
    if(overlay)return;
    overlay=document.createElement('canvas');overlay.id='annotation-draft-overlay';overlay.hidden=true;overlay.setAttribute('aria-hidden','true');
    Object.assign(overlay.style,{position:'fixed',left:'0',top:'0',width:'100vw',height:'100vh',zIndex:'20',pointerEvents:'none'});
    document.body.appendChild(overlay);ctx=overlay.getContext('2d');
  }
  function paintDraft(d,g,moving){
    var a=toScreen({x:d.x1,y:d.y1},g),b=toScreen({x:d.x2,y:d.y2},g),width=strokePixels(d,g),color=d.color||'#f43f5e';
    ctx.lineWidth=width;ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle=color;ctx.fillStyle=color;
    var x=Math.min(a.x,b.x),y=Math.min(a.y,b.y),w=Math.abs(b.x-a.x),h=Math.abs(b.y-a.y);
    if(d.type==='crop'||d.type==='spotlight'){
      if(!moving){
        ctx.fillStyle='rgba(0,0,0,'+(d.type==='crop'?.55:finite(d.dim,62)/100)+')';
        ctx.beginPath();ctx.rect(g.x,g.y,g.w,g.h);ctx.rect(x,y,w,h);ctx.fill('evenodd');
      }
      ctx.strokeStyle='white';ctx.lineWidth=2;ctx.setLineDash([6,4]);ctx.strokeRect(x,y,w,h);ctx.setLineDash([]);
    }else if(d.type==='rect')ctx.strokeRect(x,y,w,h);
    else if(d.type==='redact'){ctx.fillStyle='#111';ctx.fillRect(x,y,w,h);}
    else if(d.type==='highlight'){ctx.globalAlpha=.35;ctx.fillRect(x,y,w,h);ctx.globalAlpha=1;ctx.strokeRect(x,y,w,h);}
    else if(d.type==='magnify'){
      if(w<1||h<1)return;
      ctx.beginPath();ctx.ellipse(x+w/2,y+h/2,w/2,h/2,0,0,Math.PI*2);ctx.stroke();
      ctx.fillStyle='#fff';ctx.font='600 12px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(finite(d.zoom,2)+'×',x+w/2,y+h/2);
    }else if(d.type==='arrow'){
      var angle=Math.atan2(b.y-a.y,b.x-a.x),head=Math.max(8,width*3);
      ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.moveTo(b.x-head*Math.cos(angle-.52),b.y-head*Math.sin(angle-.52));ctx.lineTo(b.x,b.y);ctx.lineTo(b.x-head*Math.cos(angle+.52),b.y-head*Math.sin(angle+.52));ctx.stroke();
    }else if(d.type==='pen'&&d.points){
      ctx.beginPath();d.points.forEach(function(p,i){var q=toScreen(p,g);i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);});ctx.stroke();
    }else if(d.type==='text'){
      var size=Math.max(10,textSize(d)*g.h/(active.height*g.crop.h));ctx.font='600 '+size+'px system-ui';ctx.textAlign='left';ctx.textBaseline='top';
      ctx.strokeStyle='rgba(0,0,0,.75)';ctx.lineWidth=Math.max(1,size/10);ctx.strokeText(d.text||'',a.x,a.y);ctx.fillText(d.text||'',a.x,a.y);
    }
  }
  function paintHandle(p){
    ctx.fillStyle='#fff';ctx.strokeStyle='#2773ff';ctx.lineWidth=2;ctx.fillRect(p.x-4,p.y-4,8,8);ctx.strokeRect(p.x-4,p.y-4,8,8);
  }
  function paintSelection(mark,g){
    var b=screenBounds(mark,g);
    ctx.strokeStyle='rgba(255,255,255,.94)';ctx.lineWidth=3;ctx.setLineDash([5,4]);ctx.strokeRect(b.x,b.y,b.w,b.h);
    ctx.strokeStyle='#2773ff';ctx.lineWidth=1;ctx.strokeRect(b.x,b.y,b.w,b.h);ctx.setLineDash([]);
    handles(mark).forEach(function(h){paintHandle(toScreen(h,g));});
  }
  function paint(){
    var g=geometry(),mark=tool==='select'&&active&&selected(active),moving=editDrag&&editDrag.preview;
    if(!enabled()||(!draft&&!keyboardPoint&&!mark)||!g){hideOverlay();return;}
    ensureOverlay();overlay.hidden=false;
    var dpr=Math.min(2,global.devicePixelRatio||1),ow=Math.round(global.innerWidth*dpr),oh=Math.round(global.innerHeight*dpr);
    if(overlay.width!==ow||overlay.height!==oh){overlay.width=ow;overlay.height=oh;}
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,global.innerWidth,global.innerHeight);
    ctx.save();var viewport=byId('canvas-viewport'),view=viewport&&viewport.getBoundingClientRect();
    if(view){ctx.beginPath();ctx.rect(view.left,view.top,view.width,view.height);ctx.clip();}
    ctx.beginPath();ctx.rect(g.x,g.y,g.w,g.h);ctx.clip();
    if(draft)paintDraft(draft,g,false);
    if(mark){if(moving)paintDraft(moving,g,true);paintSelection(moving||mark,g);}
    if(keyboardPoint){
      var q=toScreen(keyboardPoint,g);ctx.strokeStyle='white';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(q.x-8,q.y);ctx.lineTo(q.x+8,q.y);ctx.moveTo(q.x,q.y-8);ctx.lineTo(q.x,q.y+8);ctx.stroke();
      ctx.strokeStyle='#111';ctx.lineWidth=1;ctx.stroke();
    }
    ctx.restore();
  }
  function onPreview(node,item,geometryInfo){
    if(item!==active)cancel();
    canvas=node;active=item;layout=geometryInfo;sync();
  }
  function handleKey(e){
    if(!active||!enabled())return;
    var key=e.key,mod=e.metaKey||e.ctrlKey;
    if(mod&&key.toLowerCase()==='z'){e.preventDefault();e.stopPropagation();e.shiftKey?redo():undo();return;}
    if(mod)return;
    if(['Delete','Backspace'].includes(key)){
      e.preventDefault();e.stopPropagation();if(tool==='select')deleteSelected();return;
    }
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Enter','Escape'].includes(key))return;
    e.preventDefault();e.stopPropagation();
    var item=getCurrent(),crop=geometry()&&geometry().crop||cropOf(item);
    if(key==='Escape'){cancel();if(tool==='select')selectIndex(item,-1);sync();return;}
    if(tool==='select'){
      if(key==='Enter'){
        var list=item.annotations||[];if(list.length){var i=selectedIndex(item);setSelection((i+1)%list.length);}return;
      }
      var mark=selected(item);if(!mark)return;
      // Fine nudge by 1% of visible crop, or 5% with Shift. Alt resizes.
      var step=e.shiftKey?.05:.01,dx=(key==='ArrowLeft'?-step:key==='ArrowRight'?step:0)*crop.w,dy=(key==='ArrowUp'?-step:key==='ArrowDown'?step:0)*crop.h;
      if(e.altKey){
        var b=bounds(mark,item),handle=mark.type==='arrow'?'end':'se',p={x:(handle==='end'?mark.x2:b.r)+dx,y:(handle==='end'?mark.y2:b.b)+dy};
        updateSelected(resize(mark,handle,{x:clamp(p.x,0,1),y:clamp(p.y,0,1)},item));
      }else updateSelected(translate(mark,dx,dy,item));
      return;
    }
    if(!keyboardPoint)keyboardPoint={x:crop.x+crop.w/2,y:crop.y+crop.h/2};
    var step=e.shiftKey?.05:.01;
    if(key==='ArrowLeft')keyboardPoint.x-=step*crop.w;if(key==='ArrowRight')keyboardPoint.x+=step*crop.w;
    if(key==='ArrowUp')keyboardPoint.y-=step*crop.h;if(key==='ArrowDown')keyboardPoint.y+=step*crop.h;
    keyboardPoint.x=clamp(keyboardPoint.x,crop.x,crop.x+crop.w);keyboardPoint.y=clamp(keyboardPoint.y,crop.y,crop.y+crop.h);
    if(key==='Enter'){
      if(draft){setEnd(keyboardPoint);commit();}
      else {draft=newDraft(keyboardPoint);if(tool==='text')commit();}
    }else if(draft)setEnd(keyboardPoint);
    paint();
  }
  function init(){
    canvas=byId('preview-canvas');if(!canvas)return;
    var toolbar=byId('annotation-tools');if(toolbar)toolbar.addEventListener('click',function(e){var b=e.target.closest('[data-tool]');if(b)choose(b.dataset.tool);});
    [['annotation-undo',undo],['annotation-redo',redo],['annotation-clear',clearAll],['annotation-reset-crop',resetCrop],['annotation-delete',deleteSelected]]
      .forEach(function(entry){var b=byId(entry[0]);if(b)b.addEventListener('click',entry[1]);});
    var color=byId('annotation-color'),width=byId('annotation-width'),text=byId('annotation-text'),effect=byId('annotation-effect');
    if(color)color.addEventListener('change',function(){updateSelected({color:color.value});});
    if(width)width.addEventListener('change',function(){
      var value=clamp(Number(width.value)||5,1,100),mark=selected(getCurrent());
      if(mark&&mark.type==='text')updateSelected({width:value,fontSize:clamp(value*5,10,160)});
      else updateSelected({width:value});
    });
    if(text)text.addEventListener('change',function(){if(selected(getCurrent())&&selected(getCurrent()).type==='text'&&text.value.trim())updateSelected({text:text.value.slice(0,250)});});
    if(effect)effect.addEventListener('change',function(){
      var mark=tool==='select'?selected(getCurrent()):null,type=mark?mark.type:tool;
      if(type==='magnify'){var z=clamp(Number(effect.value)||2,1.5,4);if(mark)updateSelected({zoom:z});else effectDefaults.magnify=z;}
      if(type==='spotlight'){var d=clamp(Number(effect.value)||0,0,100);if(mark)updateSelected({dim:d});else effectDefaults.spotlight=d;}
    });
    canvas.addEventListener('pointerdown',function(e){
      if(!enabled()||e.button!==0||!active||active!==getCurrent())return;
      var p=toSource(e,false);
      if(!p){if(tool==='select')setSelection(-1);return;}
      e.preventDefault();if(canvas.focus)canvas.focus();
      if(tool==='select'){
        if(beginEdit(e,p))canvas.setPointerCapture(e.pointerId);
        return;
      }
      draft=newDraft(p);keyboardPoint=null;
      if(tool==='text'){commit();return;}
      canvas.setPointerCapture(e.pointerId);paint();
    });
    canvas.addEventListener('pointermove',function(e){
      if(editDrag){moveEdit(e,toSource(e,true));paint();}
      else if(draft){setEnd(toSource(e,true));paint();}
    });
    canvas.addEventListener('pointerup',function(e){
      if(editDrag&&editDrag.pointerId===e.pointerId){moveEdit(e,toSource(e,true));commitEdit();}
      else if(draft){setEnd(toSource(e,true));commit();}
    });
    canvas.addEventListener('pointercancel',function(){cancel();paint();});
    canvas.addEventListener('lostpointercapture',function(){if(draft||editDrag){cancel();paint();}});
    canvas.addEventListener('keydown',handleKey);
    global.addEventListener('resize',paint);global.addEventListener('scroll',paint,true);
    SP.State.subscribe(sync);sync();
  }
  SP.Annotations={init:init,onPreview:onPreview,choose:choose,undo:undo,redo:redo,clear:clearAll,resetCrop:resetCrop,
    getTool:function(){return tool;},hasSelection:function(){return enabled()&&tool==='select'&&selectedIndex(getCurrent())>=0;},
    select:setSelection,deleteSelected:deleteSelected,getSelected:function(){return selected(getCurrent());}};
})(window,document);
