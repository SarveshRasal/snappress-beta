/* Live landing demonstration; actual studio renderer, only a packaged synthetic image. */
(function () {
  'use strict';
  var source=document.getElementById('demo-source'), canvas=document.getElementById('demo-canvas'), fallback=document.getElementById('preview-fallback');
  var controls=document.getElementById('demo-controls'), toggle=document.getElementById('demo-toggle'), caption=document.getElementById('demo-caption'), status=document.getElementById('demo-status');
  if(!source||!canvas||!fallback||!controls||!toggle||!caption||!status||!window.SP||!window.SP.Renderer||!window.SP.Renderer.renderBeautified)return;
  var styles=['aurora','ocean','sunset','midnight'], current='aurora', view='styled', ready=false;
  var labels={aurora:'Aurora',ocean:'Ocean',sunset:'Sunset',midnight:'Midnight'};
  var styleButtons=Array.from(controls.querySelectorAll('[data-style]')), viewButtons=Array.from(toggle.querySelectorAll('[data-view]'));
  function updateButtons(){
    styleButtons.forEach(function(button){button.setAttribute('aria-pressed',String(button.dataset.style===current));});
    viewButtons.forEach(function(button){button.setAttribute('aria-pressed',String(button.dataset.view===view));});
  }
  function render(nextView,nextStyle){
    if(!source.naturalWidth||!source.naturalHeight)return false;
    try{
      var cfg={bgId:nextStyle,aspectRatio:'custom',canvasWidth:1280,canvasHeight:800,frame:'macos-dark',frameTitle:'Sample workspace',padding:78,radius:14,shadow:46,shadowBlur:55,shadowOffset:19,grain:0};
      var result=nextView==='original'?source:window.SP.Renderer.renderBeautified(source,cfg,{maxDimension:1280});
      var ctx=canvas.getContext('2d');if(!ctx)return false;
      var sw=result.naturalWidth||result.width,sh=result.naturalHeight||result.height;
      if(sw!==1280||sh!==800)throw new Error('Unexpected preview dimensions');
      ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
      // The artboard and packaged source are exactly the configured size; never reset
      // or clear the previous successful preview before attempting a new frame.
      ctx.drawImage(result,0,0,canvas.width,canvas.height);
      view=nextView;current=nextStyle;updateButtons();
      var message=view==='styled'?'Styled sample dashboard with '+labels[current]+' background and window frame.':'Original sample dashboard without SnapPress styling.';
      canvas.setAttribute('aria-label',message);status.textContent=message;
      fallback.hidden=true;canvas.hidden=false;toggle.hidden=false;controls.hidden=false;
      caption.textContent='Live preview rendered with SnapPress from a packaged synthetic dashboard. No uploads.';
      ready=true;return true;
    }catch(error){
      if(ready)status.textContent='The requested preview could not be rendered. The previous preview is still available.';
      return false;
    }
  }
  function init(){ if(ready)return;render('styled','aurora'); }
  styleButtons.forEach(function(button){button.addEventListener('click',function(){var style=button.dataset.style;if(styles.indexOf(style)>=0)render('styled',style);});});
  viewButtons.forEach(function(button){button.addEventListener('click',function(){var mode=button.dataset.view;if(mode==='styled'||mode==='original')render(mode,current);});});
  if(source.complete&&source.naturalWidth)init();else source.addEventListener('load',init,{once:true});
})();
