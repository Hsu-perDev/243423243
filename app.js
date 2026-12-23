'use strict';
const $=id=>document.getElementById(id), canvas=$('field'),ctx=canvas.getContext('2d');
const W=960,H=755, home={x:480,y:665}, bases=[home,{x:610,y:535},{x:480,y:405},{x:350,y:535}];
const positions=[
 {id:'P',num:1,name:'投手',x:480,y:552},{id:'C',num:2,name:'捕手',x:480,y:700},
 {id:'1B',num:3,name:'一壘手',x:645,y:503},{id:'2B',num:4,name:'二壘手',x:565,y:420},
 {id:'3B',num:5,name:'三壘手',x:315,y:503},{id:'SS',num:6,name:'游擊手',x:395,y:420},
 {id:'LF',num:7,name:'左外野手',x:265,y:300},{id:'CF',num:8,name:'中外野手',x:480,y:235},
 {id:'RF',num:9,name:'右外野手',x:695,y:300}
];
const byId=Object.fromEntries(positions.map(p=>[p.id,p]));
const defaultFormation=Object.fromEntries(positions.map(p=>[p.id,{x:p.x,y:p.y}]));
let mode='free';
const hitNames={ground:'滾地球',fly:'高飛球',line:'平飛球',bunt:'觸擊球'};
const baseNames=['本壘','一壘','二壘','三壘'];
const presetData=[{o:0,b:[]},{o:0,b:[1]},{o:0,b:[1,2]},{o:0,b:[1,3]},{o:0,b:[1,2,3]},{o:2,b:[2,3]}];
let config={outs:0,occupied:[1],hit:'ground',strategy:'auto',speed:1,paths:true,labels:true};
let plan=null,elapsed=0,playing=false,practice=0,lastTime=0,hover=null,toastTimer,previousPhase=-1;
let dpr=1,viewW=W,viewH=H;
function fieldViewport(width,height){
 const scale=Math.min(width/W,height/H);
 return {scale,x:(width-W*scale)/2,y:(height-H*scale)/2};
}
function fieldScreenScale(){return fieldViewport(viewW,viewH).scale}
function fieldTextScale(){return clamp(.83/Math.max(.01,fieldScreenScale()),1,2.3)}
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y),point=(x,y)=>({x,y}),mix=(a,b,t)=>point(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t),clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v)),ease=t=>t*t*(3-2*t);
function fair(p){return p.y<=home.y-4 && Math.abs(p.x-home.x)<=home.y-p.y+1 && dist(home,p)<=593}
function clipFair(p){let a=Math.atan2(p.y-home.y,p.x-home.x);a=clamp(a,-Math.PI*3/4,-Math.PI/4);let r=clamp(dist(home,p),14,586);return point(home.x+Math.cos(a)*r,home.y+Math.sin(a)*r)}
function polar(a,r){return point(home.x+Math.cos(a)*r,home.y+Math.sin(a)*r)}
function nearest(ids,p){return ids.slice().sort((a,b)=>dist(byId[a],p)-dist(byId[b],p))[0]}
function zone(target){let r=dist(home,target), dx=target.x-home.x;if(r<108)return '本壘前方';if(r<315)return dx<-56?'三壘側內野':dx>56?'一壘側內野':'中央內野';return dx<-95?'左外野':dx>95?'右外野':'中外野'}
function getLead(b){return mix(bases[b],bases[(b+1)%4],.075)}
function toast(msg){clearTimeout(toastTimer);$('fieldToast').textContent=msg;$('fieldToast').classList.add('show');toastTimer=setTimeout(()=>$('fieldToast').classList.remove('show'),2600)}
function refreshConfig(){
 const occ=config.occupied.slice().sort();
 $('situationText').textContent=({0:'無人',1:'一人',2:'二人'})[config.outs]+'出局・'+(occ.length===0?'空壘':occ.length===3?'滿壘':occ.map(b=>['','一','二','三'][b]).join('、')+'壘有人');
 document.querySelectorAll('#outDots i').forEach((i,n)=>i.classList.toggle('on',n<config.outs));$('outDots').querySelector('strong').textContent=config.outs+' OUT';
 document.querySelectorAll('[data-base]').forEach(i=>i.classList.toggle('on',occ.includes(+i.dataset.base)));
 document.querySelectorAll('[data-runner]').forEach(b=>{b.classList.toggle('occupied',occ.includes(+b.dataset.runner));b.setAttribute('aria-pressed',String(occ.includes(+b.dataset.runner)))});
 document.querySelectorAll('[data-out]').forEach(b=>b.classList.toggle('selected',+b.dataset.out===config.outs));
 document.querySelectorAll('[data-preset]').forEach(b=>{let p=presetData[+b.dataset.preset];b.classList.toggle('selected',p.o===config.outs&&p.b.join(',')===occ.join(','))});
 document.querySelectorAll('[data-hit]').forEach(b=>b.classList.toggle('selected',b.dataset.hit===config.hit));
 $('strategy').value=config.strategy;$('practiceCount').textContent=String(practice).padStart(2,'0')+' 球';
}
function resetPlan(silent=false){
 plan=null;elapsed=0;playing=false;previousPhase=-1;
 $('analysisIntro').innerHTML='<span class="analysis-badge">等待練習</span><h3>每一球都有任務</h3><p>擊球後，系統會依據落點與跑者情況分配守備工作。</p>';
 $('assignments').innerHTML='<div class="assignment-empty"><div>◎</div> 點擊球場開始模擬<br>這裡會顯示 9 位球員的任務</div>';
 $('timeline').innerHTML=['擊球|等待落點','接球與補位|守備員同步移動','傳球與跑壘|判斷下一個出局機會'].map(s=>{let [h,d]=s.split('|');return '<div class="timeline-item pending"><i></i><div><strong>'+h+'</strong><small>'+d+'</small></div></div>'}).join('');
 $('coachTip').innerHTML='<span>✦</span><p>守備不只接球。沒有接球的球員也要積極補壘、接應或擔任後援。</p>';
 $('field提示').style.display='flex';
 $('replay').disabled=true;$('playPause').disabled=true;$('nextPlay').disabled=true;
 $('phaseBadge').innerHTML='<span class="status-dot"></span> 等待打擊';
 updateProgress();draw();
}
function configChange(){onSettingsChanged()}
document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{const p=presetData[+b.dataset.preset];config.outs=p.o;config.occupied=p.b.slice();configChange()});
document.querySelectorAll('[data-out]').forEach(b=>b.onclick=()=>{config.outs=+b.dataset.out;configChange()});
document.querySelectorAll('[data-runner]').forEach(b=>b.onclick=()=>{let n=+b.dataset.runner;config.occupied=config.occupied.includes(n)?config.occupied.filter(x=>x!==n):[...config.occupied,n].sort();configChange()});
document.querySelectorAll('[data-hit]').forEach(b=>b.onclick=()=>{config.hit=b.dataset.hit;configChange()});
$('strategy').onchange=e=>{config.strategy=e.target.value;configChange()};
$('speed').onchange=e=>config.speed=+e.target.value;
$('pathsBtn').onclick=()=>{config.paths=!config.paths;$('pathsBtn').classList.toggle('active',config.paths);$('pathsBtn').setAttribute('aria-pressed',String(config.paths));draw()};
$('labelsBtn').onclick=()=>{config.labels=!config.labels;$('labelsBtn').classList.toggle('active',config.labels);$('labelsBtn').setAttribute('aria-pressed',String(config.labels));draw()};
$('reset').onclick=onReset;
$('playPause').onclick=()=>{if(!plan)return;if(elapsed>=plan.duration){elapsed=0;previousPhase=-1}playing=!playing;updateProgress();draw()};
$('replay').onclick=()=>{if(!plan)return;elapsed=0;playing=true;previousPhase=-1;updateProgress();draw()};
$('nextPlay').onclick=()=>{if(!plan||elapsed<plan.duration)return;if(plan.result.outs>=3){config.outs=0;config.occupied=[];toast('三出局，攻守交換，開始新半局')}else{config.outs=plan.result.outs;config.occupied=plan.result.occupied.slice();toast('已套用本球結果，準備下一球')}configChange()};
$('helpBtn').onclick=()=>$('helpDialog').showModal();$('closeHelp').onclick=()=>$('helpDialog').close();
$('helpDialog').addEventListener('click',e=>{if(e.target===$('helpDialog'))$('helpDialog').close()});
function targetForRandom(){let a=-Math.PI/2+(Math.random()-.5)*1.50,r=config.hit==='bunt'?40+Math.random()*90:config.hit==='ground'?100+Math.random()*340:config.hit==='line'?150+Math.random()*430:255+Math.random()*325;return polar(a,r)}
$('randomTop').onclick=onRandom;
const fieldPanel=$('fieldPanel'),expandField=$('expandField');
const otherPanels=[document.querySelector('.header'),document.querySelector('.intro'),$('modeTabs'),document.querySelector('.scorestrip'),document.querySelector('.mobile-nav'),$('settingsPanel'),$('analysisPanel'),document.querySelector('footer')];
function setFieldExpanded(expanded){
 fieldPanel.classList.toggle('expanded',expanded);
 document.body.classList.toggle('field-expanded',expanded);
 expandField.setAttribute('aria-pressed',String(expanded));
 expandField.innerHTML=expanded?'<span aria-hidden="true">⛶</span> 離開放大':'<span aria-hidden="true">⛶</span> 放大';
 otherPanels.forEach(panel=>{if(panel)panel.inert=expanded});
 expandField.focus({preventScroll:true});
 requestAnimationFrame(resize);
}
expandField.onclick=()=>setFieldExpanded(!fieldPanel.classList.contains('expanded'));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&fieldPanel.classList.contains('expanded'))setFieldExpanded(false)});
function eventPoint(e){const r=canvas.getBoundingClientRect(),v=fieldViewport(r.width,r.height);return point((e.clientX-r.left-v.x)/v.scale,(e.clientY-r.top-v.y)/v.scale)}
canvas.addEventListener('pointerdown',fieldPointerDown);
canvas.addEventListener('pointermove',fieldPointerMove);
canvas.addEventListener('pointerup',fieldPointerUp);
canvas.addEventListener('pointercancel',fieldPointerUp);
canvas.addEventListener('pointerleave',()=>{hover=null;if(!playing)draw()});
canvas.addEventListener('click',fieldClick);
canvas.addEventListener('keydown',fieldKeyboard);
function makePlan(target){
 const hit=config.hit, r=dist(home,target), z=zone(target), left=target.x<home.x, outfield=r>330;
 let eligible=hit==='bunt'?['P','C','1B','3B']:outfield?['LF','CF','RF']:hit==='fly'&&r>275?['LF','CF','RF','2B','SS','1B','3B']:['P','C','1B','2B','3B','SS'];
 if(r>265&&r<=330&&hit==='ground')eligible.push('LF','CF','RF');
 const primary=nearest(eligible,target), p0=byId[primary], fielderDistance=dist(p0,target);
 const flight=hit==='bunt'?.35+r/215:hit==='ground'?.42+r/255:hit==='line'?.43+r/425:1.45+r/240;
 const fielderTravel=.16+fielderDistance/122;
 const caught=hit==='fly'?fielderTravel<=flight+0.09:hit==='line'&&fielderTravel<=flight;
 const fieldAt=Math.max(flight,fielderTravel)+(!caught?.19:0);
 const deep=(r>400), veryDeep=r>505;
 // Movement of runners: on caught fly balls, runners hold or tag and advance from a base.
 const occ=config.occupied.slice().sort((a,b)=>b-a);
 const runners=[];
 let occupiedDest=new Set();
 for(const b of occ){
   const force=Array.from({length:b-1},(_,i)=>i+1).every(n=>occ.includes(n));
   let dest=b,tag=false;
   if(caught){
     if(hit==='fly'&&config.outs<2&&deep){
       if(b===3||(b===2&&veryDeep)||(b===1&&veryDeep&&!occ.includes(2))) {dest=b+1;tag=true}
     }
   }else{
     if(outfield||config.outs===2||force||hit==='bunt')dest=b+1;
     if(veryDeep&&b===1&&hit!=='bunt')dest=3;
     if(veryDeep&&b===2)dest=4;
     if(occupiedDest.has(dest)&&dest!==4)dest=b;
   }
   if(dest!==4)occupiedDest.add(dest);
   const start=caught?(tag?fieldAt+.1:0.1):.13;
   const startPoint=caught?bases[b]:getLead(b);
   const nodes=[startPoint];
   if(dest>b)for(let i=b+1;i<=dest;i++)nodes.push(bases[i%4]);
   else nodes.push(bases[b]);
   let length=nodes.slice(1).reduce((sum,n,i)=>sum+dist(nodes[i],n),0);
   let end=start+Math.max(.18,length/69);
   runners.push({id:'R'+b,from:b,to:dest,force:force&&!caught,tag,start,end,nodes,out:false});
 }
 if(!caught){
   const dest=(veryDeep&&hit==='line'&&!occupiedDest.has(2))?2:1;
   const nodes=[home,bases[1],...(dest===2?[bases[2]]:[])];
   const length=nodes.slice(1).reduce((sum,n,i)=>sum+dist(nodes[i],n),0);
   runners.push({id:'BR',from:0,to:dest,force:true,start:.12,end:.12+length/74,nodes,out:false});
 }else{
   runners.push({id:'BR',from:0,to:1,force:false,start:.12,end:fieldAt,nodes:[home,mix(home,bases[1],.6)],out:true,outAt:fieldAt});
 }
 let targetBase;
 if(config.strategy!=='auto')targetBase=+config.strategy;
 else if(caught){
   const advancing=runners.filter(q=>q.tag&&q.from>0);
   targetBase=advancing.length?advancing[0].to%4:2;
 }else if(!outfield){
   if(occ.length===3&&config.outs<2&&r<195)targetBase=0;
   else if(occ.includes(1))targetBase=2;
   else targetBase=1;
 }else{
   const advanced=runners.filter(q=>q.from>0&&q.to>q.from);
   targetBase=advanced.length?advanced[0].to%4:Math.min(2,runners.find(q=>q.from===0).to);
 }
 const tasks={};
 function assign(id,dest,role,desc,kind='normal'){
   if(!id||tasks[id])return false;
   tasks[id]={id,dest,role,desc,kind,arrival:.15+dist(byId[id],dest)/125};
   return true;
 }
 assign(primary,target,caught?'接殺飛球':'處理擊球',caught?'趕往落點完成接殺':'前往落點接球與轉傳','field');
 let cutoff=null,relay=outfield&&dist(target,bases[targetBase])>245;
 const avail=(...ids)=>ids.find(id=>!tasks[id]);
 if(relay){
   cutoff=avail(left?'SS':'2B',left?'2B':'SS','P','1B','3B');
   if(cutoff)assign(cutoff,mix(target,bases[targetBase],.48),'截球接力','與落點、目標壘連成一線','cut');
   else relay=false;
 }
 // Cover the target and all other bases, preferring each traditional position.
 const coverChoices={0:['C','P','3B','1B','SS','2B'],1:['1B','P','2B','RF','SS'],2:left?['2B','SS','P','CF','3B']:['SS','2B','P','CF','1B'],3:['3B','SS','P','LF','2B']};
 let covered={};
 for(let b of [targetBase,...[0,1,2,3].filter(n=>n!==targetBase)]){
   let id=avail(...coverChoices[b],...positions.map(p=>p.id));
   // If the primary is fielding immediately beside this base and it is the throw target, still use a receiving fielder.
   if(id){covered[b]=id;assign(id,bases[b],b===targetBase?'接傳球・'+baseNames[b]:'補位'+baseNames[b],b===targetBase?'準備接球處理封殺或觸殺':'守住壘包，準備下一次守備',b===targetBase?'receive':'cover')}
 }
 const outIds=['LF','CF','RF'].filter(id=>!tasks[id]);
 if(outIds.length){
   let id=nearest(outIds,target),backup=clipFair(point(target.x+(target.x-home.x)*.13,target.y-(home.y-target.y)*.13));
   if(dist(backup,target)<34)backup=clipFair(point(target.x+(target.x<home.x?40:-40),target.y+10));
   assign(id,backup,'接球後援','避免漏接或球穿越守備區','backup');
 }
 // Other outfielders support the target base or a secondary base rather than crowding the ball.
 for(let p of positions){
   if(tasks[p.id])continue;
   const b=p.id==='RF'?1:p.id==='LF'?3:p.id==='CF'?2:targetBase;
   let dest=point(bases[b].x+(p.id==='RF'?58:p.id==='LF'?-58:0),bases[b].y-(p.id==='CF'?105:60));
   if(p.id==='P')dest=point(480,719);
   if(p.id==='C')dest=point(480,710);
   if(dist(dest,target)<45)dest=point(dest.x+(dest.x<480?-45:45),dest.y+25);
   if(p.id==='P'||p.id==='C')assign(p.id,dest,'本壘後援','支援本壘與暴傳球','backup');
   else assign(p.id,dest,'傳球後援',baseNames[b]+'方向接應暴傳','backup');
 }
 const receiver=covered[targetBase];
 const catchAt=fieldAt;
 const throwStart=catchAt+.23;
 let stages=[];
 if(relay&&cutoff){
   let mid=tasks[cutoff].dest;
   const e1=Math.max(throwStart+dist(target,mid)/385,tasks[cutoff].arrival);
   stages.push({from:target,to:mid,start:throwStart,end:e1,name:primary+' → '+cutoff});
   stages.push({from:mid,to:bases[targetBase],start:e1+.18,end:Math.max(e1+.18+dist(mid,bases[targetBase])/395,tasks[receiver].arrival),name:cutoff+' → '+receiver});
 }else{
   stages.push({from:target,to:bases[targetBase],start:throwStart,end:Math.max(throwStart+Math.max(.15,dist(target,bases[targetBase])/385),tasks[receiver].arrival),name:primary+' → '+receiver});
 }
 let throwEnd=stages[stages.length-1].end;
 let outs=config.outs+(caught?1:0), extraOut=null,runs=0;
 if(outs<3){
   let q=runners.filter(a=>!a.out&&a.to%4===targetBase&&a.to>a.from).sort((a,b)=>b.from-a.from)[0];
   if(q&&throwEnd+.07<q.end){q.out=true;q.outAt=throwEnd;outs++;extraOut=q;}
 }
 let resultOccupied=[];
 // With three outs the next half-inning always starts empty. Runs on a third-out force play are disallowed.
 for(let q of runners){if(q.out)continue;if(q.to===4){if(!(outs>=3&&((extraOut&&extraOut.force)||caught))) runs++;}else if(outs<3)resultOccupied.push(q.to);}
 resultOccupied=[...new Set(resultOccupied)].sort();
 const duration=Math.max(throwEnd+.65, ...runners.map(q=>q.out?q.outAt:q.end), ...Object.values(tasks).map(t=>t.arrival))+.45;
 let explanation=caught?'接殺打者':extraOut?'完成'+baseNames[targetBase]+(extraOut.force?'封殺':'觸殺（模擬）'):'跑者先到／無出局機會';
 if(caught&&extraOut)explanation+='・'+baseNames[targetBase]+'再抓一個出局';
 let coach=hit==='bunt'?'觸擊球要由最接近落點的人處理，其他內野手迅速補上空出的壘包。':relay?'外野長距離回傳適合安排截球手：接球、截球、接應壘包應形成一條線。':caught?'高飛球先確保接殺，未接球的野手準備接應。跑者需依接球與出局情況判斷是否觸壘再進壘。':targetBase===2&&occ.includes(1)?'一壘跑者被迫進壘，可優先考慮二壘封殺。其他守備員要同時補位，準備下一次傳球。':'先處理球，再確認壘包有人接應；遠端野手也需預判暴傳路線。';
 if(config.strategy!=='auto')coach+=' 本球依你指定的傳球目標執行，可切換自動判斷比較結果。';
 return {target,hit,r,z,primary,receiver,cutoff,relay,caught,flight,fieldAt,throwStart,throwEnd,stages,tasks,runners,duration,targetBase,result:{outs,occupied:resultOccupied,runs,extraOut,explanation},coach};
}
function startPlay(target){
 plan=makePlan(target);practice++;elapsed=0;playing=true;previousPhase=-1;hover=null;
 refreshConfig();$('field提示').style.display='none';$('replay').disabled=false;$('playPause').disabled=false;$('nextPlay').disabled=true;
 $('analysisIntro').innerHTML='<span class="analysis-badge">'+hitNames[plan.hit]+'・'+plan.z+'</span><h3>'+byId[plan.primary].name+'處理球</h3><p>'+ (plan.relay?'預計經 '+byId[plan.cutoff].name+' 截球，':'預計直接回傳，')+'目標：'+baseNames[plan.targetBase]+'。</p>';
 const priority={field:0,cut:1,receive:2,cover:3,backup:4};
 $('assignments').innerHTML=Object.values(plan.tasks).sort((a,b)=>priority[a.kind]-priority[b.kind]).map(t=>'<div class="assignment-item '+(t.kind==='field'?'primary-role':'')+'"><span class="player-label">'+t.id+'</span><span class="role">'+t.role+'<small>'+byId[t.id].name+' · '+t.desc+'</small></span></div>').join('');
 $('timeline').innerHTML=[['擊球',hitNames[plan.hit]+'往'+plan.z],['接球與補位',plan.primary+' 處理球；其他野手執行分工'],['傳球與跑壘',plan.stages.map(s=>s.name).join('，')+'（'+baseNames[plan.targetBase]+'）'],['本球結束','等待傳球結果']].map((q,i)=>'<div class="timeline-item '+(i===0?'current':'pending')+'"><i></i><div><strong>'+q[0]+'</strong><small>'+q[1]+'</small></div></div>').join('');
 $('coachTip').innerHTML='<span>✦</span><p>'+plan.coach+'</p>';
 updateProgress();syncModeUI();draw();
}
function updateProgress(){
 const duration=plan?plan.duration:0;
 $('progressFill').style.width=duration?Math.min(100,elapsed/duration*100)+'%':'0%';
 $('timeLabel').textContent=elapsed.toFixed(1).padStart(4,'0')+' / '+duration.toFixed(1).padStart(4,'0')+' s';
 $('playPause').textContent=playing?'Ⅱ':'▶';$('playPause').setAttribute('aria-label',playing?'暫停':'繼續播放');
 if(!plan)return;
 const phase=elapsed>=duration?3:elapsed>=plan.throwStart?2:elapsed>=plan.flight*.65?1:0;
 $('nextPlay').disabled=phase!==3;
 if(phase===previousPhase)return;previousPhase=phase;
 const items=$('timeline').querySelectorAll('.timeline-item');
 items.forEach((item,i)=>{item.className='timeline-item '+(i<phase?'done':i===phase?'current':'pending')});
 $('phaseBadge').innerHTML='<span class="status-dot"></span> '+['球在移動','接球・補位','傳球・跑壘','模擬完成'][phase];
 if(phase===3){
   items[3].querySelector('small').textContent=plan.result.explanation+' · '+plan.result.outs+' 出局'+(plan.result.runs?' · '+plan.result.runs+' 得分':'');
   $('analysisIntro').innerHTML='<span class="analysis-badge">模擬結果 · '+hitNames[plan.hit]+'</span><h3>'+plan.result.explanation+'</h3><p>'+plan.result.outs+' 出局'+(plan.result.occupied.length?'，'+plan.result.occupied.map(n=>baseNames[n]).join('、')+'有人':'，壘上無人')+(plan.result.runs?'，'+plan.result.runs+' 分進帳':'')+'。此為簡化判斷。</p>';
 }else{
   $('analysisIntro').innerHTML='<span class="analysis-badge">'+hitNames[plan.hit]+'・'+plan.z+'</span><h3>'+byId[plan.primary].name+'處理球</h3><p>'+(plan.relay?'經 '+byId[plan.cutoff].name+' 截球，':'預計直接回傳，')+'目標：'+baseNames[plan.targetBase]+'。</p>';
 }
}
function posAt(t,task){const p=byId[task.id];return mix(p,task.dest,ease(clamp((t-.12)/Math.max(.15,task.arrival-.12))))}
function runnerPos(q,t){
 let a=q.nodes;
 if(t<q.start)return a[0];
 let dt=clamp((t-q.start)/Math.max(.001,q.end-q.start)),targetDistance=dt*a.slice(1).reduce((sum,p,i)=>sum+dist(p,a[i]),0);
 for(let i=1;i<a.length;i++){const d=dist(a[i-1],a[i]);if(targetDistance<=d)return mix(a[i-1],a[i],d?targetDistance/d:1);targetDistance-=d}
 return a[a.length-1]
}
// Canvas drawing uses a tactical field diagram, fixed logical coordinates, and high-resolution rendering.
function resize(){const rect=canvas.getBoundingClientRect();dpr=Math.min(window.devicePixelRatio||1,2.5);viewW=Math.max(rect.width,1);viewH=Math.max(rect.height,1);canvas.width=Math.round(viewW*dpr);canvas.height=Math.round(viewH*dpr);draw()}
new ResizeObserver(resize).observe(canvas);
function circle(x,y,r,fill,stroke,width=1){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke()}}
function line(a,b,color,w=1,dash=[]){ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.strokeStyle=color;ctx.lineWidth=w;ctx.setLineDash(dash);ctx.stroke();ctx.setLineDash([])}
function text(t,x,y,color,font='600 14px Arial',align='center'){ctx.fillStyle=color;ctx.font=font;ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(t,x,y)}
function sector(radius){ctx.beginPath();ctx.moveTo(home.x,home.y);ctx.arc(home.x,home.y,radius,-Math.PI*3/4,-Math.PI/4);ctx.closePath()}
function rounded(x,y,w,h,r,fill,stroke){ctx.beginPath();ctx.roundRect(x,y,w,h,r);if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1.25;ctx.stroke()}}
function field(){
  ctx.fillStyle='#122b25';ctx.fillRect(0,0,W,H);
  // Stadium lawn and subtle tactical grid outside the playing area.
  ctx.save();ctx.strokeStyle='#a7e1ba0b';ctx.lineWidth=1;
  for(let x=0;x<W;x+=35){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke()}
  for(let y=0;y<H;y+=35){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke()}
  ctx.restore();
  const grad=ctx.createLinearGradient(0,60,0,700);grad.addColorStop(0,'#3f7952');grad.addColorStop(.55,'#34734b');grad.addColorStop(1,'#2d6547');
  sector(617);ctx.fillStyle='#182e26';ctx.fill();ctx.strokeStyle='#75b69255';ctx.lineWidth=2;ctx.stroke();
  sector(601);ctx.fillStyle='#a4865c';ctx.fill();ctx.strokeStyle='#d3b9948a';ctx.lineWidth=2;ctx.stroke();
  sector(580);ctx.fillStyle=grad;ctx.fill();
  ctx.save();sector(580);ctx.clip();
  // Alternating mowing lanes, perpendicular to the field center line.
  for(let y=60;y<700;y+=68){ctx.fillStyle='#e0f7b80b';ctx.fillRect(0,y,W,34)}
  for(let r of [370,460,545]){ctx.beginPath();ctx.arc(home.x,home.y,r,-Math.PI*3/4,-Math.PI/4);ctx.strokeStyle='#c9f4bd12';ctx.lineWidth=1;ctx.setLineDash([4,8]);ctx.stroke();ctx.setLineDash([])}
  sector(298);ctx.fillStyle='#a87b53';ctx.fill();
  // Infield dirt remains inside the foul lines, with the grass diamond inside the basepaths.
  ctx.beginPath();ctx.moveTo(480,642);ctx.lineTo(586,535);ctx.lineTo(480,429);ctx.lineTo(374,535);ctx.closePath();ctx.fillStyle='#3e8250';ctx.fill();
  ctx.restore();
  // Foul lines, baselines, batter area, plate and mound.
  const l=polar(-Math.PI*3/4,601),rr=polar(-Math.PI/4,601);
  line(home,l,'#f6f3d7dc',2.7);line(home,rr,'#f6f3d7dc',2.7);
  line(bases[1],bases[2],'#f6f3d777',1.6);line(bases[2],bases[3],'#f6f3d777',1.6);
  circle(home.x,home.y,34,'#a87b53','#d0b18a66',1.5);
  circle(480,552,26,'#b58c5f','#d8b78c77',1.7);
  rounded(468,550,24,5,1,'#f1efe2');
  for(let i=1;i<=3;i++){
    const b=bases[i];ctx.save();ctx.translate(b.x,b.y);ctx.rotate(Math.PI/4);rounded(-9,-9,18,18,2,'#fff5d9','#cfcbb8');ctx.restore();
  }
  ctx.beginPath();ctx.moveTo(470,658);ctx.lineTo(490,658);ctx.lineTo(490,669);ctx.lineTo(480,678);ctx.lineTo(470,669);ctx.closePath();ctx.fillStyle='#fff6db';ctx.fill();ctx.strokeStyle='#9e9e87';ctx.lineWidth=1;ctx.stroke();
  ctx.strokeStyle='#e7ead4a0';ctx.lineWidth=1.4;ctx.strokeRect(448,645,18,34);ctx.strokeRect(494,645,18,34);
  ctx.strokeStyle='#edf0dc60';ctx.strokeRect(470,681,20,27);
  // Outfield wall arc and distance labels.
  ctx.beginPath();ctx.arc(home.x,home.y,602,-Math.PI*3/4,-Math.PI/4);ctx.strokeStyle='#d1c3a0';ctx.lineWidth=2.5;ctx.stroke();
  for(const a of [-Math.PI*3/4,-Math.PI/2,-Math.PI/4]){const p=polar(a,603);circle(p.x,p.y,4,'#f3db8c');}
  text('LF',120,197,'#9cb6a7aa','700 12px ui-monospace, monospace');text('CF',480,53,'#9cb6a7aa','700 12px ui-monospace, monospace');text('RF',840,197,'#9cb6a7aa','700 12px ui-monospace, monospace');
  text('左外野',235,230,'#c2e4bd44','800 18px Arial');text('中外野',480,140,'#c2e4bd44','800 18px Arial');text('右外野',725,230,'#c2e4bd44','800 18px Arial');
  text('三壘',330,557,'#eee9cb9a','600 12px Arial');text('一壘',630,557,'#eee9cb9a','600 12px Arial');text('二壘',480,386,'#eee9cb9a','600 12px Arial');text('本壘',480,737,'#d5dfceaa','600 12px Arial');
  // Dugout outlines outside fair territory.
  for(const [x,side] of [[75,1],[885,-1]]){ctx.save();ctx.translate(x,530);ctx.rotate(side*Math.PI/4);rounded(-51,-14,102,28,5,'#172d29','#426051');for(let i=-34;i<40;i+=17){rounded(i,-7,11,14,3,'#234439')}ctx.restore()}
}
function arrow(a,b,col,dash=[],width=2){
  if(dist(a,b)<9)return;
  line(a,b,col,width,dash);
  const an=Math.atan2(b.y-a.y,b.x-a.x),s=9;ctx.beginPath();ctx.moveTo(b.x,b.y);ctx.lineTo(b.x-Math.cos(an-.48)*s,b.y-Math.sin(an-.48)*s);ctx.lineTo(b.x-Math.cos(an+.48)*s,b.y-Math.sin(an+.48)*s);ctx.closePath();ctx.fillStyle=col;ctx.fill()
}
function targetMarker(p,active=true){circle(p.x,p.y,active?23:18,null,active?'#f8df7bbd':'#c8efde99',1.7);circle(p.x,p.y,7,null,active?'#ffe17b':'#c8efde99',1.8);for(let a=0;a<4;a++){let t=a*Math.PI/2;line(point(p.x+Math.cos(t)*12,p.y+Math.sin(t)*12),point(p.x+Math.cos(t)*29,p.y+Math.sin(t)*29),active?'#f8df7bcc':'#c8efde99',1.5)}}
function player(p,location,task){
 const isPrimary=task&&task.kind==='field', receiving=task&&task.kind==='receive';
 const mobileScale=fieldTextScale();ctx.save();ctx.translate(location.x,location.y);ctx.scale(mobileScale,mobileScale);ctx.translate(-location.x,-location.y);
 ctx.save();ctx.shadowColor='#07170dd0';ctx.shadowBlur=5;ctx.shadowOffsetY=3;
 circle(location.x,location.y+3,18,'#102b3ab0');
 circle(location.x,location.y,17,isPrimary?'#9beaaf':receiving?'#63b8ea':'#3688c2',isPrimary?'#e5ffe0':receiving?'#dbf5ff':'#b2e0ff',2);
 ctx.restore();
 text(p.id,location.x,location.y+1,isPrimary?'#153b25':'#fff','800 '+(p.id.length>2?'12':'14')+'px ui-monospace,monospace');
 if(config.labels){let label=fieldScreenScale()<.55&&p.name.endsWith('外野手')?p.name.slice(0,-1):p.name,w=label.length*14+13;
   let lx=location.x,ly=location.y+21;
   // At the bottom of the field, move the label beside the player to avoid clipping.
   if(location.y+43*mobileScale>H-4){lx=location.x+(location.x>W/2?-1:1)*(22+w/2);ly=location.y-9}
   rounded(lx-w/2,ly,w,19,6,'#10251ee0','#7ca18e40');
   text(label,lx,ly+10,'#eff8ef','650 13px "Microsoft JhengHei",Arial');
 }
 if(isPrimary){circle(location.x,location.y,25,null,'#b4f7c76b',1.5)}
 ctx.restore();
}
function runner(q,location,t){
 const mobileScale=clamp(fieldTextScale()*.9,1,2.12);ctx.save();ctx.translate(location.x,location.y);ctx.scale(mobileScale,mobileScale);ctx.translate(-location.x,-location.y);
 if(q.out&&t>=q.outAt){
   circle(location.x,location.y,15,'#683b36','#e99687',1.8);text('×',location.x,location.y,'#fff1ee','900 23px Arial');ctx.restore();return;
 }
 circle(location.x,location.y+3,15,'#563d2a9a');
 circle(location.x,location.y,14,'#eea45e','#ffe2b2',2);
 text(q.id==='BR'?'打':q.id,location.x,location.y+1,'#3c2419','800 12px ui-monospace,monospace');
 if(config.labels){let label=q.id==='BR'?'打者':'跑者';rounded(location.x-22,location.y-30,44,14,5,'#553620da');text(label,location.x,location.y-23,'#ffe1b6','600 11px Arial')}
 ctx.restore();
}
function currentBall(){
 if(!plan)return null;
 if(elapsed<plan.flight){
   const t=clamp(elapsed/plan.flight);
   const p=mix(home,plan.target,plan.hit==='ground'?1-Math.pow(1-t,1.25):t);
   const height=plan.hit==='fly'?Math.sin(Math.PI*t)*82:plan.hit==='line'?Math.sin(Math.PI*t)*19:Math.abs(Math.sin(t*8*Math.PI))*(1-t)*8;
   return {p,shadow:p,height};
 }
 if(elapsed<plan.throwStart)return {p:plan.target,shadow:plan.target,height:0};
 for(const stage of plan.stages){
   if(elapsed<stage.start)return {p:stage.from,shadow:stage.from,height:0};
   if(elapsed<=stage.end){let t=clamp((elapsed-stage.start)/(stage.end-stage.start)),p=mix(stage.from,stage.to,t);return {p,shadow:p,height:Math.sin(Math.PI*t)*16}}
 }
 return {p:bases[plan.targetBase],shadow:bases[plan.targetBase],height:0}
}
function draw(){
 if(!ctx||!canvas.width||!canvas.height)return;
 const viewport=fieldViewport(canvas.width,canvas.height);ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#122b25';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.setTransform(viewport.scale,0,0,viewport.scale,viewport.x,viewport.y);field();
 if(plan){
   targetMarker(plan.target);
   // Planned routes remain visible for debrief, while a solid trace shows the active throw.
   if(config.paths){
     for(const t of Object.values(plan.tasks)){
       const start=byId[t.id];arrow(start,t.dest,t.kind==='field'?'#b8f7c5c5':t.kind==='receive'?'#9de3ffaf':'#8ecbea83',[6,6],t.kind==='field'?2.7:1.6);
       circle(t.dest.x,t.dest.y,6,null,t.kind==='field'?'#d3f8c2':'#a4dfff84',1.2);
     }
     for(const q of plan.runners)if(!q.out||q.outAt>elapsed){for(let i=1;i<q.nodes.length;i++)arrow(q.nodes[i-1],q.nodes[i],'#ffc4779f',[5,5],2)}
     line(home,plan.target,'#fff6c5a0',2.2,[5,7]);
     for(const s of plan.stages)arrow(s.from,s.to,'#ffdc699b',[3,6],2.2);
   }
   if(elapsed>=plan.throwStart){for(const s of plan.stages){if(elapsed>=s.start){const t=clamp((elapsed-s.start)/(s.end-s.start));arrow(s.from,mix(s.from,s.to,t),'#ffe17c',[],3.5)}}}
 }else if(hover&&mode==='free'){targetMarker(hover,false)}
 drawModeBackdrop();
 for(const p of positions){let task=plan?plan.tasks[p.id]:null;let loc=task?posAt(elapsed,task):mode==='coach'?coachPositionAt(p):p;player(p,loc,task)}
 if(plan){
   for(const q of plan.runners){
     // Freeze out runners at the time of the simulated play.
     let t=q.out?Math.min(elapsed,q.outAt):elapsed;runner(q,runnerPos(q,t),elapsed)
   }
   let b=currentBall();
   if(b){
     ctx.save();ctx.shadowBlur=9;ctx.shadowColor='#fff7ba';circle(b.p.x,b.p.y-b.height,Math.max(5.8,3.6/fieldScreenScale()),'#fffce2','#e0b65c',1.4);ctx.restore();
     if(b.height>2)circle(b.shadow.x,b.shadow.y,3.6,'#10291d88')
   }
 }else{
   for(let b of config.occupied)runner({id:'R'+b},getLead(b),0);
   circle(home.x+4,home.y-11,Math.max(5.7,3.6/fieldScreenScale()),'#fffce2','#dfbc73',1.5)
 }
 drawModeForeground();
}
function animate(now){
 if(!lastTime)lastTime=now;
 const dt=Math.min(.08,(now-lastTime)/1000);lastTime=now;
 if(playing&&plan){
  elapsed=Math.min(plan.duration,elapsed+dt*config.speed);
  if(elapsed>=plan.duration)playing=false;
  updateProgress();draw();
 }
 if(mode==='coach'&&coach.manualPlaying){coach.manualTime=Math.min(coach.manualDuration,coach.manualTime+dt*config.speed);if(coach.manualTime>=coach.manualDuration){coach.manualPlaying=false;refreshCoachUI()}else $('coachRouteStatus').textContent='演練播放中 · '+coach.manualTime.toFixed(1)+' / '+coach.manualDuration.toFixed(1)+' 秒';draw()}
 requestAnimationFrame(animate)
}
// Player assessment and coach board share the original simulator's coordinate system.
const roleLabels={field:'接球',cover:'補壘／接傳球',cut:'截球接力',backup:'後援接應'};
const modeInfo={
 free:['棒球守備戰術模擬器','點擊球場任意守備區域，立即觀察全隊的接球、補位與傳球決策。','隨機打球','上帝視角・點擊落點','戰術分析'],
 training:['選手跑位訓練','選擇守備位置，依照擊球與壘上情境完成跑位測驗。','隨機出題','判斷守備任務與跑位','訓練紀錄'],
 coach:['教練戰術板','自訂球員起始站位、繪製移動路線，建立可重複使用的教學情境。','隨機打球','自訂站位・路線・擊球','戰術管理']
};
function loadLocal(key,fallback){try{const v=localStorage.getItem(key);return v?JSON.parse(v):fallback}catch{return fallback}}
function storeLocal(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true}catch{return false}}
const trainKey='diamond-iq-training-v1',scenarioKey='diamond-iq-scenarios-v1';
const training={position:'SS',challenge:null,choice:null,role:null,answered:false,started:0,cursor:null,history:[]};
let loadedHistory=loadLocal(trainKey,[]);
training.history=Array.isArray(loadedHistory)?loadedHistory.filter(h=>h&&byId[h.id]&&hitNames[h.hit]&&Number.isFinite(h.score)&&Number.isFinite(h.seconds)).slice(-250):[];
const coach={selected:'SS',tool:'position',formation:structuredClone(defaultFormation),routes:{},history:[],drag:null,skipClick:false,manualPlaying:false,manualTime:0,manualDuration:0,scenarios:[]};
let loadedScenarios=loadLocal(scenarioKey,[]);
coach.scenarios=Array.isArray(loadedScenarios)?loadedScenarios.filter(validScenario).slice(-60):[];
function validPoint(p){return p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=W&&p.y>=0&&p.y<=H}
function validScenario(s){return s&&typeof s.id==='string'&&typeof s.name==='string'&&s.formation&&positions.every(p=>validPoint(s.formation[p.id]))&&s.routes&&Object.entries(s.routes).every(([id,pts])=>byId[id]&&Array.isArray(pts)&&pts.length<=15&&pts.every(validPoint))&&s.config&&[0,1,2].includes(s.config.outs)&&Array.isArray(s.config.occupied)&&s.config.occupied.every(n=>[1,2,3].includes(n))&&Boolean(hitNames[s.config.hit])&&['auto','0','1','2','3'].includes(s.config.strategy)}
function copyPlacement(p){return point(p.x,p.y)}
function restoreFormation(formation){for(const p of positions){Object.assign(p,formation[p.id]||defaultFormation[p.id])}}
function syncFormation(){coach.formation=Object.fromEntries(positions.map(p=>[p.id,copyPlacement(p)]))}
function show(el,visible){$(el).hidden=!visible}
function syncModeUI(){
 const train=mode==='training',coaching=mode==='coach',info=modeInfo[mode];
 document.body.dataset.mode=mode;
 $('modeTitle').textContent=info[0];$('modeDescription').textContent=info[1];$('randomTop').innerHTML='<span class="dice">⚄</span> '+info[2];
 $('fieldSubtitle').textContent=info[3];$('analysisHeading').textContent=info[4];
 document.querySelectorAll('[data-mode]').forEach(b=>{let active=b.dataset.mode===mode&&b.tagName==='BUTTON';if(b.tagName==='BUTTON'){b.classList.toggle('selected',active);b.setAttribute('aria-pressed',String(active));}});
 show('trainingTools',train);show('trainingAnswer',train&&!!training.challenge);show('trainReview',train);
 show('coachTools',coaching);show('coachActions',coaching);show('coachReview',coaching);
 show('analysisBody',mode==='free'||!!plan);show('playbackPanel',mode==='free'||!!plan);
 show('fieldFooter',mode==='free'||(coaching&&!!plan));
 if(train){$('nextPlay').disabled=true;$('field提示').style.display='none';}
 if(coaching){$('field提示').style.display='none';}
 if(mode==='free'&&!plan){$('field提示').style.display='flex';}
 if(train)refreshTrainingUI();
 if(coaching)refreshCoachUI();
}
function switchMode(next){
 if(!modeInfo[next]||next===mode)return;
 if(fieldPanel.classList.contains('expanded'))setFieldExpanded(false);
 if(mode==='coach'){syncFormation();stopManual()}
 clearTraining();
 mode=next;hover=null;restoreFormation(mode==='coach'?coach.formation:defaultFormation);
 resetPlan(true);syncModeUI();draw();
}
function onSettingsChanged(){
 if(mode==='training')clearTraining();
 if(mode==='coach')stopManual();
 resetPlan(true);refreshConfig();syncModeUI();draw();
}
function onReset(){
 if(mode==='training'){clearTraining();resetPlan();syncModeUI();toast('已重置測驗，可重新出題');}
 else if(mode==='coach'){stopManual();resetPlan();syncModeUI();toast('已回到自訂起始站位');}
 else{resetPlan();toast('已回到擊球前的位置')}
}
function onRandom(){
 if(mode==='training'){newTrainingQuestion();return}
 if(mode==='coach'){setCoachTool('hit');stopManual()}
 startPlay(targetForRandom());
}
function clearTraining(){
 training.challenge=null;training.choice=null;training.role=null;training.answered=false;training.cursor=null;training.result=null;
}
function newTrainingQuestion(){
 if(mode!=='training')return;
 clearTraining();resetPlan(true);
 training.position=$('trainPosition').value;
 if($('trainSource').value==='random'){
   const pre=presetData[Math.floor(Math.random()*presetData.length)];config.outs=Math.random()<.35?Math.floor(Math.random()*3):pre.o;config.occupied=pre.b.slice();
   const hits=Object.keys(hitNames);config.hit=hits[Math.floor(Math.random()*hits.length)];config.strategy='auto';refreshConfig();
 }
 const target=targetForRandom();
 training.challenge=makePlan(target);training.started=performance.now();training.cursor=copyPlacement(byId[training.position]);training.answered=false;
 syncModeUI();draw();
 if(window.innerWidth<=1199)$('fieldPanel').scrollIntoView({block:'start',behavior:'smooth'});
}
function setTrainingChoice(p){
 if(!training.challenge||training.answered){toast('請先開始新測驗');return}
 if(p.x<0||p.x>W||p.y<0||p.y>H){toast('請點擊球場內的位置');return}
 training.choice=point(clamp(p.x,15,W-15),clamp(p.y,15,H-15));training.cursor=training.choice;
 refreshTrainingUI();draw();
}
function roleCategory(task){return task.kind==='receive'?'cover':task.kind}
function assessTraining(task,choice,role){
 const delta=dist(choice,task.dest),category=roleCategory(task);
 const tolerance=category==='field'?44:category==='cover'?42:category==='cut'?70:90;
 const positionScore=delta<=tolerance?70:Math.max(0,70*(1-(delta-tolerance)/(tolerance*2)));
 const sameRole=role===category;
 const score=Math.round(positionScore+(sameRole?30:0));
 return {score,delta,category,sameRole,correct:sameRole&&delta<=tolerance,tolerance};
}
function submitTraining(){
 if(!training.challenge||!training.choice||!training.role||training.answered)return;
 const task=training.challenge.tasks[training.position],assessment=assessTraining(task,training.choice,training.role);
 const seconds=Math.max(.1,(performance.now()-training.started)/1000);
 training.result={...assessment,seconds};training.answered=true;
 training.history.push({id:training.position,hit:training.challenge.hit,score:assessment.score,correct:assessment.correct,seconds,at:Date.now()});
 training.history=training.history.slice(-250);storeLocal(trainKey,training.history);
 refreshTrainingUI();draw();
}
function playTrainingSolution(){
 if(!training.answered||!training.challenge)return;
 startPlay(training.challenge.target);
}
function refreshTrainingUI(){
 if(mode!=='training')return;
 const q=training.challenge,answered=training.answered;
 $('trainNew').textContent=q?'下一題':'開始測驗';
 $('trainQuestion').replaceChildren();
 if(q){
   const role=document.createElement('strong');role.textContent=byId[training.position].name+'（'+training.position+'）';
   const context=document.createElement('b');context.textContent=hitNames[q.hit]+'・'+q.z;
   $('trainQuestion').append(role,'　｜　',context);
   $('trainQuestion').append(document.createElement('br'),'情境：'+$('situationText').textContent+'。'+(answered?'已完成作答，可播放參考跑位。':'請點擊你應移動到的位置，再選擇任務。'));
 }else $('trainQuestion').textContent='選擇守備位置後開始測驗，金色標記表示擊球落點。';
 $('trainPointText').textContent=training.choice?'已選擇跑位終點'+(answered?'（答案已鎖定）':'，可重新點選'):'先在球場選擇跑位終點';
 document.querySelectorAll('[data-role]').forEach(b=>{const selected=b.dataset.role===training.role;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected));b.disabled=answered||!q;});
 $('trainSubmit').disabled=!q||!training.choice||!training.role||answered;
 show('trainFeedback',!!answered);show('trainSolution',!!answered);
 if(answered){
   const task=q.tasks[training.position],r=training.result,feedback=$('trainFeedback');feedback.classList.toggle('adjust',!r.correct);feedback.replaceChildren();
   const head=document.createElement('div');head.className='feedback-head';const title=document.createElement('strong');title.textContent=r.correct?'符合參考戰術':r.score>=60?'接近，仍可調整':'再練習一次';const grade=document.createElement('span');grade.textContent=r.score+' 分';head.append(title,grade);
   const desc=document.createElement('p');desc.textContent='參考任務：'+task.role+'。'+task.desc+'。'+(!r.sameRole?'你選擇的是「'+roleLabels[training.role]+'」。':'任務選擇正確。');
   const detail=document.createElement('p');detail.textContent=(r.delta<=r.tolerance?'位置落在參考範圍內。':'位置與參考終點有差距，請對照綠色標記與路線。')+' 作答 '+r.seconds.toFixed(1)+' 秒。';
   feedback.append(head,desc,detail);
 }
 const h=training.history,n=h.length,correct=h.filter(a=>a.correct).length;
 $('statAttempts').textContent=n;$('statAccuracy').textContent=n?Math.round(correct/n*100)+'%':'—';$('statTime').textContent=n?(h.reduce((a,b)=>a+b.seconds,0)/n).toFixed(1)+'s':'—';
 $('trainHistory').replaceChildren();
 if(!n){const div=document.createElement('div');div.className='assignment-empty';div.textContent='完成測驗後，這裡會顯示訓練紀錄。';$('trainHistory').append(div)}
 else for(const entry of h.slice(-6).reverse()){
   const row=document.createElement('div');row.className='history-item'+(entry.correct?'':' adjust');const info=document.createElement('div');info.textContent=byId[entry.id].name+'・'+hitNames[entry.hit];const timing=document.createElement('small');timing.textContent=entry.seconds.toFixed(1)+' 秒';info.append(timing);const score=document.createElement('b');score.textContent=entry.score+' 分';row.append(info,score);$('trainHistory').append(row);
 }
}
function snapshotCoach(){return {formation:structuredClone(coach.formation),routes:structuredClone(coach.routes)}}
function pushCoachUndo(){coach.history.push(snapshotCoach());if(coach.history.length>40)coach.history.shift()}
function undoCoach(){
 if(!coach.history.length)return;
 const old=coach.history.pop();coach.formation=old.formation;coach.routes=old.routes;restoreFormation(coach.formation);stopManual();resetPlan(true);$('coachFormation').value='custom';syncModeUI();draw();
}
function setCoachTool(tool){
 if(mode!=='coach')return;
 if(!['position','route','hit'].includes(tool))return;
 if(coach.tool!==tool){stopManual();if(plan)resetPlan(true);coach.tool=tool}
 canvas.dataset.tool=tool;hover=null;syncModeUI();draw();
}
function setCoachPlayer(id){if(!byId[id])return;coach.selected=id;$('coachPlayer').value=id;refreshCoachUI();draw()}
function boardPoint(p){return point(clamp(p.x,30,W-30),clamp(p.y,30,H-40))}
function editCoachPosition(p){
 stopManual();if(plan)resetPlan(true);
 pushCoachUndo();Object.assign(byId[coach.selected],boardPoint(p));syncFormation();$('coachFormation').value='custom';syncModeUI();draw();
}
function addCoachRoute(p){
 stopManual();if(plan)resetPlan(true);
 const r=coach.routes[coach.selected]||[];
 if(r.length>=15){toast('每位球員最多 15 個路線節點');return}
 if(dist(r[r.length-1]||byId[coach.selected],p)<10){toast('請選擇稍遠一點的路線點');return}
 pushCoachUndo();coach.routes[coach.selected]=[...r,boardPoint(p)];syncModeUI();draw();
}
function routeNodes(id){return [byId[id],...(coach.routes[id]||[])]}
function routeLength(nodes){return nodes.slice(1).reduce((n,p,i)=>n+dist(nodes[i],p),0)}
function followRoute(nodes,length){
 for(let i=1;i<nodes.length;i++){let d=dist(nodes[i-1],nodes[i]);if(length<=d)return mix(nodes[i-1],nodes[i],d?length/d:1);length-=d}
 return nodes[nodes.length-1];
}
function coachPositionAt(p){
 if(!coach.manualDuration||!coach.routes[p.id]?.length)return p;
 return followRoute(routeNodes(p.id),coach.manualTime*125);
}
function stopManual(){coach.manualPlaying=false;coach.manualTime=0;coach.manualDuration=0}
function playCoachRoutes(){
 if(mode!=='coach')return;
 if(plan)resetPlan(true);
 const max=Math.max(0,...positions.map(p=>routeLength(routeNodes(p.id))));
 if(max<=0){toast('請先繪製球員移動路線');return}
 if(coach.manualPlaying){coach.manualPlaying=false;refreshCoachUI();return}
 if(coach.manualTime>=max/125||!coach.manualDuration)coach.manualTime=0;
 coach.manualDuration=max/125;coach.manualPlaying=true;syncModeUI();draw();
}
function refreshCoachUI(){
 if(mode!=='coach')return;
 canvas.dataset.tool=coach.tool;
 document.querySelectorAll('[data-coach-tool]').forEach(b=>{const active=b.dataset.coachTool===coach.tool;b.classList.toggle('selected',active);b.setAttribute('aria-pressed',String(active))});
 $('coachPlayer').value=coach.selected;
 const selected=byId[coach.selected],points=coach.routes[coach.selected]?.length||0;
 const msg=coach.tool==='position'?'拖曳球員，或選取球員後點擊球場調整站位。':coach.tool==='route'?'點擊球場，逐點加入 '+selected.name+' 的移動路線。':'點擊界內球場，從目前陣型執行系統自動跑位（與自訂路線分開）。';
 $('coachInstruction').textContent=msg;
 const count=positions.filter(p=>coach.routes[p.id]?.length).length;
 $('coachRouteStatus').textContent=coach.manualDuration?(coach.manualPlaying?'演練播放中':coach.manualTime>=coach.manualDuration?'演練完成':'演練已暫停')+' · '+coach.manualTime.toFixed(1)+' / '+coach.manualDuration.toFixed(1)+' 秒':count?'已設定 '+count+' 位球員的路線；'+selected.name+' 有 '+points+' 個路線點。':'尚無自訂路線，切換繪製路線後點擊球場。';
 $('coachPlay').disabled=!count;$('coachPlay').textContent=coach.manualPlaying?'暫停演練':coach.manualTime>0&&coach.manualTime<coach.manualDuration?'繼續演練':'播放自訂路線';
 $('coachStop').disabled=!coach.manualDuration&&!plan;$('coachUndo').disabled=!coach.history.length;$('coachClear').disabled=!points;
 $('coachRoster').replaceChildren();
 for(const p of positions){
   const b=document.createElement('button');b.dataset.pickPlayer=p.id;b.className=p.id===coach.selected?'selected':'';b.setAttribute('aria-pressed',String(p.id===coach.selected));
   const label=document.createElement('span');label.className='player-label';label.textContent=p.id;const name=document.createElement('span');name.textContent=p.name;const countLabel=document.createElement('small');countLabel.textContent=(coach.routes[p.id]?.length||0)+' 點';b.append(label,name,countLabel);$('coachRoster').append(b);
 }
}
function selectFormation(kind){
 if(kind==='custom')return;
 const f=structuredClone(defaultFormation);
 if(kind==='in')for(const id of ['1B','2B','3B','SS'])f[id]=mix(f[id],home,.22);
 if(kind==='deep')for(const id of ['LF','CF','RF'])f[id]=clipFair(point(f[id].x+(f[id].x-480)*.2,f[id].y-65));
 if(kind==='right')for(const id of ['1B','2B','3B','SS','LF','CF','RF'])f[id]=clipFair(point(f[id].x-42,f[id].y));
 pushCoachUndo();coach.formation=f;restoreFormation(f);stopManual();resetPlan(true);syncModeUI();draw();
}
function updateScenarioList(id){
 const select=$('scenarioList');select.replaceChildren();const prompt=document.createElement('option');prompt.value='';prompt.textContent=coach.scenarios.length?'選擇已儲存情境':'尚無儲存情境';select.append(prompt);
 for(const s of coach.scenarios.slice().reverse()){let o=document.createElement('option');o.value=s.id;o.textContent=s.name;select.append(o)}
 if(id&&coach.scenarios.some(s=>s.id===id))select.value=id;
 const has=!!select.value;$('scenarioLoad').disabled=!has;$('scenarioDelete').disabled=!has;
}
function saveScenario(){
 syncFormation();const name=$('scenarioName').value.trim()||'守備情境 '+(coach.scenarios.length+1);
 const s={id:Date.now().toString(36)+Math.random().toString(36).slice(2,8),name,notes:$('scenarioNotes').value.trim(),formation:structuredClone(coach.formation),routes:structuredClone(coach.routes),config:{outs:config.outs,occupied:[...config.occupied],hit:config.hit,strategy:config.strategy}};
 if(!validScenario(s)){ $('scenarioStatus').textContent='目前情境內容無法儲存。';return }
 coach.scenarios.push(s);coach.scenarios=coach.scenarios.slice(-60);
 let ok=storeLocal(scenarioKey,coach.scenarios);updateScenarioList(s.id);$('scenarioName').value=name;$('scenarioStatus').textContent=ok?'已儲存「'+name+'」於本機瀏覽器。':'已保留於本次頁面，瀏覽器不允許本機儲存。';
}
function loadScenario(){
 const s=coach.scenarios.find(x=>x.id===$('scenarioList').value);if(!s)return;
 pushCoachUndo();coach.formation=structuredClone(s.formation);coach.routes=structuredClone(s.routes);restoreFormation(coach.formation);Object.assign(config,{...s.config,occupied:[...new Set(s.config.occupied)].sort()});
 $('scenarioName').value=s.name;$('scenarioNotes').value=s.notes||'';$('coachFormation').value='custom';stopManual();resetPlan(true);refreshConfig();syncModeUI();draw();$('scenarioStatus').textContent='已載入「'+s.name+'」。';
}
function deleteScenario(){
 const s=coach.scenarios.find(x=>x.id===$('scenarioList').value);if(!s)return;if(!window.confirm('刪除「'+s.name+'」這個本機情境？'))return;
 coach.scenarios=coach.scenarios.filter(x=>x.id!==s.id);storeLocal(scenarioKey,coach.scenarios);updateScenarioList();$('scenarioStatus').textContent='已刪除情境。';
}
function nearestBoardPlayer(p){
 const sorted=positions.slice().sort((a,b)=>dist(a,p)-dist(b,p));return dist(sorted[0],p)<Math.max(22,23/fieldScreenScale())?sorted[0]:null;
}
function fieldPointerDown(e){
 if(mode!=='coach'||coach.tool!=='position')return;
 const p=eventPoint(e),player=nearestBoardPlayer(p);if(!player)return;
 stopManual();if(plan)resetPlan(true);setCoachPlayer(player.id);
 coach.drag={id:player.id,pointerId:e.pointerId,origin:copyPlacement(player),start:p,moved:false};
 canvas.setPointerCapture(e.pointerId);canvas.classList.add('dragging');e.preventDefault();
}
function fieldPointerMove(e){
 if(coach.drag&&coach.drag.pointerId===e.pointerId){
   const p=eventPoint(e),d=coach.drag;if(!d.moved&&dist(p,d.start)>5){pushCoachUndo();d.moved=true}
   if(d.moved){Object.assign(byId[d.id],boardPoint(point(d.origin.x+p.x-d.start.x,d.origin.y+p.y-d.start.y)));syncFormation();$('coachFormation').value='custom';draw()}
   return;
 }
 if(e.pointerType==='touch')return;
 if(mode==='training'){hover=null;return}
 const p=eventPoint(e);hover=fair(p)?p:null;if(!playing)draw();
}
function fieldPointerUp(e){
 if(!coach.drag||coach.drag.pointerId!==e.pointerId)return;
 const d=coach.drag;coach.drag=null;canvas.classList.remove('dragging');
 if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
 if(d.moved){coach.skipClick=true;setTimeout(()=>coach.skipClick=false,250);refreshCoachUI();draw()}
}
function fieldClick(e){
 let p=eventPoint(e);
 if(mode==='training'){setTrainingChoice(p);return}
 if(mode==='coach'&&coach.tool!=='hit'){
   if(coach.skipClick){coach.skipClick=false;return}
   if(!validPoint(p)){toast('請點擊球場內的位置');return}
   if(coach.tool==='position'){
     const existing=nearestBoardPlayer(p);if(existing){setCoachPlayer(existing.id);return}
     editCoachPosition(p);
   }else addCoachRoute(p);
   return;
 }
 if(!fair(p)){toast('請點擊白色邊線內的界內區域');return}
 if(config.hit==='bunt'&&dist(home,p)>176){p=polar(Math.atan2(p.y-home.y,p.x-home.x),175);toast('觸擊球模擬範圍限制於本壘前方')}
 if(mode==='coach')stopManual();startPlay(p);
}
function fieldKeyboard(e){
 if(mode==='training'&&training.challenge&&!training.answered){
   const dirs={ArrowLeft:[-20,0],ArrowRight:[20,0],ArrowUp:[0,-20],ArrowDown:[0,20]};
   if(dirs[e.key]){e.preventDefault();const a=training.cursor||byId[training.position],d=dirs[e.key];setTrainingChoice(point(clamp(a.x+d[0],15,W-15),clamp(a.y+d[1],15,H-15)));return}
   if(e.key==='Enter'||e.key===' '){e.preventDefault();setTrainingChoice(training.cursor||byId[training.position]);return}
 }
 if(e.key==='Enter'||e.key===' '){e.preventDefault();if(mode==='training')newTrainingQuestion();else if(mode==='free'||coach.tool==='hit')onRandom();else toast('請選取球員，再點擊球場')}
}
function drawModeBackdrop(){
 if(mode==='training'&&training.challenge&&!plan){
   const q=training.challenge;targetMarker(q.target);
   if(training.answered&&training.result){const task=q.tasks[training.position];arrow(byId[training.position],task.dest,'#a6ffb8',[],3)}
   if(training.choice){arrow(byId[training.position],training.choice,'#8ed9ff',[6,4],2.7)}
 }
 if(mode==='coach'&&!plan){
   for(const p of positions){
     const nodes=routeNodes(p.id);if(nodes.length<2)continue;
     const active=p.id===coach.selected,col=active?'#ffe08cee':'#c7a6f5bd';
     for(let i=1;i<nodes.length;i++){arrow(nodes[i-1],nodes[i],col,[5,5],active?3:2);circle(nodes[i].x,nodes[i].y,7,active?'#f8cd6c':'#bda2ec','#172b31',1.5);if(active&&config.labels)text(String(i),nodes[i].x,nodes[i].y,'#152529','800 10px Arial')}
   }
 }
}
function drawModeForeground(){
 const scale=fieldTextScale();
 if(mode==='training'&&training.challenge&&!plan){
   const p=byId[training.position];circle(p.x,p.y,24*scale,null,'#8ddcff',2.5);
   if(training.choice){const a=training.choice;circle(a.x,a.y,13*scale,null,'#9bddff',2.5);circle(a.x,a.y,4*scale,'#9bddff')}
   if(training.answered){const t=training.challenge.tasks[training.position].dest;circle(t.x,t.y,17*scale,null,'#a8ffb9',3);circle(t.x,t.y,6*scale,'#a8ffb9')}
 }
 if(mode==='coach'&&!plan){const p=coachPositionAt(byId[coach.selected]);circle(p.x,p.y,23*scale,null,'#ffe08c',2.4)}
}
function initializeModes(){
 document.querySelectorAll('.mode-tab').forEach(b=>b.onclick=()=>switchMode(b.dataset.mode));
 for(const p of positions)for(const id of ['trainPosition','coachPlayer']){const o=document.createElement('option');o.value=p.id;o.textContent=p.name+'（'+p.id+'）';$(id).append(o)}
 $('trainPosition').value=training.position;$('coachPlayer').value=coach.selected;
 $('trainPosition').onchange=e=>{training.position=e.target.value;clearTraining();resetPlan(true);syncModeUI();draw()};
 $('trainSource').onchange=()=>{clearTraining();resetPlan(true);syncModeUI();draw()};
 $('trainNew').onclick=newTrainingQuestion;$('trainSubmit').onclick=submitTraining;$('trainSolution').onclick=playTrainingSolution;
 document.querySelectorAll('[data-role]').forEach(b=>b.onclick=()=>{if(training.challenge&&!training.answered){training.role=b.dataset.role;refreshTrainingUI()}});
 document.querySelectorAll('[data-coach-tool]').forEach(b=>b.onclick=()=>setCoachTool(b.dataset.coachTool));
 $('coachPlayer').onchange=e=>setCoachPlayer(e.target.value);$('coachFormation').onchange=e=>selectFormation(e.target.value);
 $('coachPlay').onclick=playCoachRoutes;$('coachStop').onclick=()=>{stopManual();resetPlan(true);syncModeUI();draw()};$('coachUndo').onclick=undoCoach;
 $('coachClear').onclick=()=>{pushCoachUndo();delete coach.routes[coach.selected];stopManual();resetPlan(true);syncModeUI();draw()};
 $('coachRoster').addEventListener('click',e=>{const b=e.target.closest('[data-pick-player]');if(b)setCoachPlayer(b.dataset.pickPlayer)});
 $('scenarioSave').onclick=saveScenario;$('scenarioLoad').onclick=loadScenario;$('scenarioDelete').onclick=deleteScenario;
 $('scenarioList').onchange=()=>{let has=!!$('scenarioList').value;$('scenarioLoad').disabled=!has;$('scenarioDelete').disabled=!has};
 updateScenarioList();syncModeUI();
}

initializeModes();refreshConfig();resetPlan();syncModeUI();resize();requestAnimationFrame(animate);
// Testable simulator API used by local validation, with no network or persistence.
window.DiamondIQ={makePlan,fair,assessTraining,fieldViewport,routeLength,followRoute,get config(){return {...config,occupied:[...config.occupied]}},get plan(){return plan},get mode(){return mode},startPlay};
