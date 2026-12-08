const $=s=>document.querySelector(s),esc=s=>(s||'').replace(/[<>&"]/g,'').trim();
const B=[["GO","g"],["Mediterranean Ave","p",60,"#8b5a3c"],["Community Chest","c"],["Baltic Ave","p",60,"#8b5a3c"],["Income Tax","t",200],["Reading Railroad","r",200],["Oriental Ave","p",100,"#8fd3f4"],["Chance","h"],["Vermont Ave","p",100,"#8fd3f4"],["Connecticut Ave","p",120,"#8fd3f4"],["Jail","j"],["St. Charles Pl","p",140,"#e45fa3"],["Electric Co.","u",150],["States Ave","p",140,"#e45fa3"],["Virginia Ave","p",160,"#e45fa3"],["Penn. Railroad","r",200],["St. James Pl","p",180,"#f59a2b"],["Community Chest","c"],["Tennessee Ave","p",180,"#f59a2b"],["New York Ave","p",200,"#f59a2b"],["Free Parking","f"],["Kentucky Ave","p",220,"#e0322d"],["Chance","h"],["Indiana Ave","p",220,"#e0322d"],["Illinois Ave","p",240,"#e0322d"],["B&O Railroad","r",200],["Atlantic Ave","p",260,"#f7d51d"],["Ventnor Ave","p",260,"#f7d51d"],["Water Works","u",150],["Marvin Gardens","p",280,"#f7d51d"],["Go To Jail","x"],["Pacific Ave","p",300,"#1fb25a"],["N. Carolina Ave","p",300,"#1fb25a"],["Community Chest","c"],["Pennsylvania Ave","p",320,"#1fb25a"],["Short Line","r",200],["Chance","h"],["Park Place","p",350,"#2a5bd7"],["Luxury Tax","t",100],["Boardwalk","p",400,"#2a5bd7"]];
const IC={g:"➜",c:"🎁",h:"❓",t:"💎",r:"🚂",u:"💡",j:"🔒",f:"🚗",x:"👮"},E=['🎩','🚗','🐕','👢','🚢','🐈'],C=['#e53935','#1e88e5','#43a047','#fb8c00','#8e24aa','#00acc1'];
const CH=[["Bank dividend: +$50",'m',50],["Poor tax: -$15",'m',-15],["Advance to GO",'g',0],["Go to Jail",'j'],["Advance to Boardwalk",'g',39],["Advance to Illinois Ave",'g',24],["Loan matures: +$150",'m',150],["Speeding fine: -$20",'m',-20]];
const CC=[["Bank error in your favor: +$200",'m',200],["Doctor's fee: -$50",'m',-50],["Go to Jail",'j'],["Holiday fund: +$100",'m',100],["Advance to GO",'g',0],["Hospital bill: -$100",'m',-100],["Inheritance: +$100",'m',100],["Tax refund: +$20",'m',20]];
const PIP={1:[4],2:[0,8],3:[0,4,8],4:[0,2,6,8],5:[0,2,4,6,8],6:[0,2,3,5,6,8]};
let S,me=-1,peers=[],cur,dc,cells=[],D=[],lastRc=-1,built=0;
const show=id=>{['m0','mL','mH','mJ'].forEach(x=>$('#'+x).hidden=x!=id)};
const cp=e=>{e.select();navigator.clipboard&&navigator.clipboard.writeText(e.value)};
const xy=i=>i<=10?[11-i,11]:i<=20?[1,21-i]:i<=30?[i-19,1]:[11,i-29];
/* ---------- game logic (host / local only) ---------- */
const r6=()=>1+Math.random()*6|0,log=m=>{S.log.push(m);if(S.log.length>12)S.log.shift()};
const pay=(i,a,to)=>{S.p[i].m-=a;if(to!=null)S.p[to].m+=a};
const full=(i,pi)=>B.every((b,j)=>b[3]!==B[i][3]||(S.o[j]&&S.o[j].o===pi));
function newGame(names){S={p:names.map((n,i)=>({n,m:1500,pos:0,jail:0,out:0,e:E[i],c:C[i]})),o:{},t:0,ph:'roll',d:[1,1],dbl:0,rc:0,buy:-1,win:null,log:["Game on! "+names[0]+" rolls first."]}}
function rent(i){let q=B[i],o=S.o[i],n;if(q[1]=='r'){n=B.filter((b,j)=>b[1]=='r'&&S.o[j]&&S.o[j].o==o.o).length;return 25*2**(n-1)}
 if(q[1]=='u'){n=B.filter((b,j)=>b[1]=='u'&&S.o[j]&&S.o[j].o==o.o).length;return(S.d[0]+S.d[1])*(n>1?10:4)}
 let b=Math.round(q[2]/10);return o.h?b*[0,4,9,14,20,28][o.h]:b*(full(i,o.o)?2:1)}
function moveTo(pi,to){let p=S.p[pi];if(to<p.pos){p.m+=200;log(p.n+" passes GO: +$200")}p.pos=to}
function jail(pi){let p=S.p[pi];p.pos=10;p.jail=1;S.dbl=0}
function land(pi){let p=S.p[pi],i=p.pos,q=B[i],t=q[1];
 if(t=='x'){jail(pi);log(p.n+" goes to Jail 👮")}
 else if(t=='t'){pay(pi,q[2]);log(p.n+" pays $"+q[2]+" tax")}
 else if(t=='c'||t=='h'){let c=(t=='c'?CC:CH)[Math.random()*8|0];log(p.n+" draws: "+c[0]);
  if(c[1]=='m')pay(pi,-c[2]);else if(c[1]=='j')jail(pi);else{moveTo(pi,c[2]);return land(pi)}}
 else if(t=='p'||t=='r'||t=='u'){let o=S.o[i];
  if(!o){if(p.m>=q[2]){S.buy=i;S.ph='buy';return}log(p.n+" can't afford "+q[0])}
  else if(o.o!=pi){let r=rent(i);pay(pi,r,o.o);log(p.n+" pays $"+r+" rent to "+S.p[o.o].n)}}
 fin(pi)}
function fin(pi){let p=S.p[pi];if(p.m<0)return broke(pi);S.ph=S.dbl&&!p.jail?'roll':'end'}
function broke(pi){let p=S.p[pi];p.out=1;for(let k in S.o)if(S.o[k].o==pi)delete S.o[k];log("💥 "+p.n+" is bankrupt!");
 let al=S.p.map((x,i)=>x.out?-1:i).filter(i=>i>=0);if(al.length==1){S.win=al[0];S.ph='over'}else next()}
function next(){do{S.t=(S.t+1)%S.p.length}while(S.p[S.t].out);S.ph='roll';S.dbl=0}
function act(pi,a,x){if(!S||S.win!=null||pi!=S.t)return;let p=S.p[pi];
 if(a=='roll'&&S.ph=='roll'){let d1=r6(),d2=r6(),sum=d1+d2,db=d1==d2;S.d=[d1,d2];S.rc++;
  if(p.jail){if(db){p.jail=0;log(p.n+" rolls doubles and leaves Jail!")}else if(++p.jail>3){p.jail=0;pay(pi,50);log(p.n+" pays $50 to leave Jail")}else{log(p.n+" rolls "+sum+": stays in Jail");S.ph='end';return}S.dbl=0}
  else if(db){if(++S.dbl==3){jail(pi);log(p.n+" rolled 3 doubles: Jail!");S.ph='end';return}}else S.dbl=0;
  moveTo(pi,(p.pos+sum)%40);log(p.n+" rolled "+sum+" → "+B[p.pos][0]);land(pi)}
 else if(a=='buy'&&S.ph=='buy'){let q=B[S.buy];pay(pi,q[2]);S.o[S.buy]={o:pi,h:0};log(p.n+" bought "+q[0]);S.buy=-1;fin(pi)}
 else if(a=='skip'&&S.ph=='buy'){S.buy=-1;fin(pi)}
 else if(a=='end'&&S.ph=='end')next();
 else if(a=='build'&&S.ph!='buy'){let q=B[x],o=S.o[x];if(q&&q[1]=='p'&&o&&o.o==pi&&o.h<5&&full(x,pi)&&p.m>=q[2]/2){pay(pi,q[2]/2);o.h++;log(p.n+" builds on "+q[0]+(o.h==5?" 🏨":" 🏠"))}}}
function send(a,x){if(dc)dc.send(JSON.stringify({t:'act',a,x}));else{act(me<0?S.t:me,a,x);sync()}}
function sync(){render();peers.forEach((p,i)=>p.ch.readyState=='open'&&p.ch.send(JSON.stringify({t:'s',s:S,you:i+1})))}
/* ---------- networking: WebRTC, 4-letter code, handshake relayed through ntfy.sh (free pub/sub) ---------- */
const AL='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',NT='https://ntfy.sh/mnpl-',ICE={iceServers:[{urls:'stun:stun.l.google.com:19302'}]};
const gather=pc=>new Promise(r=>{if(pc.iceGatheringState=='complete')return r();pc.onicegatheringstatechange=()=>pc.iceGatheringState=='complete'&&r();setTimeout(r,3500)});
const slim=s=>s.split('\r\n').filter(l=>!/^a=candidate.* tcp /i.test(l)).join('\r\n');
const pub=(c,m)=>fetch(NT+c,{method:'POST',body:JSON.stringify(m)});
const sse=(c,on,fail)=>{let es=new EventSource(NT+c+'/sse'),ok=0;es.onopen=()=>{if(!ok){ok=1;on.open&&on.open()}};
 es.onmessage=e=>{try{let d=JSON.parse(e.data);if(d.event=='message')on.msg(JSON.parse(d.message))}catch(_){}};
 es.onerror=()=>{if(!ok){es.close();fail()}};return es};
let hostES,hcode,seen={};
function hostInvite(){if(hostES)return;hcode=Array.from({length:4},()=>AL[Math.random()*AL.length|0]).join('');
 $('#code').textContent='····';$('#gl').textContent='Contacting matchmaking service…';
 hostES=sse(hcode,{open:()=>{$('#code').textContent=hcode;lobList()},msg:m=>{if(m.t=='offer'&&!seen[m.id]){seen[m.id]=1;acceptOffer(m)}}},
  ()=>{hostES=null;$('#gl').textContent="Can't reach ntfy.sh (matchmaking). Check your connection or firewall, then press Try again."})}
async function acceptOffer(m){let pc=new RTCPeerConnection(ICE),pr={n:'Guest'};
 pc.ondatachannel=e=>{let ch=pr.ch=e.channel;ch.onopen=()=>{pr.ok=1;peers.push(pr);lobList()};
  ch.onmessage=ev=>{let x=JSON.parse(ev.data);if(x.t=='hi'){pr.n=esc(x.n)||'Guest';lobList()}if(x.t=='act'){act(peers.indexOf(pr)+1,x.a,x.x);sync()}}};
 await pc.setRemoteDescription({type:'offer',sdp:m.sdp});await pc.setLocalDescription(await pc.createAnswer());await gather(pc);
 pub(hcode,{t:'answer',id:m.id,sdp:slim(pc.localDescription.sdp)})}
function lobList(){let o=peers.filter(p=>p.ok);$('#gl').textContent=o.length?'Connected: '+o.map(p=>p.n).join(', '):'Waiting for players…'}
function joinGame(){let c=$('#inv').value.trim().toUpperCase();if(c.length!=4)return alert('Enter the 4-letter code');$('#js').textContent='Connecting…';
 let pc=new RTCPeerConnection(ICE),ch=pc.createDataChannel('g'),id=Math.random().toString(36).slice(2),done=0,sent=0,es;
 let fail=t=>{if(!done){es&&es.close();$('#js').textContent=t}};setTimeout(()=>fail('Could not connect – check the code and make sure the host screen is open.'),25000);
 ch.onopen=()=>{done=1;es.close();dc=ch;ch.send(JSON.stringify({t:'hi',n:$('#nm').value}));$('#js').textContent='Connected! Waiting for the host to start…'};
 ch.onmessage=e=>{let m=JSON.parse(e.data);if(m.t=='s'){S=m.s;me=m.you;built?render():startUI()}};
 es=sse(c,{open:async()=>{if(sent++)return;await pc.setLocalDescription(await pc.createOffer());await gather(pc);pub(c,{t:'offer',id,sdp:slim(pc.localDescription.sdp)})},
  msg:async m=>{if(m.t=='answer'&&m.id==id)await pc.setRemoteDescription({type:'answer',sdp:m.sdp})}},()=>fail("Can't reach ntfy.sh (matchmaking). Check your connection."))}
function startHost(){peers=peers.filter(p=>p.ok);if(!peers.length)return alert('Connect at least one player first');hostES&&hostES.close();me=0;newGame([esc($('#nm').value)||'Host',...peers.map(p=>p.n)]);startUI();sync()}
function startLocal(){let n=$('#ln').value.split(',').map(esc).filter(Boolean).slice(0,6);if(n.length<2)return alert('Need 2+ players');newGame(n);startUI();sync()}
/* ---------- rendering ---------- */
function startUI(){$('#lob').hidden=1;$('#app').hidden=0;built=1;let h='';
 B.forEach((q,i)=>{let[c,r]=xy(i),sd=i%10?i<10?0:i<20?1:i<30?2:3:4;
  h+=`<div class="c s${sd}" style="grid-area:${r}/${c}" title="${q[0]}${q[2]?' – $'+q[2]:''}">${q[1]=='p'?`<div class="bd" style="background:${q[3]}"></div>`:''}<div class="t"><b>${q[0]}</b><span>${IC[q[1]]||''}</span><em>${q[2]?'$'+q[2]:''}</em></div></div>`});
 h+=`<div class="mid"><div class="logo">MONOPOLY</div><div class="dice"><div class="die" id="d1"></div><div class="die" id="d2"></div></div><div id="st"></div><div id="bt"></div><div id="lg"></div></div>`;
 S.p.forEach((p,i)=>h+=`<div class="tk" id="k${i}" style="background:${p.c}">${p.e}</div>`);
 $('#bd').innerHTML=h;cells=[...$('#bd').querySelectorAll('.c')];D=S.p.map(p=>p.pos);
 cells.forEach((c,i)=>c.onclick=()=>{if(B[i][1]=='p'&&(me<0||S.t==me)&&S.o[i]&&S.o[i].o==S.t)send('build',i)});
 onresize=place;render();place();
 setInterval(()=>{let ch=0;S.p.forEach((p,i)=>{let d=D[i];if(d!==p.pos){ch=1;D[i]=((p.pos-d+40)%40<=12&&!p.jail)?(d+1)%40:p.pos}});if(ch)place()},140)}
function setDie(el,n){el.innerHTML=[...Array(9)].map((_,k)=>`<i class="${PIP[n].includes(k)?'on':''}"></i>`).join('')}
function tumble(){let n=0,d=[$('#d1'),$('#d2')];d.forEach(e=>{e.classList.remove('roll');void e.offsetWidth;e.classList.add('roll')});
 let iv=setInterval(()=>{if(++n>6){clearInterval(iv);setDie(d[0],S.d[0]);setDie(d[1],S.d[1])}else{setDie(d[0],r6());setDie(d[1],r6())}},95)}
function place(){let b=$('#bd'),w=b.clientWidth,k=w*.034,o=[[-1,-1],[1,-1],[-1,1],[1,1],[0,0],[0,-1.3]];
 S.p.forEach((p,i)=>{let c=cells[D[i]],e=$('#k'+i);if(!c||!e)return;e.style.left=c.offsetLeft+c.offsetWidth/2-k/2+o[i][0]*w*.011+'px';e.style.top=c.offsetTop+c.offsetHeight/2-k/2+o[i][1]*w*.011+'px';e.style.display=p.out?'none':'';e.classList.toggle('me',i==S.t&&S.win==null)})}
function render(){if(!S||!built)return;
 if(S.rc!=lastRc){S.rc?tumble():(setDie($('#d1'),1),setDie($('#d2'),1));lastRc=S.rc}
 cells.forEach((c,i)=>{let o=S.o[i];c.style.boxShadow=o?`inset 0 0 0 .4cqw ${S.p[o.o].c}`:'';let bd=c.querySelector('.bd');if(bd)bd.innerHTML=o&&o.h?(o.h==5?'<u class="ht"></u>':'<u></u>'.repeat(o.h)):''});
 let p=S.p[S.t],can=me<0||S.t==me,bt='',btn=(a,t)=>`<button onclick="send('${a}')">${t}</button>`;
 if(S.win!=null)$('#st').innerHTML='🏆 '+S.p[S.win].n+' wins!';
 else{$('#st').innerHTML=`<span style="color:${p.c}">${p.e} ${p.n}</span>${can?"'s turn":" is playing…"}`;
  if(can){if(S.ph=='roll')bt=btn('roll','🎲 Roll'+(p.jail?' (Jail)':''));if(S.ph=='buy')bt=btn('buy','Buy '+B[S.buy][0]+' $'+B[S.buy][2])+btn('skip','Pass');if(S.ph=='end')bt=btn('end','End turn ➜')}}
 $('#bt').innerHTML=bt;$('#lg').innerHTML=S.log.slice(-5).map(x=>'<div>'+x+'</div>').join('');
 $('#side').innerHTML=S.p.map((q,i)=>`<div class="pl ${i==S.t&&S.win==null?'on':''} ${q.out?'out':''}"><h3><s style="background:${q.c}">${q.e}</s>${q.n}${i==me?' (you)':''}<span>$${q.m}</span></h3><div class="pr">${B.map((b,j)=>S.o[j]&&S.o[j].o==i?`<i style="background:${b[3]||'#555'}" title="${b[0]}"></i>`:'').join('')}</div></div>`).join('')+'<div class="hint">Tip: on your turn, click a square of a colour set you fully own to build a house (cost: half the price, up to a hotel).</div>';
 place()}
                                                                                                               
