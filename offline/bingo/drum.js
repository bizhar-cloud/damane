/* A projected 3-D wire cage. Rotate its meridians about the physical axle,
   depth-sort the wires and balls, then roll the actual draw toward the viewer. */
(() => {
  'use strict';
  const stage=document.querySelector('.stage'), canvas=document.getElementById('drumCanvas');
  const ctx=canvas.getContext('2d'), face=document.getElementById('drawNumber');
  const tau=Math.PI*2, cageRadius=61, segments=[];
  const seats=[[-32,15,-8],[-12,7,-17],[9,10,-22],[28,13,-9],
    [-24,31,3],[0,30,-4],[24,32,4],[-11,40,13],[12,43,10]];
  const colours=['#118378','#bd3639','#df9f48','#6269b5'];
  let pool=[],poolKey='';
  function fillCage(max,drawn){
    const key=max+':'+drawn.join(',');
    if(key===poolKey)return;
    poolKey=key;
    const used=new Set(drawn);pool=[];
    for(let n=1;n<=max;n++)if(!used.has(n))pool.push(n);
    // Visual order only. The game engine supplies the authoritative draw separately.
    for(let i=pool.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [pool[i],pool[j]]=[pool[j],pool[i]];
    }
  }
  function point(latitude,longitude) {
    return [cageRadius*Math.sin(latitude),cageRadius*Math.cos(latitude)*Math.cos(longitude),cageRadius*Math.cos(latitude)*Math.sin(longitude)];
  }
  function wire(a,b,width){segments.push({a,b,width});}
  for(let i=0;i<14;i++){
    const angle=tau*i/14;
    for(let j=0;j<18;j++) wire(point(-Math.PI/2+Math.PI*j/18,angle),point(-Math.PI/2+Math.PI*(j+1)/18,angle),1.65);
  }
  for(const lat of [-1.07,-.52,0,.52,1.07]){
    for(let j=0;j<30;j++)wire(point(lat,tau*j/30),point(lat,tau*(j+1)/30),2);
  }
  let raf=0,job=0,idle=true,lastNumber=null;
  function project(x,y,z){
    const horizontal=x*.951+z*.309, depth=-x*.309+z*.951;
    const vertical=y*.985-depth*.174, d=y*.174+depth*.985, k=420/(420-d);
    return {x:119+horizontal*k,y:78+vertical*k,z:d,k};
  }
  function line(a,b,width,color){
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
  }
  function stroke(a,b,w,color){line({x:a[0],y:a[1]},{x:b[0],y:b[1]},w,color);}
  function metal(a,b,w){stroke(a,b,w+1.5,'#5f381f');stroke(a,b,w,'#cb8a40');stroke([a[0]-.5,a[1]-1],[b[0]-.5,b[1]-1],w*.32,'#ffe3a1');}
  function paintBall(o) {
    const {x,y,k}=o.p,r=11.6*k;
    const grad=ctx.createRadialGradient(x-r*.36,y-r*.5,0,x+r*.12,y+r*.13,r*1.12);
    grad.addColorStop(0,'#fff5d0');grad.addColorStop(.24,o.color);grad.addColorStop(.68,o.color);grad.addColorStop(1,'#19202e');
    ctx.fillStyle=grad;ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fill();
    ctx.fillStyle='#f4e4c6';ctx.beginPath();ctx.ellipse(x+.7,y+r*.06,r*.59,r*.62,-.1,0,tau);ctx.fill();
    ctx.fillStyle='#202333';ctx.font='bold '+Math.round(r*(o.n>=100?.69:.88))+'px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(o.n,x+.7,y+r*.09);
  }
  function paint(angle=0,shake=0,t=0){
    if(!ctx)return;
    const dpr=Math.min(2,window.devicePixelRatio||1);
    const w=Math.round(253*dpr),h=Math.round(166*dpr);
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    ctx.setTransform(w/253,0,0,h/166,0,0);ctx.clearRect(0,0,253,166);ctx.lineCap='round';ctx.lineJoin='round';
    const shadow=ctx.createRadialGradient(122,150,3,122,150,78);
    shadow.addColorStop(0,'#040812bd');shadow.addColorStop(1,'#060a1200');ctx.fillStyle=shadow;
    ctx.save();ctx.translate(0,102);ctx.scale(1,.34);ctx.fillRect(35,48,176,130);ctx.restore();
    metal([51,149],[183,149],9);metal([63,145],[73,83],4);metal([177,145],[166,77],4);
    stroke([58,149],[177,149],4,'#263b54');
    const co=Math.cos(angle),si=Math.sin(angle);
    const rotate=p=>project(p[0],p[1]*co-p[2]*si,p[1]*si+p[2]*co);
    const objects=segments.map(s=>{const a=rotate(s.a),b=rotate(s.b);return {a,b,z:(a.z+b.z)*.5,w:s.width};});
    const count=Math.min(seats.length,pool.length);
    const offset=Math.floor(t*8)*count;
    for(let i=0;i<count;i++){
      const n=pool[(offset+i)%pool.length], [sx,sy,sz]=seats[i], phase=i*1.9;
      const x=sx+shake*8*Math.sin(t*13+phase);
      const y=sy-shake*(12+26*Math.abs(Math.sin(t*11+phase)));
      const p=project(x,y,sz+shake*16*Math.cos(t*10+phase));
      objects.push({n,color:colours[n%colours.length],p,z:p.z});
    }
    objects.sort((a,b)=>a.z-b.z);
    for(const o of objects){
      if(o.p){paintBall(o);continue;}
      const front=o.z>0, shine=Math.max(0,Math.min(1,(o.z+62)/124));
      const color='rgb('+Math.round(108+132*shine)+','+Math.round(72+119*shine)+','+Math.round(43+66*shine)+')';
      line(o.a,o.b,o.w*(front?1.02:.74),color);
    }
    const a=project(62,0,0),b=project(-62,0,0);
    metal([b.x-9,b.y],[b.x+4,b.y],5);metal([a.x-3,a.y],[a.x+19,a.y+1],5);
    const c=[a.x+22,a.y+1],d=[c[0]+7*Math.cos(angle),c[1]+20*Math.sin(angle+.7)];
    metal(c,d,3);stroke(d,[d[0]+12,d[1]],5,'#a7b8c9');
  }
  function cancel(){
    ++job;cancelAnimationFrame(raf);raf=0;stage.classList.remove('spinning');
  }
  const pigments=[['#6db5a4','#24766c','#175248'],['#f49c92','#c24c4a','#7b313a'],['#ffd177','#d7953b','#77461f'],['#bdbaf5','#7878b3','#484574']];
  function tint(n) {
    const palette=pigments[n%pigments.length];
    for(let i=0;i<3;i++)stage.style.setProperty('--pigment-'+i,palette[i]);
  }
  function set(n,max,drawn){
    fillCage(max,drawn);
    if(raf)return;
    const noBall=n===null||n===undefined;
    stage.classList.toggle('empty-drum',noBall);
    if(noBall&&(!idle||lastNumber===null))paint();
    if(!noBall)tint(n);
    idle=noBall;lastNumber=n??null;
  }
  function spin(n,max,previousDraws,done){
    fillCage(max,previousDraws);
    cancel();idle=false;lastNumber=n;tint(n);face.textContent=String(n);
    stage.classList.remove('empty-drum');
    if(!ctx || matchMedia('(prefers-reduced-motion: reduce)').matches){done();return;}
    void stage.offsetWidth;stage.classList.add('spinning');
    const version=job, start=performance.now(), duration=940;
    function frame(now){
      if(version!==job)return;
      const t=Math.max(0,Math.min(1,(now-start)/duration)),turn=1-Math.pow(1-t,2);
      paint(turn*tau*1.32,Math.sin(Math.PI*Math.min(1,t/.86)),t);
      if(t<1){raf=requestAnimationFrame(frame);return;}
      raf=0;stage.classList.remove('spinning');done();
    }
    paint();raf=requestAnimationFrame(frame);
  }
  window.BingoDrum={set,spin,cancel};
})();
