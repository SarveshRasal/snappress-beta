(function (global) {
  'use strict';

  var SP = global.SP = global.SP || {};

  var GRADIENTS = [
    {
      id: 'sonoma',
      name: 'Sonoma',
      type: 'linear',
      angle: 135,
      stops: [
        { pos: 0, color: '#FF6B6B' },
        { pos: 0.48, color: '#C84B9E' },
        { pos: 1, color: '#4A47A3' }
      ],
      css: 'linear-gradient(135deg, #FF6B6B 0%, #C84B9E 48%, #4A47A3 100%)'
    },
    {
      id: 'aurora',
      name: 'Aurora',
      type: 'linear',
      angle: 135,
      stops: [
        { pos: 0, color: '#06B6D4' },
        { pos: 0.5, color: '#6366F1' },
        { pos: 1, color: '#A855F7' }
      ],
      css: 'linear-gradient(135deg, #06B6D4 0%, #6366F1 50%, #A855F7 100%)'
    },
    {
      id: 'sunset',
      name: 'Sunset',
      type: 'linear',
      angle: 135,
      stops: [
        { pos: 0, color: '#FDBA74' },
        { pos: 0.45, color: '#FB7185' },
        { pos: 1, color: '#7C3AED' }
      ],
      css: 'linear-gradient(135deg, #FDBA74 0%, #FB7185 45%, #7C3AED 100%)'
    },
    {
      id: 'ocean',
      name: 'Ocean',
      type: 'linear',
      angle: 135,
      stops: [
        { pos: 0, color: '#38BDF8' },
        { pos: 0.5, color: '#2563EB' },
        { pos: 1, color: '#0F172A' }
      ],
      css: 'linear-gradient(135deg, #38BDF8 0%, #2563EB 50%, #0F172A 100%)'
    },
    {
      id: 'sequoia',
      name: 'Sequoia',
      type: 'linear',
      angle: 145,
      stops: [
        { pos: 0, color: '#10B981' },
        { pos: 0.55, color: '#0F766E' },
        { pos: 1, color: '#1E293B' }
      ],
      css: 'linear-gradient(145deg, #10B981 0%, #0F766E 55%, #1E293B 100%)'
    },
    {
      id: 'cotton-candy',
      name: 'Cotton Candy',
      type: 'linear',
      angle: 135,
      stops: [
        { pos: 0, color: '#F9A8D4' },
        { pos: 0.5, color: '#C4B5FD' },
        { pos: 1, color: '#7DD3FC' }
      ],
      css: 'linear-gradient(135deg, #F9A8D4 0%, #C4B5FD 50%, #7DD3FC 100%)'
    },
    {
      id: 'lavender-mist',
      name: 'Lavender Mist',
      type: 'linear',
      angle: 135,
      stops: [
        { pos: 0, color: '#E0E7FF' },
        { pos: 0.5, color: '#DDD6FE' },
        { pos: 1, color: '#FCE7F3' }
      ],
      css: 'linear-gradient(135deg, #E0E7FF 0%, #DDD6FE 50%, #FCE7F3 100%)'
    },
    {
      id: 'emerald',
      name: 'Emerald',
      type: 'linear',
      angle: 135,
      stops: [
        { pos: 0, color: '#6EE7B7' },
        { pos: 0.5, color: '#10B981' },
        { pos: 1, color: '#047857' }
      ],
      css: 'linear-gradient(135deg, #6EE7B7 0%, #10B981 50%, #047857 100%)'
    },
    {
      id: 'amber-glow',
      name: 'Amber Glow',
      type: 'linear',
      angle: 135,
      stops: [
        { pos: 0, color: '#FDE047' },
        { pos: 0.45, color: '#F97316' },
        { pos: 1, color: '#BE123C' }
      ],
      css: 'linear-gradient(135deg, #FDE047 0%, #F97316 45%, #BE123C 100%)'
    },
    {
      id: 'midnight',
      name: 'Midnight',
      type: 'linear',
      angle: 145,
      stops: [
        { pos: 0, color: '#0F172A' },
        { pos: 0.5, color: '#1E1B4B' },
        { pos: 1, color: '#312E81' }
      ],
      css: 'linear-gradient(145deg, #0F172A 0%, #1E1B4B 50%, #312E81 100%)'
    },
    {
      id: 'mesh-neon',
      name: 'Neon Mesh',
      type: 'radial',
      stops: [
        { pos: 0, color: '#F43F5E' },
        { pos: 0.5, color: '#8B5CF6' },
        { pos: 1, color: '#0F172A' }
      ],
      css: 'radial-gradient(at 15% 20%, #F43F5E 0%, transparent 55%), radial-gradient(at 85% 15%, #06B6D4 0%, transparent 50%), radial-gradient(at 70% 85%, #8B5CF6 0%, transparent 55%), #0F172A'
    },
    {
      id: 'mesh-warm',
      name: 'Warm Mesh',
      type: 'radial',
      stops: [
        { pos: 0, color: '#FDE68A' },
        { pos: 0.5, color: '#FB7185' },
        { pos: 1, color: '#F97316' }
      ],
      css: 'radial-gradient(at 20% 20%, #FDE68A 0%, transparent 55%), radial-gradient(at 80% 25%, #FDA4AF 0%, transparent 55%), radial-gradient(at 50% 90%, #F97316 0%, transparent 60%), #FFF1F2'
    },
    {
      id: 'solid-white',
      name: 'Pure White',
      type: 'solid',
      color: '#FFFFFF',
      css: '#FFFFFF'
    },
    {
      id: 'solid-slate',
      name: 'Slate',
      type: 'solid',
      color: '#64748B',
      css: '#64748B'
    },
    {
      id: 'solid-charcoal',
      name: 'Charcoal',
      type: 'solid',
      color: '#18181B',
      css: '#18181B'
    },
    {
      id: 'transparent',
      name: 'Transparent',
      type: 'transparent',
      color: 'transparent',
      css: 'repeating-conic-gradient(#CBD5E1 0% 25%, #FFFFFF 0% 50%) 50% / 14px 14px'
    }
  ];

  // Additional editorial and neutral palettes are deliberately grouped by mood.
  function palette(id,name,angle,colors) {
    var stops=colors.map(function(c,i){return {pos:i/(colors.length-1),color:c};});
    return {id:id,name:name,type:'linear',angle:angle,stops:stops,css:'linear-gradient('+angle+'deg, '+colors.join(', ')+')'};
  }
  function solid(id,name,color){return {id:id,name:name,type:'solid',color:color,css:color};}
  // Keep transparent last, and retain all legacy preset IDs.
  var transparent=GRADIENTS.pop();
  GRADIENTS.push(
    palette('paper','Paper',135,['#FDFBF6','#E9E4D8']),
    palette('glacier','Glacier',135,['#D7EDF4','#94B8D9','#B3A7EC']),
    palette('rosewood','Rosewood',140,['#F8D3B9','#C07281','#532D49']),
    palette('terracotta','Terracotta',125,['#F5D9B7','#CC795B','#82443C']),
    palette('moss','Moss',145,['#DDE7C8','#91A67A','#234C3D']),
    palette('cerulean','Cerulean',125,['#B8F3F8','#4AA8D9','#2A397C']),
    palette('ink','Ink',145,['#181B26','#363D56','#111827']),
    palette('periwinkle','Periwinkle',135,['#E7E9FA','#A7B3F2','#6979C8']),
    palette('peach','Peach',125,['#FFF1D9','#FFB49E','#F68591']),
    palette('mono','Graphite',145,['#DDE1E8','#8C94A2','#414956']),
    solid('solid-cream','Cream','#F6F2E9'), solid('solid-sand','Sand','#D8C6AD'),
    solid('solid-cloud','Cloud','#E8ECF3'), solid('solid-navy','Navy','#17243D'),
    solid('solid-sage','Sage','#B4C5B4'), solid('solid-pink','Blush','#F2C7CD'),
    transparent
  );
  GRADIENTS.forEach(function(g){
    if(g.id==='mesh-neon'){g.base='#0F172A';g.meshes=[{x:.15,y:.20,r:.55,color:'#F43F5E'},{x:.85,y:.15,r:.50,color:'#06B6D4'},{x:.70,y:.85,r:.55,color:'#8B5CF6'}];}
    if(g.id==='mesh-warm'){g.base='#FFF1F2';g.meshes=[{x:.20,y:.20,r:.55,color:'#FDE68A'},{x:.80,y:.25,r:.55,color:'#FDA4AF'},{x:.50,y:.90,r:.60,color:'#F97316'}];}
  });

  var ASPECT_RATIOS = [
    {id:'auto',label:'Auto',ratio:null},
    {id:'1:1',label:'1:1',ratio:1},
    {id:'4:5',label:'4:5',ratio:4/5},
    {id:'16:9',label:'16:9',ratio:16/9},
    {id:'16:10',label:'16:10',ratio:16/10},
    {id:'9:16',label:'9:16',ratio:9/16},
    {id:'3:2',label:'3:2',ratio:3/2},
    {id:'2:3',label:'2:3',ratio:2/3},
    {id:'4:3',label:'4:3',ratio:4/3},
    {id:'x-post',label:'X Post',ratio:1200/675,width:1200,height:675,exact:true,badge:'1200×675'},
    {id:'linkedin',label:'LinkedIn',ratio:1200/627,width:1200,height:627,exact:true,badge:'1200×627'},
    {id:'og',label:'OG Image',ratio:1200/630,width:1200,height:630,exact:true,badge:'1200×630'},
    {id:'instagram',label:'Feed post',ratio:1080/1350,width:1080,height:1350,exact:true,badge:'1080×1350'},
    {id:'story',label:'Story',ratio:1080/1920,width:1080,height:1920,exact:true,badge:'1080×1920'},
    {id:'youtube',label:'YouTube',ratio:1280/720,width:1280,height:720,exact:true,badge:'1280×720'},
    {id:'custom',label:'Custom',ratio:null,exact:true}
  ];

  var FRAMES = [
    {id:'none',label:'None',barHeight:0,previewClass:''},
    {id:'macos-dark',label:'Dark window',barHeight:36,previewClass:'frame-card-preview--dark'},
    {id:'macos-light',label:'Light window',barHeight:36,previewClass:'frame-card-preview--light'},
    {id:'browser',label:'Browser',barHeight:42,previewClass:'frame-card-preview--browser'},
    {id:'border',label:'Hairline',barHeight:0,previewClass:'frame-card-preview--border'},
    {id:'windows',label:'Windows',barHeight:36,previewClass:'frame-card-preview--windows'},
    {id:'phone-dark',label:'Dark device',barHeight:38,previewClass:'frame-card-preview--phone-dark'},
    {id:'phone-light',label:'Light device',barHeight:38,previewClass:'frame-card-preview--phone-light'},
    {id:'tablet-dark',label:'Dark tablet',barHeight:23,previewClass:'frame-card-preview--tablet-dark'},
    {id:'tablet-light',label:'Light tablet',barHeight:23,previewClass:'frame-card-preview--tablet-light'},
    {id:'laptop-dark',label:'Dark laptop',barHeight:19,previewClass:'frame-card-preview--laptop-dark'},
    {id:'laptop-light',label:'Light laptop',barHeight:19,previewClass:'frame-card-preview--laptop-light'}
  ];

  var STYLE_PRESETS = [
    {id:'default',name:'Default',description:'Cool aurora with a dark window',values:{bgId:'aurora',grain:12,frame:'macos-dark',padding:64,radius:16,shadow:36}},
    {id:'clean-light',name:'Clean Light',description:'Quiet white surface with a light window',values:{bgId:'solid-white',grain:0,frame:'macos-light',padding:48,radius:12,shadow:22,shadowBlur:24,shadowOffset:8}},
    {id:'midnight',name:'Midnight',description:'Deep indigo and fine glass border',values:{bgId:'midnight',grain:18,frame:'border',padding:72,radius:18,shadow:48,shadowBlur:56,shadowOffset:16,aspectRatio:'16:9'}},
    {id:'sunset',name:'Sunset',description:'Warm coral and violet',values:{bgId:'sunset',grain:10,frame:'macos-dark',padding:64,radius:20,shadow:40}},
    {id:'editorial',name:'Editorial',description:'Warm paper, minimal edges and generous breathing room',values:{bgId:'paper',grain:32,frame:'none',padding:92,radius:8,shadow:18,shadowBlur:36,shadowOffset:6}},
    {id:'terminal',name:'Terminal',description:'Dark ink with delicate dots',values:{bgId:'ink',pattern:'dots',patternOpacity:16,grain:0,frame:'macos-dark',padding:84,radius:10,shadow:58,shadowBlur:66,shadowOffset:24}},
    {id:'soft-pastel',name:'Soft Pastel',description:'Airy glacier tones and rounded card',values:{bgId:'glacier',frame:'none',padding:80,radius:28,shadow:26,shadowBlur:48,shadowOffset:14}},
    {id:'portfolio',name:'Portfolio',description:'Muted moss for polished product showcases',values:{bgId:'moss',frame:'browser',padding:72,radius:18,shadow:44,shadowBlur:56,shadowOffset:20,aspectRatio:'3:2'}},
    {id:'social-card',name:'Social Card',description:'Wide, exact-size social preview',values:{bgId:'rosewood',frame:'macos-light',padding:50,radius:16,shadow:42,aspectRatio:'x-post'}},
    {id:'device-shot',name:'Device Shot',description:'Minimal phone frame on a deep neutral',values:{bgId:'solid-navy',frame:'phone-dark',padding:60,radius:28,shadow:40,shadowBlur:65,shadowOffset:18,aspectRatio:'9:16'}},
    {id:'cutout',name:'Cutout',description:'Transparent, rounded free-floating capture',values:{bgId:'transparent',grain:0,frame:'none',padding:20,radius:16,shadow:0}}
  ];

  function findById(list, id) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return list[0];
  }

  SP.Presets = {
    GRADIENTS: GRADIENTS,
    ASPECT_RATIOS: ASPECT_RATIOS,
    FRAMES: FRAMES,
    STYLE_PRESETS: STYLE_PRESETS,
    getGradient: function (id) { return findById(GRADIENTS, id); },
    getAspectRatio: function (id) { return findById(ASPECT_RATIOS, id); },
    getFrame: function (id) { return findById(FRAMES, id); },
    getStylePreset: function (id) { return findById(STYLE_PRESETS, id); }
  };
})(window);
