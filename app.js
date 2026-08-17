/* Limitless Pipeline — local-first conference CRM */
"use strict";

/* ---------- taxonomy ---------- */
const TAGS = {
  capital:"LP capital", debt:"Debt / lending", dealflow:"Deal flow", kp:"KP / balance sheet",
  am:"Asset management", pm:"Property mgmt", build:"Construction / dev", coliving:"Coliving",
  str:"STR / MTR", vi:"Vertical integration", equity:"GP equity partner", cap:"Capital raising",
  cpa:"Tax / CPA", legal:"Securities / legal", ins:"Insurance", x1031:"1031 / QI",
  sdira:"SDIRA / custodian", mktg:"Marketing / brand", tech:"Tech / AI", land:"Land / lots"
};
const ROLES = ["LP investor","Key Principal","GP / Sponsor","Asset manager","Lender","Operator","Coliving","Vendor","Broker","Other"];
const ALLOCS = ["<25k","25–50k","50–100k","100–250k","250k+","Dodged ❓"];
const QUALS  = [["accredited","Accredited ✓"],["deploying","Deploying now"],["dm","Other decision-makers"],["wantsdeals","Wants deal flow"]];
const TEMPS  = [["auto","Auto"],["hot","🔥 Hot"],["warm","Warm"],["info","Info"],["dq","DQ"]];
const NEXTS  = [["none","None"],["booked","📅 Booked"],["paused","Paused"],["dq","DQ"]];

/* ---------- state ---------- */
let contacts = JSON.parse(localStorage.getItem("lx_contacts")||"[]");
let settings = Object.assign({myName:"Alex",myPhone:"+14163000311",cardUrl:"https://alekjacobi-grr.github.io/meet-alex/card.html"}, JSON.parse(localStorage.getItem("lx_settings")||"{}"));
let editing = null;          // contact being edited (object) or null
let currentId = null;        // detail view id
let filterTemp = null, filterRole = null;
const $ = id => document.getElementById(id);
const save = () => localStorage.setItem("lx_contacts", JSON.stringify(contacts));
const uid = () => Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const esc = s => (s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

function toast(msg, ok=true){ const t=$("toast"); t.textContent=msg; t.style.background=ok?"#065f46":"#7f1d1d";
  t.style.display="block"; clearTimeout(t._h); t._h=setTimeout(()=>t.style.display="none",2200); }

/* ---------- IndexedDB for audio ---------- */
let db;
const dbReady = new Promise(res=>{ const r=indexedDB.open("lx_audio",2);
  r.onupgradeneeded=e=>{ const d=e.target.result; if(!d.objectStoreNames.contains("audio"))d.createObjectStore("audio"); if(!d.objectStoreNames.contains("photo"))d.createObjectStore("photo"); };
  r.onsuccess=e=>{db=e.target.result;res();}; r.onerror=()=>res(); });
async function putAudio(id,blob){ await dbReady; if(!db)return; db.transaction("audio","readwrite").objectStore("audio").put(blob,id); }
async function getAudio(id){ await dbReady; return new Promise(res=>{ if(!db||!id)return res(null);
  const q=db.transaction("audio").objectStore("audio").get(id); q.onsuccess=()=>res(q.result||null); q.onerror=()=>res(null); }); }
async function putPhoto(id,blob){ await dbReady; if(!db)return; db.transaction("photo","readwrite").objectStore("photo").put(blob,id); }
async function getPhoto(id){ await dbReady; return new Promise(res=>{ if(!db||!id)return res(null);
  const q=db.transaction("photo").objectStore("photo").get(id); q.onsuccess=()=>res(q.result||null); q.onerror=()=>res(null); }); }
async function delPhoto(id){ await dbReady; if(!db||!id)return; db.transaction("photo","readwrite").objectStore("photo").delete(id); }
const photoURLs={};  // id -> objectURL cache
async function photoURL(id){ if(!id)return null; if(photoURLs[id])return photoURLs[id]; const b=await getPhoto(id); if(!b)return null; return photoURLs[id]=URL.createObjectURL(b); }
/* downscale to ~1200px so full-width looks sharp but 200 photos stay small (~150KB each) */
function shrinkImage(file){ return new Promise(res=>{ const img=new Image(); img.onload=()=>{ const m=1200, s=Math.min(1,m/Math.max(img.width,img.height));
  const c=document.createElement("canvas"); c.width=Math.round(img.width*s); c.height=Math.round(img.height*s);
  c.getContext("2d").drawImage(img,0,0,c.width,c.height); c.toBlob(b=>res(b||file),"image/jpeg",0.8); };
  img.onerror=()=>res(file); img.src=URL.createObjectURL(file); }); }

/* ---------- nav ---------- */
function show(name){
  document.querySelectorAll(".screen").forEach(s=>s.classList.remove("active"));
  $("scr-"+name).classList.add("active");
  document.querySelectorAll("nav button").forEach(b=>b.classList.remove("on"));
  const nb=$("nav-"+name); if(nb) nb.classList.add("on");
  if(name==="people") renderPeople();
  if(name==="matches") renderMatches();
  if(name==="followup") renderFollowup();
  if(name==="qr") renderQR();
  if(name==="settings") loadSettingsForm();
  window.scrollTo(0,0);
}

/* ---------- scoring ---------- */
function temperature(c){
  if(c.temp && c.temp!=="auto") return c.temp;
  const gaveRange = c.alloc && c.alloc!=="Dodged ❓";
  if(gaveRange && (c.quals||[]).includes("deploying")) return "hot";
  if(gaveRange) return "hot";
  if((c.needs||[]).length || (c.roles||[]).length || (c.transcript||"").length>40) return "warm";
  return "info";
}
const tempIcon = t => t==="hot"?"🔥":t==="warm"?"🌤":t==="dq"?"🚫":"ℹ️";

/* ---------- people list ---------- */
function renderPeople(){
  const q=($("search").value||"").toLowerCase();
  const counts={hot:0,warm:0,info:0};
  contacts.forEach(c=>{const t=temperature(c); if(counts[t]!==undefined)counts[t]++;});
  $("stHot").textContent=counts.hot; $("stWarm").textContent=counts.warm; $("stInfo").textContent=counts.info;
  $("countPill").textContent=contacts.length;

  // filter chips
  const fc=$("filterChips"); fc.innerHTML="";
  [["hot","🔥 Hot"],["warm","Warm"],["info","Info"],["booked","📅 Booked"]].forEach(([k,l])=>{
    const el=document.createElement("div"); el.className="chip"+(filterTemp===k?" on":""); el.textContent=l;
    el.onclick=()=>{filterTemp=filterTemp===k?null:k; renderPeople();}; fc.appendChild(el); });
  ROLES.slice(0,6).forEach(r=>{ const el=document.createElement("div");
    el.className="chip"+(filterRole===r?" on":""); el.textContent=r;
    el.onclick=()=>{filterRole=filterRole===r?null:r; renderPeople();}; fc.appendChild(el); });

  const order={hot:0,warm:1,info:2,dq:3};
  let list=[...contacts].sort((a,b)=>(order[temperature(a)]-order[temperature(b)])||(b.updatedAt-a.updatedAt));
  if(filterTemp==="booked") list=list.filter(c=>c.nextStep==="booked");
  else if(filterTemp) list=list.filter(c=>temperature(c)===filterTemp);
  if(filterRole) list=list.filter(c=>(c.roles||[]).includes(filterRole));
  if(q) list=list.filter(c=>JSON.stringify(c).toLowerCase().includes(q));

  const box=$("peopleList"); box.innerHTML="";
  if(!list.length){ box.innerHTML=`<div class="empty">No people yet.<br>Tap <b>＋</b> after every handshake —<br>name, voice note, done.</div>`; return; }
  list.forEach(c=>{
    const t=temperature(c);
    const el=document.createElement("div"); el.className="card person";
    el.innerHTML=`<div class="avatar">${esc((c.name||"?").split(" ").map(w=>w[0]).slice(0,2).join("").toUpperCase())}</div>
      <div style="flex:1;min-width:0">
        <div class="pname">${esc(c.name)||"Unnamed"} ${c.nextStep==="booked"?"📅":""}</div>
        <div class="psub">${esc([c.company,(c.roles||[])[0],c.alloc].filter(Boolean).join(" · "))}</div>
        <div class="ptags">${(c.has||[]).slice(0,3).map(t=>`<span class="tag has">has ${esc(TAGS[t]||t)}</span>`).join("")}
        ${(c.needs||[]).slice(0,3).map(t=>`<span class="tag needs">needs ${esc(TAGS[t]||t)}</span>`).join("")}</div>
      </div><div class="temp">${tempIcon(t)}</div>`;
    el.onclick=()=>openDetail(c.id);
    box.appendChild(el);
    if(c.photoId){ photoURL(c.photoId).then(u=>{ if(!u)return; const av=el.querySelector(".avatar"); av.style.backgroundImage=`url(${u})`; av.classList.add("hasphoto"); }); }
  });
}
$("search").addEventListener("input",renderPeople);

/* ---------- chips helpers ---------- */
function chipSet(boxId, items, sel, multi=true, cls=""){
  const box=$(boxId); box.innerHTML="";
  items.forEach(it=>{
    const [key,label]=Array.isArray(it)?it:[it,it];
    const el=document.createElement("div");
    el.className="chip "+cls+(sel.includes(key)?" on":"");
    el.textContent=label; el.dataset.key=key;
    el.onclick=()=>{
      if(multi){ const i=sel.indexOf(key); i>=0?sel.splice(i,1):sel.push(key); }
      else { sel.length=0; sel.push(key); }
      chipSet(boxId,items,sel,multi,cls);
    };
    box.appendChild(el);
  });
}

/* ---------- capture form ---------- */
let form; // working copy
function blankForm(){ return {id:null,name:"",phone:"",email:"",company:"",title:"",url:"",roles:[],has:[],needs:[],
  alloc:"",quals:[],temp:"auto",nextStep:"none",personal:"",referredBy:"",transcript:"",summary:"",audioId:null,photoId:null}; }

function newCapture(){ editing=null; form=blankForm(); fillForm(); $("capTitle").textContent="New Person";
  $("delBtn").style.display="none"; show("capture"); setTimeout(()=>$("f-name").focus(),50); }

function editCurrent(){ const c=contacts.find(x=>x.id===currentId); if(!c)return;
  editing=c; form=JSON.parse(JSON.stringify(c)); fillForm();
  $("capTitle").textContent="Edit"; $("delBtn").style.display="block"; show("capture"); }

function fillForm(){
  $("f-name").value=form.name; $("f-phone").value=form.phone; $("f-email").value=form.email||"";
  $("f-company").value=form.company; $("f-transcript").value=form.transcript;
  $("f-title").value=form.title||""; $("f-url").value=form.url||"";
  $("f-personal").value=form.personal; $("f-referredBy").value=form.referredBy;
  chipSet("roleChips",ROLES,form.roles);
  chipSet("hasChips",Object.entries(TAGS),form.has,true,"ok");
  chipSet("needsChips",Object.entries(TAGS),form.needs,true,"warm");
  chipSet("allocChips",ALLOCS,form._allocArr=[form.alloc].filter(Boolean),false,"hot");
  chipSet("qualChips",QUALS,form.quals,true,"ok");
  chipSet("tempChips",TEMPS,form._tempArr=[form.temp],false);
  const seg=$("nextSeg"); seg.innerHTML="";
  NEXTS.forEach(([k,l])=>{ const b=document.createElement("button");
    b.className=form.nextStep===k?"on":""; b.textContent=l;
    b.onclick=()=>{form.nextStep=k; fillFormNextOnly();}; seg.appendChild(b); });
  renderAudioSlot(); renderPhotoPreview();
}
async function renderPhotoPreview(){ const box=$("photoBox"); const u=form&&form.photoId?await photoURL(form.photoId):null;
  box.style.backgroundImage=u?`url(${u})`:""; box.style.borderStyle=u?"solid":"dashed"; $("photoHint").style.display=u?"none":"flex";
  $("photoRemove").style.display=u?"inline-flex":"none"; }
async function onPhotoPicked(){ const i=$("photoInput"); const f=i.files&&i.files[0]; if(!f)return;
  toast("Adding photo…");
  try{ const blob=await shrinkImage(f); form.photoId=form.photoId||uid(); delete photoURLs[form.photoId]; await putPhoto(form.photoId,blob); await renderPhotoPreview(); toast("Photo added ✓"); }
  catch(e){ toast("Photo failed: "+e.message,false); }
  i.value=""; }
$("photoInput").addEventListener("change",onPhotoPicked);
function pickPhoto(){ $("photoInput").click(); }
async function removePhoto(){ if(form.photoId){ await delPhoto(form.photoId); delete photoURLs[form.photoId]; form.photoId=null; renderPhotoPreview(); } }
function fillFormNextOnly(){ [...$("nextSeg").children].forEach((b,i)=>b.className=form.nextStep===NEXTS[i][0]?"on":""); }

function harvestForm(){
  form.name=$("f-name").value.trim(); form.phone=$("f-phone").value.trim();
  form.email=$("f-email").value.trim(); form.company=$("f-company").value.trim();
  form.title=$("f-title").value.trim(); form.url=$("f-url").value.trim();
  form.transcript=$("f-transcript").value; form.personal=$("f-personal").value.trim();
  form.referredBy=$("f-referredBy").value.trim();
  form.alloc=form._allocArr[0]||""; form.temp=form._tempArr[0]||"auto";
  delete form._allocArr; delete form._tempArr;
}
function saveContact(){
  stopAll(); harvestForm();
  if(!form.name && !form.transcript){ toast("Add at least a name or a note", false); return; }
  form.updatedAt=Date.now();
  if(editing){ Object.assign(editing, form); }
  else { form.id=uid(); form.createdAt=Date.now(); contacts.push(form); }
  save(); toast("Saved ✓"); show("people");
}
function cancelCapture(){ stopAll(); show(editing?"detail":"people"); }
function deleteContact(){ if(!editing)return; if(!confirm("Delete "+(editing.name||"this person")+"?"))return;
  if(editing.photoId) delPhoto(editing.photoId);
  contacts=contacts.filter(c=>c.id!==editing.id); save(); toast("Deleted"); show("people"); }

/* ---------- imports: vCard (Blinq / any digital card) + pasted text ---------- */
function importVcf(){ const i=$("vcfInput"); i.value=""; i.onchange=async()=>{ const f=i.files[0]; if(!f)return;
  applyVcf(await f.text()); }; i.click(); }
function decodeQP(s){ return s.replace(/=\r?\n/g,"").replace(/=([0-9A-F]{2})/g,(m,h)=>String.fromCharCode(parseInt(h,16))); }
function applyVcf(text){
  text=text.replace(/\r?\n[ \t]/g,""); // unfold
  const get=(re)=>{ const m=text.match(re); return m?m[1].trim():""; };
  const lines=text.split(/\r?\n/);
  const val=(key)=>{ for(const l of lines){ const m=l.match(new RegExp("^(?:item\\d+\\.)?"+key+"(;[^:]*)?:(.*)$","i")); if(m){ let v=m[2]; if(/ENCODING=QUOTED-PRINTABLE/i.test(m[1]||""))v=decodeQP(v); return v.trim(); } } return ""; };
  const vals=(key)=>lines.filter(l=>new RegExp("^(?:item\\d+\\.)?"+key+"(;|:)","i").test(l)).map(l=>l.replace(/^[^:]*:/,"").trim());
  let fn=val("FN"); const n=val("N");
  if(!fn && n){ const p=n.split(";"); fn=[p[1],p[0]].filter(Boolean).join(" "); }
  const org=val("ORG").split(";")[0], title=val("TITLE");
  const tels=vals("TEL"), emails=vals("EMAIL"), urls=vals("URL");
  const note=val("NOTE");
  if(fn && !form.name) form.name=fn;
  if(org && !form.company) form.company=org;
  if(title && !form.title) form.title=title;
  if(tels.length && !form.phone) form.phone=tels[0];
  if(emails.length && !form.email) form.email=emails[0];
  if(urls.length && !form.url) form.url=urls[0];
  if(note) form.transcript=(form.transcript?form.transcript+"\n":"")+"[card note] "+note;
  const t=form.transcript; form._allocArr=[form.alloc].filter(Boolean); form._tempArr=[form.temp]; fillForm(); $("f-transcript").value=t;
  toast(fn?("Imported "+fn+" ✓"):"Contact imported ✓");
}
async function pasteFill(){
  let txt=""; try{ txt=await navigator.clipboard.readText(); }catch(e){}
  if(!txt){ txt=prompt("Paste their text here:")||""; }
  if(!txt) return;
  if(/BEGIN:VCARD/i.test(txt)){ applyVcf(txt); return; }
  harvestForm();
  const grab=(re)=>{ const m=txt.match(re); return m?m[1].trim():""; };
  const name=grab(/name\s*[:\-–]\s*([^\n\/|]+)/i), company=grab(/(?:company|co\.?|firm)\s*[:\-–]\s*([^\n\/|]+)/i);
  const email=grab(/([\w.+-]+@[\w-]+\.[\w.-]+)/), phone=grab(/(\+?\d[\d\s().-]{8,}\d)/);
  const url=grab(/(https?:\/\/[^\s]+|linkedin\.com\/[^\s]+|blinq\.me\/[^\s]+)/i);
  if(name&&!form.name)form.name=name; if(company&&!form.company)form.company=company;
  if(email&&!form.email)form.email=email; if(phone&&!form.phone)form.phone=phone; if(url&&!form.url)form.url=url;
  if(!name&&!company&&!email&&!phone){ form.transcript=(form.transcript?form.transcript+"\n":"")+txt; }
  const t=form.transcript; form._allocArr=[form.alloc].filter(Boolean); form._tempArr=[form.temp]; fillForm(); $("f-transcript").value=t;
  toast("Filled from text ✓");
}

/* ---------- voice: dictation + recording ---------- */
let mode="dictate", recog=null, recording=false, mediaRec=null, mediaChunks=[], mediaStream=null;
function setMode(m){ stopAll(); mode=m;
  $("modeDictate").className=m==="dictate"?"on":""; $("modeRecord").className=m==="record"?"on":"";
  $("recStatus").textContent = m==="dictate" ? "Tap to dictate a voice note about this person"
    : "Tap to record the live conversation (audio saved to their record)"; }

function toggleCapture(){ recording ? stopAll() : (mode==="dictate"?startDictate():startRecord()); }

function startDictate(){
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SR){ $("recStatus").textContent="Live dictation unavailable — tap the text box and use the keyboard 🎙 instead."; return; }
  recog=new SR(); recog.continuous=true; recog.interimResults=true; recog.lang="en-US";
  let base=$("f-transcript").value;
  recog.onresult=e=>{ let fin="",inter="";
    for(let i=0;i<e.results.length;i++){ const r=e.results[i]; (r.isFinal?fin+=r[0].transcript+" ":inter+=r[0].transcript); }
    $("f-transcript").value=(base?base.trim()+" ":"")+fin+inter; };
  recog.onerror=ev=>{ $("recStatus").textContent="Dictation error ("+ev.error+") — keyboard 🎙 always works."; setRec(false); };
  recog.onend=()=>{ if(recording){ try{recog.start();}catch(e){setRec(false);} } };
  try{ recog.start(); setRec(true); $("recStatus").textContent="Listening… talk naturally. Tap to stop."; }
  catch(e){ $("recStatus").textContent="Couldn't start dictation — use keyboard 🎙."; }
}

async function startRecord(){
  try{
    mediaStream=await navigator.mediaDevices.getUserMedia({audio:true});
    const mime=MediaRecorder.isTypeSupported("audio/mp4")?"audio/mp4":
               MediaRecorder.isTypeSupported("audio/webm")?"audio/webm":"";
    mediaRec=new MediaRecorder(mediaStream, mime?{mimeType:mime}:{});
    mediaChunks=[];
    mediaRec.ondataavailable=e=>e.data.size&&mediaChunks.push(e.data);
    mediaRec.onstop=async()=>{
      const blob=new Blob(mediaChunks,{type:mediaRec.mimeType||"audio/mp4"});
      form.audioId=form.audioId||uid(); await putAudio(form.audioId,blob);
      renderAudioSlot(); toast("Audio saved ✓");
    };
    mediaRec.start(); setRec(true);
    $("recStatus").textContent="● Recording conversation… tap to stop.";
  }catch(e){ $("recStatus").textContent="Mic permission needed — allow it in Settings › Safari."; }
}

function setRec(on){ recording=on; $("micBtn").classList.toggle("rec",on); if(!on)$("micBtn").textContent=mode==="dictate"?"🎙":"⏺"; else $("micBtn").textContent="■"; }
function stopAll(){ if(recog){try{recording=false;recog.stop();}catch(e){}}
  if(mediaRec&&mediaRec.state!=="inactive"){try{mediaRec.stop();}catch(e){}}
  if(mediaStream){mediaStream.getTracks().forEach(t=>t.stop());mediaStream=null;}
  setRec(false);
  $("recStatus").textContent= mode==="dictate"?"Tap to dictate a voice note about this person":"Tap to record the live conversation"; }

async function renderAudioSlot(){
  const slot=$("audioSlot"); slot.innerHTML="";
  if(!form||!form.audioId) return;
  const blob=await getAudio(form.audioId);
  if(blob){ const a=document.createElement("audio"); a.controls=true; a.src=URL.createObjectURL(blob); slot.appendChild(a); }
}

/* ---------- buy box ---------- */
const BUYBOX = `Our buy box — so we don't waste each other's time:

MARKETS
Primary: West Texas, DFW & surrounding, Houston, North Carolina, Huntsville AL
Secondary/expansion: Orlando, coastal South Carolina, Georgia major metros, Tennessee

ASSET
Multifamily only. Class A, B, C (stabilized to heavy value-add). Execution and basis matter more than class. Typically under ~500 units (small MF ok if it pencils).

STRUCTURES
Traditional syndication · Seller finance / family office capital · Creative (SubTo, seller carry, Morby-style, hybrids)

WHAT TO SEND (minimum)
• Price & units
• T-12 or in-place NOI
• Rent upside + comps
• CapEx + timeline
• Financing assumptions
• Seller motivation (why now)

We underwrite business plans, not just properties — the seller story and execution path matter.`;
function shareBuyBox(){
  if(navigator.share){ navigator.share({text:BUYBOX}).catch(()=>{}); }
  else navigator.clipboard.writeText(BUYBOX).then(()=>toast("Buy box copied ✓"));
}

/* ---------- AI parse ---------- */
async function aiParse(){
  harvestForm();
  if(!settings.apiKey){ toast("Add your API key in Settings first", false); show("settings"); return; }
  if(!form.transcript || form.transcript.length<10){ toast("Dictate or type a note first", false); return; }
  $("aiBtn").textContent="✨ Thinking…"; $("aiBtn").disabled=true;
  try{
    const sys=`You extract structured CRM data from a voice note taken at a real-estate investor conference. Reply with ONLY a JSON object, no markdown. Keys:
name (string, if mentioned), company (string), roles (array from: ${ROLES.join(", ")}),
has (array of tag ids they OFFER, from: ${Object.keys(TAGS).join(",")}),
needs (array of tag ids they're LOOKING FOR, same ids),
alloc (one of: ${ALLOCS.join(" | ")} — only if an investment amount/range was signaled; "Dodged ❓" if they avoided the money question),
quals (array from: accredited, deploying, dm, wantsdeals),
temp (hot|warm|info — hot only if they gave an allocation signal or clear intent),
personal (short string: any personal detail like family/city/hobby),
summary (max 2 sentences, punchy, who they are + the opportunity).
Tag meanings: ${Object.entries(TAGS).map(([k,v])=>k+"="+v).join("; ")}
Context — Alex's buy box: multifamily only, <500 units, stabilized to heavy value-add, in West TX / DFW / Houston / North Carolina / Huntsville AL (expansion: Orlando, coastal SC, GA metros, TN); creative structures welcome (SubTo, seller carry, seller finance). If the note mentions a specific deal or deal source, say in the summary whether it fits the buy box.`;
    const r=await fetch("https://api.anthropic.com/v1/messages",{method:"POST",headers:{
      "content-type":"application/json","x-api-key":settings.apiKey,
      "anthropic-version":"2023-06-01","anthropic-dangerous-direct-browser-access":"true"},
      body:JSON.stringify({model:settings.model||"claude-haiku-4-5",max_tokens:600,system:sys,
        messages:[{role:"user",content:"Voice note: "+form.transcript+(form.name?("\n(Name field already says: "+form.name+")"):"")}]})});
    if(!r.ok) throw new Error("API "+r.status);
    const data=await r.json();
    let txt=(data.content||[]).map(b=>b.text||"").join("");
    const m=txt.match(/\{[\s\S]*\}/); if(!m) throw new Error("no JSON");
    const p=JSON.parse(m[0]);
    if(p.name&&!form.name)form.name=p.name;
    if(p.company&&!form.company)form.company=p.company;
    ["roles","has","needs","quals"].forEach(k=>{ (p[k]||[]).forEach(v=>{ if(!form[k].includes(v))form[k].push(v); }); });
    if(p.alloc&&ALLOCS.includes(p.alloc)&&!form.alloc)form.alloc=p.alloc;
    if(p.temp&&form.temp==="auto")form.temp=p.temp;
    if(p.personal&&!form.personal)form.personal=p.personal;
    if(p.summary)form.summary=p.summary;
    form._allocArr=[form.alloc].filter(Boolean); form._tempArr=[form.temp];
    const t=$("f-transcript").value; fillForm(); $("f-transcript").value=t;
    toast("Details extracted ✓");
  }catch(e){ toast("AI parse failed: "+e.message, false); }
  $("aiBtn").textContent="✨ AI: extract details from note"; $("aiBtn").disabled=false;
}

/* ---------- detail ---------- */
async function openDetail(id){
  currentId=id; const c=contacts.find(x=>x.id===id); if(!c)return;
  $("dName").textContent=c.name||"Unnamed";
  const t=temperature(c);
  const my=settings.myName||"me";
  const pu=c.photoId?await photoURL(c.photoId):null;
  let html=`${pu?`<img src="${pu}" style="display:block;width:100%;height:auto;max-height:70vh;object-fit:cover;border-radius:14px;margin-bottom:10px;border:1px solid var(--line)">`:""}<div class="card">
    <div style="display:flex;justify-content:space-between;align-items:center">
      <div><b>${esc(c.company||"")}</b> <span class="psub">${esc([c.title,(c.roles||[]).join(", ")].filter(Boolean).join(" · "))}</span>
        ${c.url?`<div class="psub"><a href="${esc(/^https?:/.test(c.url)?c.url:"https://"+c.url)}" target="_blank" style="color:var(--acc2)">${esc(c.url)}</a></div>`:""}
        ${c.email?`<div class="psub">${esc(c.email)}</div>`:""}</div>
      <div style="font-size:22px">${tempIcon(t)}</div></div>
    ${c.summary?`<p class="note aiflag">✨ ${esc(c.summary)}</p>`:""}
    ${c.alloc?`<p class="note"><b>Allocation signal:</b> ${esc(c.alloc)}</p>`:""}
    ${(c.quals||[]).length?`<p class="note">${c.quals.map(q=>({accredited:"Accredited ✓",deploying:"Deploying now",dm:"Other decision-makers",wantsdeals:"Wants deal flow"}[q]||q)).join(" · ")}</p>`:""}
    ${c.personal?`<p class="note">💬 ${esc(c.personal)}</p>`:""}
    ${c.referredBy?`<p class="note">Met via: ${esc(c.referredBy)}</p>`:""}
    <div class="ptags">${(c.has||[]).map(t=>`<span class="tag has">has ${esc(TAGS[t]||t)}</span>`).join("")}
    ${(c.needs||[]).map(t=>`<span class="tag needs">needs ${esc(TAGS[t]||t)}</span>`).join("")}</div>
  </div>`;
  html+=`<div class="row" style="margin-bottom:10px">
    ${c.phone?`<a class="btn sec" style="text-decoration:none" href="sms:${encodeURIComponent(c.phone)}">💬 Text</a>`:""}
    ${c.phone?`<a class="btn sec" style="text-decoration:none" href="tel:${encodeURIComponent(c.phone)}">📞 Call</a>`:""}
    <a class="btn sec" style="text-decoration:none" href="${esc(settings.cal||"book.html")}" target="_blank">📅 Book</a>
  </div>`;
  const ms=matchesFor(c);
  if(ms.length){ html+=`<h2>Matches (${ms.length})</h2>`+ms.map(m=>matchCard(m)).join(""); }
  if(c.transcript) html+=`<h2>Voice note</h2><div class="card"><p style="font-size:14px;line-height:1.55;color:#c7d2e2">${esc(c.transcript)}</p><div id="dAudio"></div></div>`;
  $("detailBody").innerHTML=html;
  show("detail"); document.querySelectorAll("nav button").forEach(b=>b.classList.remove("on"));
  if(c.audioId){ const blob=await getAudio(c.audioId);
    if(blob&&$("dAudio")){ const a=document.createElement("audio"); a.controls=true; a.src=URL.createObjectURL(blob); $("dAudio").appendChild(a); } }
}
function copyCal(e){ /* just follows link */ }

/* ---------- matching ---------- */
function matchesFor(c){
  const out=[];
  contacts.forEach(o=>{ if(o.id===c.id)return;
    const aNeeds=(c.needs||[]).filter(t=>(o.has||[]).includes(t));
    const bNeeds=(o.needs||[]).filter(t=>(c.has||[]).includes(t));
    if(aNeeds.length||bNeeds.length) out.push({a:c,b:o,aNeeds,bNeeds});
  });
  return out;
}
function allMatches(){
  const seen=new Set(), out=[];
  contacts.forEach(c=>matchesFor(c).forEach(m=>{
    const key=[m.a.id,m.b.id].sort().join("|");
    if(!seen.has(key)){ seen.add(key); out.push(m); }
  }));
  return out;
}
function introText(m){
  const my=settings.myName||"Alex";
  const parts=[];
  if(m.aNeeds.length) parts.push(`${firstName(m.b.name)} ${m.b.company?("("+m.b.company+") "):""}covers ${m.aNeeds.map(t=>TAGS[t]||t).join(" + ")} — exactly what you mentioned, ${firstName(m.a.name)}`);
  if(m.bNeeds.length) parts.push(`${firstName(m.a.name)} ${m.a.company?("("+m.a.company+") "):""}covers ${m.bNeeds.map(t=>TAGS[t]||t).join(" + ")}${m.aNeeds.length?" too":""}, ${firstName(m.b.name)}`);
  return `Hey ${firstName(m.a.name)} & ${firstName(m.b.name)} — ${my} here from Limitless. You two should talk: ${parts.join(". ")}. I'll let you take it from here 🤝`;
}
const firstName=n=>(n||"").split(" ")[0]||"there";
function matchCard(m){
  const nums=[m.a.phone,m.b.phone].filter(Boolean).map(p=>p.replace(/[^\d+]/g,""));
  const smsHref= nums.length===2 ? `sms:${nums.join(",")}&body=${encodeURIComponent(introText(m))}`
    : nums.length===1 ? `sms:${nums[0]}&body=${encodeURIComponent(introText(m))}` : "";
  const why=[...m.aNeeds.map(t=>`${esc(firstName(m.a.name))} needs <b>${esc(TAGS[t]||t)}</b> ← ${esc(firstName(m.b.name))} has it`),
             ...m.bNeeds.map(t=>`${esc(firstName(m.b.name))} needs <b>${esc(TAGS[t]||t)}</b> ← ${esc(firstName(m.a.name))} has it`)].join("<br>");
  return `<div class="card match"><div class="mnames">${esc(m.a.name||"?")} ↔ ${esc(m.b.name||"?")}</div>
    <div class="mwhy">${why}</div>
    ${smsHref?`<a class="btn small" style="text-decoration:none" href="${smsHref}">💬 Send intro text</a>`:`<span class="note">Add phone numbers to send the intro</span>`}
    <button class="btn small sec" style="margin-left:6px" onclick="copyIntro('${m.a.id}','${m.b.id}')">Copy intro</button></div>`;
}
function copyIntro(aId,bId){
  const a=contacts.find(c=>c.id===aId), b=contacts.find(c=>c.id===bId);
  const m=matchesFor(a).find(x=>x.b.id===bId); if(!m)return;
  navigator.clipboard.writeText(introText(m)).then(()=>toast("Intro copied ✓"));
}
function renderMatches(){
  const ms=allMatches(); $("matchPill").textContent=ms.length;
  $("matchList").innerHTML= ms.length? ms.map(matchCard).join("")
    :`<div class="empty">No matches yet.<br>Tag people with HAS + NEEDS<br>and connections appear here.</div>`;
}

/* ---------- follow-up queue ---------- */
function fuDraft(c){
  const my=settings.myName||"Alex";
  const cal=settings.cal||((settings.cardUrl||location.href.replace(/index\.html.*$/,"")).replace(/card\.html$/,"")+"book.html");
  let t=`Hey ${firstName(c.name)}, it's ${my} — great connecting at Limitless.`;
  if(c.personal) t+=` Loved hearing about ${c.personal.replace(/\.$/,"")}.`;
  const ms=matchesFor(c);
  if(ms.length){ const o=ms[0].b; t+=` Also — you should know ${firstName(o.name)}${o.company?" ("+o.company+")":""}; I think you two can help each other. Happy to intro.`; }
  if(c.nextStep==="booked") t+=` Looking forward to our call — invite coming.`;
  else t+=` Worth a real 20-min conversation. Grab a time that suits you: ${cal}`;
  return t;
}
function renderFollowup(){
  const order={hot:0,warm:1,info:2,dq:3};
  const list=[...contacts].filter(c=>temperature(c)!=="dq")
    .sort((a,b)=>(a.fuSent?1:0)-(b.fuSent?1:0)||order[temperature(a)]-order[temperature(b)]);
  $("fuPill").textContent=list.filter(c=>!c.fuSent).length;
  const box=$("fuList"); box.innerHTML="";
  if(!list.length){ box.innerHTML=`<div class="empty">Nobody to follow up with yet.</div>`; return; }
  list.forEach(c=>{
    const draft=fuDraft(c);
    const el=document.createElement("div"); el.className="card"+(c.fuSent?"":" match");
    el.innerHTML=`<div style="display:flex;align-items:center;gap:8px">
        <div class="pname">${esc(c.name||"Unnamed")} ${tempIcon(temperature(c))}</div>
        ${c.fuSent?'<span class="tag has">sent ✓</span>':""}</div>
      <p class="note" style="margin:8px 0">${esc(draft)}</p>
      <div style="display:flex;gap:8px">
      ${c.phone?`<a class="btn small" style="text-decoration:none" href="sms:${encodeURIComponent(c.phone)}&body=${encodeURIComponent(draft)}" onclick="markSent('${c.id}')">💬 Send</a>`:`<span class="note">no phone —</span>`}
      <button class="btn small sec" onclick="navigator.clipboard.writeText(${JSON.stringify(draft).replace(/"/g,"&quot;")}).then(()=>{markSent('${c.id}');toast('Copied ✓')})">Copy</button>
      </div>`;
    box.appendChild(el);
  });
}
function markSent(id){ const c=contacts.find(x=>x.id===id); if(c){ c.fuSent=true; save(); setTimeout(renderFollowup,400); } }

/* ---------- QR ---------- */
function renderQR(){
  const url=settings.cardUrl || location.href.replace(/index\.html$/,"")+"card.html";
  $("qrUrlLabel").textContent=url;
  try{
    const qr=qrcode(0,"M"); qr.addData(url); qr.make();
    $("qrbox").innerHTML=qr.createSvgTag({cellSize:6,margin:2});
  }catch(e){ $("qrbox").innerHTML="<p style='color:#333'>QR error</p>"; }
}

/* ---------- settings / export ---------- */
function loadSettingsForm(){
  $("s-apikey").value=settings.apiKey||""; $("s-myname").value=settings.myName||"";
  $("s-myphone").value=settings.myPhone||""; $("s-cal").value=settings.cal||"";
  $("s-cardurl").value=settings.cardUrl||"";
}
async function testKey(){
  const k=$("s-apikey").value.trim(); if(!k){ toast("Paste a key first", false); return; }
  toast("Testing…");
  try{ const r=await fetch("https://api.anthropic.com/v1/messages",{method:"POST",headers:{"content-type":"application/json","x-api-key":k,"anthropic-version":"2023-06-01","anthropic-dangerous-direct-browser-access":"true"},
      body:JSON.stringify({model:"claude-haiku-4-5",max_tokens:5,messages:[{role:"user",content:"hi"}]})});
    if(r.ok){ settings.apiKey=k; localStorage.setItem("lx_settings",JSON.stringify(settings)); toast("Key works ✓ (saved)"); }
    else if(r.status===401){ toast("Key rejected (401) — check it", false); }
    else { toast("API error "+r.status, false); }
  }catch(e){ toast("No connection — try on wifi", false); }
}
function saveSettings(){
  settings={...settings, apiKey:$("s-apikey").value.trim(), myName:$("s-myname").value.trim(),
    myPhone:$("s-myphone").value.trim(), cal:$("s-cal").value.trim(), cardUrl:$("s-cardurl").value.trim()};
  localStorage.setItem("lx_settings",JSON.stringify(settings)); toast("Settings saved ✓");
}
function dl(name,text,type){ const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([text],{type})); a.download=name; a.click(); }
async function exportJSON(){
  toast("Packing backup…");
  const blobToB64=b=>new Promise(r=>{const fr=new FileReader();fr.onload=()=>r(fr.result);fr.readAsDataURL(b);});
  const media={};
  for(const c of contacts){
    if(c.photoId){ const b=await getPhoto(c.photoId); if(b) media["photo:"+c.photoId]=await blobToB64(b); }
    if(c.audioId){ const b=await getAudio(c.audioId); if(b) media["audio:"+c.audioId]=await blobToB64(b); }
  }
  dl("limitless-pipeline-"+new Date().toISOString().slice(0,10)+".json",
    JSON.stringify({contacts,settings:{myName:settings.myName,myPhone:settings.myPhone,cardUrl:settings.cardUrl,cal:settings.cal},media,exported:new Date().toISOString()}),"application/json");
}
async function importJSON(){
  const i=document.createElement("input"); i.type="file"; i.accept="application/json,.json";
  i.onchange=async()=>{ const f=i.files[0]; if(!f)return;
    try{ const d=JSON.parse(await f.text());
      if(!Array.isArray(d.contacts)) throw new Error("no contacts");
      const b64ToBlob=async s=>(await fetch(s)).blob();
      for(const [k,v] of Object.entries(d.media||{})){ const [kind,id]=k.split(":"); const b=await b64ToBlob(v);
        if(kind==="photo") await putPhoto(id,b); else if(kind==="audio") await putAudio(id,b); }
      const ids=new Set(contacts.map(c=>c.id)); let n=0;
      d.contacts.forEach(c=>{ if(!ids.has(c.id)){ contacts.push(c); n++; } });
      save(); renderPeople(); toast("Restored "+n+" people ✓");
    }catch(e){ toast("Import failed: "+e.message,false); } };
  i.click();
}
function exportCSV(){
  const cols=["name","phone","email","company","title","url","roles","has","needs","alloc","quals","temperature","nextStep","personal","referredBy","summary","transcript"];
  const rows=contacts.map(c=>[c.name,c.phone,c.email,c.company,c.title,c.url,(c.roles||[]).join("; "),
    (c.has||[]).map(t=>TAGS[t]||t).join("; "),(c.needs||[]).map(t=>TAGS[t]||t).join("; "),
    c.alloc,(c.quals||[]).join("; "),temperature(c),c.nextStep,c.personal,c.referredBy,c.summary,c.transcript]
    .map(v=>`"${String(v==null?"":v).replace(/"/g,'""').replace(/\n/g," ")}"`).join(","));
  dl("limitless-pipeline-"+new Date().toISOString().slice(0,10)+".csv",[cols.join(","),...rows].join("\n"),"text/csv");
}
function wipeAll(){ if(confirm("Erase ALL people and settings? Export first!")&&confirm("Really erase everything?")){
  localStorage.clear(); contacts=[]; settings={}; renderPeople(); toast("Erased"); } }

/* ---------- boot ---------- */
if("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(()=>{});
renderPeople();
