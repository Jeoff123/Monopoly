const $=s=>document.querySelector(s),esc=s=>(s||'').replace(/[<>&"]/g,'').trim();
const B=[["GO","g"],["Mediterranean Ave","p",60,"#8b5a3c"],["Community Chest","c"],["Baltic Ave","p",60,"#8b5a3c"],["Income Tax","t",200],["Reading Railroad","r",200],["Oriental Ave","p",100,"#8fd3f4"],["Chance","h"],["Vermont Ave","p",100,"#8fd3f4"],["Connecticut Ave","p",120,"#8fd3f4"],["Jail","j"],["St. Charles Pl","p",140,"#e45fa3"],["Electric Co.","u",150],["States Ave","p",140,"#e45fa3"],["Virginia Ave","p",160,"#e45fa3"],["Penn. Railroad","r",200],["St. James Pl","p",180,"#f59a2b"],["Community Chest","c"],["Tennessee Ave","p",180,"#f59a2b"],["New York Ave","p",200,"#f59a2b"],["Free Parking","f"],["Kentucky Ave","p",220,"#e0322d"],["Chance","h"],["Indiana Ave","p",220,"#e0322d"],["Illinois Ave","p",240,"#e0322d"],["B&O Railroad","r",200],["Atlantic Ave","p",260,"#f7d51d"],["Ventnor Ave","p",260,"#f7d51d"],["Water Works","u",150],["Marvin Gardens","p",280,"#f7d51d"],["Go To Jail","x"],["Pacific Ave","p",300,"#1fb25a"],["N. Carolina Ave","p",300,"#1fb25a"],["Community Chest","c"],["Pennsylvania Ave","p",320,"#1fb25a"],["Short Line","r",200],["Chance","h"],["Park Place","p",350,"#2a5bd7"],["Luxury Tax","t",100],["Boardwalk","p",400,"#2a5bd7"]];
const IC={g:"➜",c:"🎁",h:"❓",t:"💎",r:"🚂",u:"💡",j:"🔒",f:"🚗",x:"👮"},E=['🎩','🚗','🐕','👢','🚢','🐈'],C=['#e53935','#1e88e5','#43a047','#fb8c00','#8e24aa','#00acc1'];
const CH=[["Bank dividend: +$50",'m',50],["Poor tax: -$15",'m',-15],["Advance to GO",'g',0],["Go to Jail",'j'],["Advance to Boardwalk",'g',39],["Advance to Illinois Ave",'g',24],["Loan matures: +$150",'m',150],["Speeding fine: -$20",'m',-20],["Get Out of Jail Free",'f']];
const CC=[["Bank error in your favor: +$200",'m',200],["Doctor's fee: -$50",'m',-50],["Go to Jail",'j'],["Holiday fund: +$100",'m',100],["Advance to GO",'g',0],["Hospital bill: -$100",'m',-100],["Inheritance: +$100",'m',100],["Tax refund: +$20",'m',20],["Get Out of Jail Free",'f']];
const PIP={1:[4],2:[0,8],3:[0,4,8],4:[0,2,6,8],5:[0,2,4,6,8],6:[0,2,3,5,6,8]};
let S,me=-1,peers=[],cur,dc,cells=[],D=[],lastRc=-1,lastCd=0,built=0;
const show=id=>{['m0','mL','mH','mJ'].forEach(x=>$('#'+x).hidden=x!=id)};
const cp=e=>{e.select();navigator.clipboard&&navigator.clipboard.writeText(e.value)};
const xy=i=>i<=10?[11-i,11]:i<=20?[1,21-i]:i<=30?[i-19,1]:[11,i-29];
/* ---------- game logic (host / local only) ---------- */
const r6=()=>1+Math.random()*6|0,log=m=>{S.log.push(m);if(S.log.length>12)S.log.shift()};
const pay=(i,a,to)=>{S.p[i].m-=a;if(to!=null)S.p[to].m+=a;S.cr=to==null?null:to};
const full=(i,pi)=>B.every((b,j)=>b[3]!==B[i][3]||(S.o[j]&&S.o[j].o===pi));
function newGame(names){S={p:names.map((n,i)=>({n,m:1500,pos:0,jail:0,out:0,gf:0,e:E[i],c:C[i]})),o:{},t:0,ph:'roll',d:[1,1],dbl:0,rc:0,buy:-1,win:null,au:null,tr:null,cr:null,cd:null,log:["Game on! "+names[0]+" rolls first."]}}
function rent(i){let q=B[i],o=S.o[i],n;if(!o||o.mg)return 0;if(q[1]=='r'){n=B.filter((b,j)=>b[1]=='r'&&S.o[j]&&S.o[j].o==o.o).length;return 25*2**(n-1)}
 if(q[1]=='u'){n=B.filter((b,j)=>b[1]=='u'&&S.o[j]&&S.o[j].o==o.o).length;return(S.d[0]+S.d[1])*(n>1?10:4)}
 let b=Math.round(q[2]/10);return o.h?b*[0,4,9,14,20,28][o.h]:b*(full(i,o.o)?2:1)}
function moveTo(pi,to){let p=S.p[pi];if(to<p.pos){p.m+=200;log(p.n+" passes GO: +$200")}p.pos=to}
function jail(pi){let p=S.p[pi];p.pos=10;p.jail=1;S.dbl=0}
function land(pi){let p=S.p[pi],i=p.pos,q=B[i],t=q[1];
 if(t=='x'){jail(pi);log(p.n+" goes to Jail 👮")}
 else if(t=='t'){pay(pi,q[2]);log(p.n+" pays $"+q[2]+" tax")}
 else if(t=='c'||t=='h'){let d=t=='c'?CC:CH,c=d[Math.random()*d.length|0];log(p.n+" draws: "+c[0]);S.cd={k:t,t:c[0],p:pi,id:(S.cd?S.cd.id:0)+1};
  if(c[1]=='m')pay(pi,-c[2]);else if(c[1]=='j')jail(pi);else if(c[1]=='f')p.gf++;else{moveTo(pi,c[2]);return land(pi)}}
 else if(t=='p'||t=='r'||t=='u'){let o=S.o[i];
  if(!o){if(p.m>=q[2]){S.buy=i;S.ph='buy';return}return startAuc(i)}
  else if(o.o!=pi&&!o.mg){let r=rent(i);pay(pi,r,o.o);log(p.n+" pays $"+r+" rent to "+S.p[o.o].n)}}
 fin(pi)}
function fin(pi){let p=S.p[pi];if(p.m<0){S.ph='debt';log(p.n+" owes $"+-p.m+": mortgage/sell or go bankrupt");return}S.ph=S.dbl&&!p.jail?'roll':'end'}
function broke(pi){let p=S.p[pi],cr=S.cr;p.out=1;for(let k in S.o)if(S.o[k].o==pi){if(cr!=null&&cr!=pi)S.o[k]={o:cr,h:0,mg:S.o[k].mg};else delete S.o[k]}
 log("💥 "+p.n+" is bankrupt!");let al=S.p.map((x,i)=>x.out?-1:i).filter(i=>i>=0);if(al.length==1){S.win=al[0];S.ph='over'}else next()}
function next(){do{S.t=(S.t+1)%S.p.length}while(S.p[S.t].out);S.ph='roll';S.dbl=0}
function startAuc(i){let l=S.p.map((p,k)=>p.out?-1:k).filter(k=>k>=0),s=l.indexOf(S.t);l=l.slice(s+1).concat(l.slice(0,s+1));S.au={i,bid:0,who:-1,l,k:0};S.ph='auc';S.buy=-1;log("🔨 Auction: "+B[i][0])}
function aucEnd(){let a=S.au,i=a.i;if(a.who>=0){pay(a.who,a.bid);S.o[i]={o:a.who,h:0};log(S.p[a.who].n+" wins "+B[i][0]+" for $"+a.bid)}else log("No bids: "+B[i][0]+" stays unsold");S.au=null;fin(S.t)}
function mkTrade(pi,x){if(!x||!S.p[x.b]||x.b==pi||S.p[x.b].out)return;let ar=v=>Array.isArray(v)?v.map(Number).filter(i=>B[i]):[],t={a:pi,b:x.b,pa:ar(x.pa),pb:ar(x.pb),ma:Math.max(0,+x.ma|0),mb:Math.max(0,+x.mb|0)},ok=(l,k)=>l.every(i=>S.o[i]&&S.o[i].o==k&&!S.o[i].h);
 if(t.pa.length+t.pb.length+t.ma+t.mb==0||t.ma>S.p[pi].m||!ok(t.pa,pi)||!ok(t.pb,t.b))return;S.tr=t}
function manageAct(pi,a,i){let p=S.p[pi],q=B[i],o=S.o[i];if(!q||!o||o.o!=pi)return;let g=B.map((b,j)=>j).filter(j=>B[j][3]&&B[j][3]==q[3]),hs=g.map(j=>S.o[j]?S.o[j].h:0),h=q[2]/2,u=Math.ceil(h*1.1);
 if(a=='build'&&q[1]=='p'&&!o.mg&&full(i,pi)&&g.every(j=>!S.o[j].mg)&&o.h<5&&o.h<=Math.min(...hs)&&p.m>=h){pay(pi,h);o.h++;log(p.n+" builds on "+q[0]+(o.h==5?" 🏨":" 🏠"))}
 else if(a=='sell'&&o.h>0&&o.h>=Math.max(...hs)){p.m+=Math.round(q[2]/4);o.h--;log(p.n+" sells a house on "+q[0])}
 else if(a=='mort'&&!o.mg&&!o.h&&g.every(j=>!S.o[j]||!S.o[j].h)){p.m+=h;o.mg=1;log(p.n+" mortgages "+q[0])}
 else if(a=='unmort'&&o.mg&&p.m>=u){pay(pi,u);o.mg=0;log(p.n+" unmortgages "+q[0])}}
function act(pi,a,x){if(!S||S.win!=null)return;let p=S.p[pi],au=S.au,ph=S.ph;
 if(ph=='auc'){if(pi!=au.l[au.k])return;
  if(a=='bid'){let nb=au.bid+(+x||0);if([10,50,100].includes(+x)&&nb<=p.m){au.bid=nb;au.who=pi;au.k=(au.k+1)%au.l.length}}
  else if(a=='pass'){au.l.splice(au.k,1);if(au.k>=au.l.length)au.k=0}else return;
  if(!au.l.length||(au.l.length==1&&au.who==au.l[0]))aucEnd();return}
 if(S.tr){let t=S.tr;if(a=='tdec'&&(pi==t.b||pi==t.a)){log("Trade declined");S.tr=null}
  else if(a=='tacc'&&pi==t.b){let A=S.p[t.a],Z=S.p[t.b],ok=(l,k)=>l.every(i=>S.o[i]&&S.o[i].o==k&&!S.o[i].h);
   if(A.m>=t.ma&&Z.m>=t.mb&&ok(t.pa,t.a)&&ok(t.pb,t.b)){t.pa.forEach(i=>S.o[i].o=t.b);t.pb.forEach(i=>S.o[i].o=t.a);A.m+=t.mb-t.ma;Z.m+=t.ma-t.mb;log("🤝 Trade: "+A.n+" ⇄ "+Z.n)}else log("Trade failed");S.tr=null}return}
 if(pi!=S.t)return;
 if(a=='roll'&&ph=='roll'){let d1=r6(),d2=r6(),sum=d1+d2,db=d1==d2;S.d=[d1,d2];S.rc++;
  if(p.jail){if(db){p.jail=0;log(p.n+" rolls doubles and leaves Jail!")}else if(++p.jail>3){p.jail=0;pay(pi,50);log(p.n+" pays $50 to leave Jail")}else{log(p.n+" rolls "+sum+": stays in Jail");S.ph='end';return}S.dbl=0}
  else if(db){if(++S.dbl==3){jail(pi);log(p.n+" rolled 3 doubles: Jail!");S.ph='end';return}}else S.dbl=0;
  moveTo(pi,(p.pos+sum)%40);log(p.n+" rolled "+sum+" → "+B[p.pos][0]);land(pi)}
 else if(a=='pj'&&ph=='roll'&&p.jail&&p.m>=50){pay(pi,50);p.jail=0;S.dbl=0;log(p.n+" pays $50 bail")}
 else if(a=='uj'&&ph=='roll'&&p.jail&&p.gf){p.gf--;p.jail=0;S.dbl=0;log(p.n+" uses a Get Out of Jail Free card")}
 else if(a=='buy'&&ph=='buy'){let q=B[S.buy];pay(pi,q[2]);S.o[S.buy]={o:pi,h:0};log(p.n+" bought "+q[0]);S.buy=-1;fin(pi)}
 else if(a=='skip'&&ph=='buy')startAuc(S.buy);
 else if(a=='end'&&ph=='end')next();
 else if(a=='cont'&&ph=='debt'&&p.m>=0)S.ph=S.dbl&&!p.jail?'roll':'end';
 else if(a=='bk'&&ph=='debt')broke(pi);
 else if(a=='trade'&&(ph=='roll'||ph=='end'))mkTrade(pi,x);
 else if(['build','sell','mort','unmort'].includes(a)&&['roll','end','debt'].includes(ph))manageAct(pi,a,x)}
function send(a,x){if(dc)tx({t:'act',id:myId,a,x});else{let w=S.ph=='auc'?S.au.l[S.au.k]:S.tr&&(a=='tacc'||a=='tdec')?S.tr.b:S.t;act(me<0?w:me,a,x);sync()}}
function sync(){render();me==0&&tx({t:'s',s:S})}
/* ---------- trade / property dialogs ---------- */
let T;const pop=()=>$('#pop').hidden=1,who=()=>me<0?S.t:me;
function manage(i){let o=S.o[i],q=B[i];if(!o||o.o!=who()||S.t!=who()||S.tr||!['roll','end','debt'].includes(S.ph))return;
 let b=(x,t)=>`<button onclick="send('${x}',${i});pop()">${t}</button>`,h=q[2]/2;
 $('#pb').innerHTML=`<h2>${q[0]}</h2><p>Price $${q[2]} · rent now $${rent(i)} · houses ${o.h}${o.mg?' · mortgaged':''}</p>`+(q[1]=='p'&&!o.mg?b('build','🏠 Build $'+h)+b('sell','Sell house +$'+Math.round(q[2]/4)):'')+(o.mg?b('unmort','Unmortgage $'+Math.ceil(h*1.1)):b('mort','Mortgage +$'+h))+'<button class="g" onclick="pop()">Close</button>';$('#pop').hidden=0}
function tradeUI(){let a=who();T={b:S.p.findIndex((p,k)=>k!=a&&!p.out),pa:[],pb:[],ma:0,mb:0};trd()}
const tg=(l,i)=>{let k=l.indexOf(i);k<0?l.push(i):l.splice(k,1);trd()};
function trd(){let a=who(),pl=(k,l,n)=>B.map((q,i)=>S.o[i]&&S.o[i].o==k&&!S.o[i].h?`<i class="chip ${l.includes(i)?'on':''}" style="background:${q[3]||'#555'}" title="${q[0]}" onclick="tg(T.${n},${i})"></i>`:'').join('');
 $('#pb').innerHTML=`<h2>🤝 Trade</h2><p>With: ${S.p.map((p,k)=>k!=a&&!p.out?`<button class="g ${k==T.b?'sel':''}" onclick="T.b=${k};T.pa=[];T.pb=[];trd()">${p.e} ${p.n}</button>`:'').join('')}</p><p>You give:</p><div>${pl(a,T.pa,'pa')}</div><input type="number" min="0" value="${T.ma}" oninput="T.ma=+this.value" placeholder="$ you give"><p>You get:</p><div>${pl(T.b,T.pb,'pb')}</div><input type="number" min="0" value="${T.mb}" oninput="T.mb=+this.value" placeholder="$ you get"><button onclick="send('trade',T);pop()">Offer</button><button class="g" onclick="pop()">Cancel</button>`;$('#pop').hidden=0}
/* ---------- networking: Supabase Realtime broadcast (needs URL + key in config.js) ---------- */
const AL='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',myId=Math.random().toString(36).slice(2);let sb,chan,net='';
const ready=()=>typeof supabase!='undefined'&&typeof SUPABASE_URL!='undefined'&&SUPABASE_URL&&SUPABASE_KEY&&!/YOUR-/.test(SUPABASE_URL+SUPABASE_KEY);
const NOCFG='⚠ Open config.js and paste your Supabase URL and anon key (see setup steps).';
function openRoom(code,onMsg,onSt){sb=sb||supabase.createClient(SUPABASE_URL,SUPABASE_KEY);chan&&sb.removeChannel(chan);
 let ch=sb.channel('mnpl-'+code,{config:{broadcast:{self:false}}});ch.on('broadcast',{event:'g'},e=>onMsg(e.payload));ch.subscribe(onSt);return chan=ch}
const tx=m=>chan&&chan.send({type:'broadcast',event:'g',payload:m});
function hostInvite(){if(!ready()){$('#code').textContent='⚠';$('#gl').textContent=NOCFG;return}
 let code=Array.from({length:4},()=>AL[Math.random()*AL.length|0]).join('');$('#code').textContent=code;net='';lobList();
 openRoom(code,m=>{if(m.t=='hi'){if(!peers.find(p=>p.id==m.id))peers.push({id:m.id,n:esc(m.n)||'Guest',ok:1});lobList();tx({t:'ack',id:m.id})}
  if(m.t=='act'&&S&&S.ids){let i=S.ids.indexOf(m.id);if(i>0){act(i,m.a,m.x);sync()}}},s=>{net=s=='SUBSCRIBED'?'live':'fail';lobList()})}
function lobList(){let o=peers.filter(p=>p.ok);$('#gl').textContent=(o.length?'Connected: '+o.map(p=>p.n).join(', '):'Waiting for players…')+(net=='fail'?"\n⚠ Can't reach Supabase, so friends can't join. Check config.js and your connection, then press Try again.":'')}
function joinGame(){let c=$('#inv').value.trim().toUpperCase();if(c.length!=4)return alert('Enter the 4-letter code');if(!ready())return $('#js').textContent=NOCFG;
 $('#js').textContent='Connecting…';let acked=0,n=0,iv;
 openRoom(c,m=>{if(m.t=='ack'&&m.id==myId&&!acked){acked=1;clearInterval(iv);$('#js').textContent='Connected! Waiting for the host to start…'}
  if(m.t=='s'&&m.s.ids){S=m.s;me=S.ids.indexOf(myId);if(me<0)return;built?render():startUI()}},
  s=>{if(s=='SUBSCRIBED'){dc=chan;iv=setInterval(()=>{if(acked)return clearInterval(iv);if(++n>8){clearInterval(iv);$('#js').textContent='Host not found – check the code and make sure the host screen is open.'}else tx({t:'hi',id:myId,n:$('#nm').value})},2000);tx({t:'hi',id:myId,n:$('#nm').value})}
   else if(s=='CHANNEL_ERROR'||s=='TIMED_OUT')$('#js').textContent="Can't reach Supabase. Check config.js and your connection."})}
function startHost(){peers=peers.filter(p=>p.ok);if(!peers.length)return alert('Connect at least one player first');me=0;newGame([esc($('#nm').value)||'Host',...peers.map(p=>p.n)]);S.ids=[myId,...peers.map(p=>p.id)];startUI();sync()}
function startLocal(){let n=$('#ln').value.split(',').map(esc).filter(Boolean).slice(0,6);if(n.length<2)return alert('Need 2+ players');newGame(n);startUI();sync()}
/* ---------- rendering ---------- */
function startUI(){$('#lob').hidden=1;$('#app').hidden=0;built=1;lastCd=S.cd?S.cd.id:0;let h='';
 B.forEach((q,i)=>{let[c,r]=xy(i),sd=i%10?i<10?0:i<20?1:i<30?2:3:4;
  h+=`<div class="c s${sd}" style="grid-area:${r}/${c}" title="${q[0]}${q[2]?' – $'+q[2]:''}">${q[1]=='p'?`<div class="bd" style="background:${q[3]}"></div>`:''}<div class="t"><b>${q[0]}</b><span>${IC[q[1]]||''}</span><em>${q[2]?'$'+q[2]:''}</em></div></div>`});
 h+=`<div class="mid"><div class="logo">MONOPOLY</div><div class="dice"><div class="die" id="d1"></div><div class="die" id="d2"></div></div><div id="st"></div><div id="bt"></div><div id="lg"></div></div>`;
 S.p.forEach((p,i)=>h+=`<div class="tk" id="k${i}" style="--c:${p.c}">${p.e}</div>`);
 $('#bd').innerHTML=h;cells=[...$('#bd').querySelectorAll('.c')];D=S.p.map(p=>p.pos);
 cells.forEach((c,i)=>c.onclick=()=>manage(i));
 onresize=place;render();place();
 setInterval(()=>{let ch=0;S.p.forEach((p,i)=>{let d=D[i];if(d!==p.pos){ch=1;D[i]=((p.pos-d+40)%40<=12&&!p.jail)?(d+1)%40:p.pos}});if(ch)place()},140)}
function setDie(el,n,spin){if(!el.firstChild)el.innerHTML='<div class="cube">'+[[1,'rotateY(0deg)'],[6,'rotateY(180deg)'],[3,'rotateY(90deg)'],[4,'rotateY(-90deg)'],[2,'rotateX(90deg)'],[5,'rotateX(-90deg)']].map(([v,t])=>`<div class="f" style="transform:${t} translateZ(var(--h))">${[...Array(9)].map((_,k)=>`<i class="${PIP[v].includes(k)?'on':''}"></i>`).join('')}</div>`).join('')+'</div>';
 let f={1:[0,0],6:[0,180],3:[0,-90],4:[0,90],2:[-90,0],5:[90,0]}[n];el._s=(el._s||0)+(spin?360*(2+(Math.random()*2|0)):0);
 el.firstChild.style.transform=`rotateX(-22deg) rotateY(28deg) rotateX(${f[0]-el._s}deg) rotateY(${f[1]-el._s}deg)`}
let cdT;function showCard(c){let e=$('#cd'),ch=c.k=='h',p=S.p[c.p];clearTimeout(cdT);e.hidden=1;e.className=ch?'ch':'cc';
 e.innerHTML=`<div class="cdi"><div class="cf cover">${ch?'❓':'🎁'}</div><div class="cf info"><b>${ch?'CHANCE':'COMMUNITY CHEST'}</b><p>${c.t}</p><small>${p.e} ${p.n}</small></div></div>`;e.hidden=0;cdT=setTimeout(()=>e.hidden=1,4100)}
function tumble(){let d=[$('#d1'),$('#d2')];setDie(d[0],S.d[0],1);setDie(d[1],S.d[1],1);d.forEach(e=>{e.classList.remove('roll');void e.offsetWidth;e.classList.add('roll')})}
function place(){let b=$('#bd'),w=b.clientWidth,k=w*.034,o=[[-1,-1],[1,-1],[-1,1],[1,1],[0,0],[0,-1.3]];
 S.p.forEach((p,i)=>{let c=cells[D[i]],e=$('#k'+i);if(!c||!e)return;e.style.left=c.offsetLeft+c.offsetWidth/2-k/2+o[i][0]*w*.011+'px';e.style.top=c.offsetTop+c.offsetHeight/2-k/2+o[i][1]*w*.011+'px';e.style.display=p.out?'none':'';e.classList.toggle('me',i==S.t&&S.win==null)})}
function render(){if(!S||!built)return;
 if(S.rc!=lastRc){S.rc?tumble():(setDie($('#d1'),1),setDie($('#d2'),1));lastRc=S.rc}if(S.cd&&S.cd.id!=lastCd){lastCd=S.cd.id;showCard(S.cd)}
 cells.forEach((c,i)=>{let o=S.o[i];c.classList.toggle('mg',!!(o&&o.mg));c.style.boxShadow=o?`inset 0 0 0 .4cqw ${S.p[o.o].c}`:'';let bd=c.querySelector('.bd');if(bd)bd.innerHTML=o&&o.h?(o.h==5?'<u class="ht"></u>':'<u></u>'.repeat(o.h)):''});
 let au=S.au,w=S.ph=='auc'?au.l[au.k]:S.t,p=S.p[w],can=me<0||w==me,bt='',btn=(a,t,x)=>`<button onclick="send('${a}'${x!=null?','+x:''})">${t}</button>`;
 if(S.win!=null)$('#st').innerHTML='🏆 '+S.p[S.win].n+' wins!';
 else{let st=`<span style="color:${p.c}">${p.e} ${p.n}</span>${can?"'s turn":" is playing…"}`;
  if(S.tr){let t=S.tr,ds=l=>l.map(i=>B[i][0]).join(', ')||'nothing';st=`🤝 ${S.p[t.a].n} offers ${ds(t.pa)}${t.ma?' +$'+t.ma:''} for ${ds(t.pb)}${t.mb?' +$'+t.mb:''}`;
   if(me<0||me==t.b)bt=btn('tacc','Accept')+btn('tdec','Decline');else if(me==t.a)bt=btn('tdec','Cancel offer')}
  else if(S.ph=='auc'){st=`🔨 Auction: ${B[au.i][0]}<br>Bid $${au.bid}${au.who>=0?' by '+S.p[au.who].n:''} · ${p.e} ${p.n}'s call`;if(can)bt=btn('bid','+$10',10)+btn('bid','+$50',50)+btn('bid','+$100',100)+btn('pass','Pass')}
  else if(can){if(S.ph=='roll'){bt=btn('roll','🎲 Roll'+(p.jail?' (Jail)':''));if(p.jail){bt+=btn('pj','Pay $50');if(p.gf)bt+=btn('uj','Use card')}}
   if(S.ph=='buy')bt=btn('buy','Buy '+B[S.buy][0]+' $'+B[S.buy][2])+btn('skip','Auction');
   if(S.ph=='end')bt=btn('end','End turn ➜');
   if(S.ph=='debt'){st+=` owes $${Math.max(0,-p.m)}`;bt=(p.m>=0?btn('cont','Continue'):'')+btn('bk','Bankrupt')}
   if(S.ph=='roll'||S.ph=='end')bt+='<button onclick="tradeUI()">🤝 Trade</button>'}
  $('#st').innerHTML=st}
 $('#bt').innerHTML=bt;$('#lg').innerHTML=S.log.slice(-5).map(x=>'<div>'+x+'</div>').join('');
 $('#side').innerHTML='<div class="sh">MONOPOLY</div>'+S.p.map((q,i)=>`<div class="pl ${i==S.t&&S.win==null?'on':''} ${q.out?'out':''}"><h3><s style="--c:${q.c}">${q.e}</s>${q.n}${i==me?' (you)':''}${q.gf?' 🎟️'+q.gf:''}<span>$${q.m}</span></h3><div class="pr">${B.map((b,j)=>S.o[j]&&S.o[j].o==i?`<i style="background:${b[3]||'#555'}${S.o[j].mg?';opacity:.3':''}" title="${b[0]}"></i>`:'').join('')}</div></div>`).join('')+'<div class="hint">Tip: on your turn click one of your squares to build, sell, mortgage or unmortgage.</div>';
 place()}
                                                                                                                                                                                                    
