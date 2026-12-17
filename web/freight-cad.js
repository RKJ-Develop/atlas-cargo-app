'use strict';
(() => {
 const U=window.AtlasContainerUI, cameras={admin:{angle:-53,zoom:1},customer:{angle:-53,zoom:1}}, cache=new WeakMap();
 const palette={available:['#a8d6cb','#719e97','#527d76'],priority:['#f3d996','#b89957','#89703c'],taken:['#829cb8','#4d6987','#39536f'],mine:['#4eafe4','#2475a6','#19557b'],blocked:['#8c96a3','#606b78','#47525f'],selected:['#ffd47c','#b98128','#92601c'],inspect:['#a7d4ff','#477fac','#335c83']};
 const radians=x=>x*Math.PI/180;
 const config=(scene)=>cameras[scene.dataset.fmScope]||cameras.customer;
 function projection(a,e){
  const ca=Math.cos(radians(a)),sa=Math.sin(radians(a)),se=Math.sin(radians(e)),ce=Math.cos(radians(e));
  return ([x,y,z])=>({u:x*ca-y*sa,v:(x*sa+y*ca)*se-z*ce,d:(x*sa+y*ca)*ce+z*se});
 }
 function inside(x,y,p){let yes=false;for(let i=0,j=p.length-1;i<p.length;j=i++){const a=p[i],b=p[j];if((a.y>y)!=(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)yes=!yes}return yes}
 function draw(scene){
  const canvas=scene.querySelector('.fm-cad-canvas');if(!canvas||scene.dataset.fmMode!=='3d')return;
  const ctx=canvas.getContext('2d');if(!ctx)return;
  const c=config(scene),w=Number(scene.dataset.fmWidth),len=Number(scene.dataset.fmLength),h=Number(scene.dataset.fmHeight),rows=Number(scene.dataset.fmRows),cols=Number(scene.dataset.fmCols);
  if(!w||!len||!h||!rows||!cols)return;
  const P=projection(c.angle,35),nearX=Math.sin(radians(c.angle))>0,nearY=Math.cos(radians(c.angle))>0;
  // Origin at geometric centre; all lengths use the real internal dimensions.
  const X=-w/2,Y=-len/2,dx=w/cols,dy=len/rows,wall=Math.min(12,w*.055),rail=Math.min(35,h*.16);
  const farX=nearX?X:X+w,farY=nearY?Y:Y+len;
  const outline=[];for(const x of [X-wall-55,X+w+wall+55])for(const y of [Y-wall-55,Y+len+wall+55])for(const z of [-17,h])outline.push(P([x,y,z]));
  const bounds={minU:Math.min(...outline.map(p=>p.u)),maxU:Math.max(...outline.map(p=>p.u)),minV:Math.min(...outline.map(p=>p.v)),maxV:Math.max(...outline.map(p=>p.v))};
  const margin=54,logicalW=Math.min(1500,Math.max(510,rows*39+cols*37)),scale=(logicalW-2*margin)/Math.max(1,bounds.maxU-bounds.minU);
  const logicalH=Math.max(310,Math.ceil((bounds.maxV-bounds.minV)*scale+margin*2)),dpr=Math.min(2,window.devicePixelRatio||1);
  canvas.width=Math.round(logicalW*dpr);canvas.height=Math.round(logicalH*dpr);
  const viewport=scene.querySelector('.fm-mapviewport'),fit=viewport?.clientWidth||logicalW;canvas.style.width=(Math.max(290,Math.min(logicalW,fit))*c.zoom)+'px';canvas.style.height='auto';ctx.setTransform(dpr,0,0,dpr,0,0);
  const pt=v=>{const q=P(v);return {x:margin+(q.u-bounds.minU)*scale,y:(logicalH-(bounds.maxV-bounds.minV)*scale)/2+(q.v-bounds.minV)*scale,d:q.d}};
  const hits=[],faces=[];
  function polygon(verts,fill,stroke='#486077',hit=null){const p=verts.map(pt);ctx.beginPath();p.forEach((q,i)=>i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y));ctx.closePath();if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=.85;ctx.stroke()}if(hit!==null)hits.push({p,cell:hit});return p}
  function line(a,b,color='#8ea4bc',width=1){const v=pt(a),q=pt(b);ctx.beginPath();ctx.moveTo(v.x,v.y);ctx.lineTo(q.x,q.y);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()}
  function textAt(v,value,color='#e5edf7',font='bold 11px system-ui'){const p=pt(v);ctx.font=font;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=color;ctx.fillText(value,p.x,p.y)}
  const quad=(x,y,z,a,b)=>[[x,y,z],[x+a,y,z],[x+a,y+b,z],[x,y+b,z]];
  function box(x,y,z,a,b,height,colors,hit=null,queue=faces){
   const low=quad(x,y,z,a,b),top=quad(x,y,z+height,a,b),[t,s1,s2]=colors;
   const push=(vs,fill)=>queue.push({verts:vs,fill,hit,depth:vs.reduce((q,v)=>q+P(v).d,0)/vs.length});
   const xi=nearX?[1,2]:[0,3],yi=nearY?[2,3]:[0,1];
   push([low[xi[0]],low[xi[1]],top[xi[1]],top[xi[0]]],s1);push([low[yi[0]],low[yi[1]],top[yi[1]],top[yi[0]]],s2);push(top,t);
  }
  const metal=['#8199b0','#40566e','#2f4258'];
  // Deck and far corrugated walls are drawn first as unobstructed CAD cutaway surfaces.
  const base=[];box(X-wall,Y-wall,-17,w+2*wall,len+2*wall,17,metal,null,base);base.sort((a,b)=>a.depth-b.depth).forEach(f=>polygon(f.verts,f.fill));
  function wallFace(axis,side){
   const isX=axis==='x',fixed=side,first=isX?Y:X,last=isX?Y+len:X+w;
   const V=(q,z)=>isX?[fixed,q,z]:[q,fixed,z];
   polygon([V(first,0),V(last,0),V(last,h),V(first,h)],isX?'#304c67':'#3d5973','#a3b5c9');
   for(let q=first+30;q<last;q+=34)line(V(q,5),V(q,h-5),'#57728d',1);
   line(V(first,h),V(last,h),'#bfd0de',3);line(V(first,0),V(last,0),'#91a6ba',2);
  }
  wallFace('x',farX);wallFace('y',farY);
  const buttons=[...scene.querySelectorAll('[data-cell]')];
  const labels=[];
  for(const b of buttons){
   const i=Number(b.dataset.cell),x=X+(i%cols)*dx,y=Y+Math.floor(i/cols)*dy,pressed=b.getAttribute('aria-pressed')==='true',state=b.dataset.state,inspected=b.dataset.inspect==='true',key=inspected?'inspect':pressed?'selected':b.dataset.zone==='plus'&&state==='available'?'priority':state,colors=palette[key]||palette.available;
   const occupied=['taken','mine'].includes(state),raise=occupied||pressed||inspected,edge=Math.min(4,dx*.08,dy*.08),height=occupied?Math.min(h*.28,dy*.65,dx*.75):raise?Math.min(15,h*.08):1;
   polygon(quad(x+edge,y+edge,1,dx-2*edge,dy-2*edge),colors[0],key==='blocked'?'#c4ced8':'#435c71',i);
   if(raise)box(x+edge,y+edge,1,dx-2*edge,dy-2*edge,height,colors,i);
   if(state==='blocked'){line([x+edge,y+edge,2],[x+dx-edge,y+dy-edge,2],'#d1dbe4');line([x+dx-edge,y+edge,2],[x+edge,y+dy-edge,2],'#d1dbe4')}
   labels.push({v:[x+dx/2,y+dy/2,raise?height+2:3],label:U.cell(i,cols),color:occupied||inspected?'#f5faff':'#1c3243'});
  }
  // Cargo is modeled as a geometry extrusion of its allocated floor footprint, not its physical measurements.
  faces.sort((a,b)=>a.depth-b.depth).forEach(f=>polygon(f.verts,f.fill,'#425a71',f.hit));
  labels.forEach(o=>textAt(o.v,o.label,o.color,logicalW>850?'bold 12px system-ui':'bold 10px system-ui'));
  // Near-side cutaway rails and corner fittings, preserving access to the floor.
  const nearSideX=nearX?X+w:X,nearSideY=nearY?Y+len:Y;
  line([nearSideX,Y,rail],[nearSideX,Y+len,rail],'#b8c6d5',3);
  line([X,nearSideY,rail],[X+w,nearSideY,rail],'#b8c6d5',3);
  for(const x of [X,X+w])for(const y of [Y,Y+len])line([x,y,0],[x,y,(x===farX||y===farY)?h:rail],'#d0d9e2',3);
  // CAD-style dimension guides and orientation labels on the near faces.
  const off=Math.min(60,w*.22),xOut=nearSideX+(nearX?off:-off),yOut=nearSideY+(nearY?off:-off);
  line([xOut,Y,0],[xOut,Y+len,0],'#d7b96d');line([xOut,Y,0],[nearSideX,Y,0],'#d7b96d');line([xOut,Y+len,0],[nearSideX,Y+len,0],'#d7b96d');
  textAt([xOut,0,-12],(len/100).toFixed(2)+' m','#ffe2a1','bold 12px system-ui');
  line([X,yOut,0],[X+w,yOut,0],'#d7b96d');line([X,yOut,0],[X,nearSideY,0],'#d7b96d');line([X+w,yOut,0],[X+w,nearSideY,0],'#d7b96d');
  textAt([0,yOut,-12],(w/100).toFixed(2)+' m','#ffe2a1','bold 12px system-ui');
  textAt([0,Y+len+off,Math.max(h*.09,25)],scene.dataset.fmLang==='es'?'PUERTAS':'DOORS','#d7e7f7','bold 11px system-ui');
  cache.set(canvas,{hits,logicalW,logicalH,buttons});
 }
 function mount(root){const scene=root?.querySelector('.fm-mapscene');if(!scene)return;const canvas=scene.querySelector('.fm-cad-canvas');if(!canvas)return;
  try{if(!canvas.getContext('2d'))return}catch{return}scene.dataset.cadReady='true';
  if(!canvas.dataset.bound){canvas.dataset.bound='1';canvas.addEventListener('click',e=>{const c=cache.get(canvas);if(!c)return;const r=canvas.getBoundingClientRect(),x=(e.clientX-r.left)*c.logicalW/r.width,y=(e.clientY-r.top)*c.logicalH/r.height,hit=[...c.hits].reverse().find(f=>inside(x,y,f.p));if(hit){const b=c.buttons.find(x=>Number(x.dataset.cell)===hit.cell);if(b&&!b.disabled)b.click()}})}
  draw(scene)
 }
 document.addEventListener('click',e=>{
  const b=e.target.closest?.('[data-fm-orbit],[data-fm-zoom],[data-fm-view]'),scene=b?.closest('.fm-mapscene');if(!scene)return;
  const c=config(scene);if(b.dataset.fmOrbit)c.angle+=Number(b.dataset.fmOrbit);if(b.dataset.fmZoom)c.zoom=Math.max(.75,Math.min(2,c.zoom+Number(b.dataset.fmZoom)));
  if(b.dataset.fmView==='top')return;draw(scene);if((b.dataset.fmOrbit||b.dataset.fmZoom)&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)scene.querySelector('.fm-cad-canvas')?.animate?.([{opacity:.82},{opacity:1}],{duration:150})
 });
 window.AtlasCAD={mount,draw,projection,inside};
})();
