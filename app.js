const $=id=>document.getElementById(id);
const CK="g100_customer",AK="g100_admin";
let state=null,selected=new Set();

function customer(){try{return JSON.parse(localStorage.getItem(CK)||"null")}catch{return null}}
function admin(){return localStorage.getItem(AK)||""}
function toast(m){const e=$("toast");e.textContent=m;e.classList.remove("hidden");clearTimeout(e.t);e.t=setTimeout(()=>e.classList.add("hidden"),3000)}
async function api(path,opt={}){const h={"content-type":"application/json",...(opt.headers||{})};if(admin()&&path.startsWith("/admin/"))h.authorization=`Bearer ${admin()}`;const r=await fetch("/api"+path,{...opt,headers:h,cache:"no-store"});let b={};try{b=await r.json()}catch{}if(!r.ok)throw new Error(b.error||"Request failed");return b}
function me(){const c=customer();return c&&state?state.queue.find(x=>x.id===c.id):null}
function secs(q){if(!q?.turn_started_at)return 0;return Math.max(0,Math.ceil((new Date(q.turn_started_at).getTime()+900000-Date.now())/1000))}
function ft(s){return String(Math.floor(s/60)).padStart(2,"0")+":"+String(s%60).padStart(2,"0")}
function nums(s){try{const a=JSON.parse(s||"[]");return Array.isArray(a)?a:[]}catch{return[]}}
function esc(s){return String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]))}

function render(){
 if(!state)return;
 $("count").textContent=`${state.squares.length} / 100`;
 const m=me(),active=state.queue.find(x=>x.status==="active");
 $("turn").innerHTML=m?.status==="active"?`<b>Your turn: ${ft(secs(m))}</b>`:active?`${esc(active.name)} is choosing now.`:"Board is open.";
 $("customerStatus").textContent=m?`Signed in as ${m.name} — ${m.status}`:"";
 $("queue").innerHTML=state.queue.length?state.queue.map((q,i)=>`<div class="queue-row ${q.status==="active"?"active":""}"><span>${i+1}. ${esc(q.name)}</span><span>${q.status==="active"?ft(secs(q)):q.status}</span></div>`).join(""):"No customers yet.";

 const top=nums(state.board.top_numbers),left=nums(state.board.left_numbers),claimed=new Map(state.squares.map(s=>[+s.idx,s])),c=customer();
 let html='<div class="grid"><div class="corner">HOME/AWAY</div>';
 for(let x=0;x<10;x++)html+=`<div class="num">${top.length===10?top[x]:"-"}</div>`;
 for(let r=0;r<10;r++){html+=`<div class="num">${left.length===10?left[r]:"-"}</div>`;for(let col=0;col<10;col++){const i=r*10+col,s=claimed.get(i);let cl="cell";if(s)cl+=" claimed";if(s&&c&&s.customer_id===c.id)cl+=" mine";if(selected.has(i))cl+=" selected";html+=`<div class="${cl}" data-i="${i}">${s?`<b>${esc(s.owner_name)}</b><small>${esc(s.customization||"")}</small>`:i+1}</div>`}}
 html+="</div>";$("board").innerHTML=html;
 document.querySelectorAll(".cell").forEach(el=>el.onclick=()=>{const i=+el.dataset.i,s=claimed.get(i);if(s&&admin())return editSquare(i,s);if(!s&&m?.status==="active"){selected.has(i)?selected.delete(i):selected.add(i);render()}});
 $("adminPanel").classList.toggle("hidden",!admin());
 if(admin()){ $("topTeam").value=state.board.top_team||"";$("leftTeam").value=state.board.left_team||"";}
}

async function refresh(){try{state=await api("/state");render()}catch(e){toast(e.message)}}
$("join").onclick=async()=>{try{const o=await api("/join",{method:"POST",body:JSON.stringify({name:$("name").value,contact:$("contact").value})});localStorage.setItem(CK,JSON.stringify(o.customer));state=o.state;selected.clear();render();toast(o.returning?"Welcome back":"Joined waiting list")}catch(e){toast(e.message)}};
$("confirm").onclick=async()=>{if(!selected.size)return toast("Select at least one square");const c=customer();try{const o=await api("/confirm",{method:"POST",body:JSON.stringify({customer_id:c.id,token:c.token,picks:[...selected].map(idx=>({idx,customization:$("custom").value}))})});selected.clear();state=o.state;render();toast("Squares confirmed")}catch(e){toast(e.message)}};
$("adminLogin").onclick=async()=>{try{const o=await api("/admin/login",{method:"POST",body:JSON.stringify({email:$("adminEmail").value,password:$("adminPassword").value})});localStorage.setItem(AK,o.token);render();toast("Admin signed in")}catch(e){toast(e.message)}};
async function post(p,d={}){const o=await api(p,{method:"POST",body:JSON.stringify(d)});if(o.state)state=o.state;render();return o}
$("saveTeams").onclick=async()=>{try{await post("/admin/teams",{top_team:$("topTeam").value,left_team:$("leftTeam").value});toast("Saved")}catch(e){toast(e.message)}};
$("randomize").onclick=async()=>{const sh=()=>{const a=[0,1,2,3,4,5,6,7,8,9];for(let i=9;i;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};try{await post("/admin/numbers",{top_numbers:sh(),left_numbers:sh()});toast("Randomized")}catch(e){toast(e.message)}};
$("skip").onclick=async()=>{try{await post("/admin/skip");toast("Skipped")}catch(e){toast(e.message)}};
$("lock").onclick=async()=>{try{await post("/admin/lock");toast("Locked")}catch(e){toast(e.message)}};
$("reset").onclick=async()=>{if(confirm("Reset entire board?"))try{await post("/admin/reset");localStorage.removeItem(CK);selected.clear();toast("Reset")}catch(e){toast(e.message)}};
$("logout").onclick=()=>{localStorage.removeItem(AK);render();toast("Logged out")};
async function editSquare(i,s){const owner=prompt(`Owner for square ${i+1}`,s.owner_name||"");if(owner===null)return;if(!owner.trim()){if(confirm("Clear this square?"))await post("/admin/square",{idx:i,clear:true});return}const customization=prompt("Customization",s.customization||"")??"";await post("/admin/square",{idx:i,owner_name:owner,customization})}
refresh();setInterval(refresh,3000);
