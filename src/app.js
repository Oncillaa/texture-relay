(function(){
"use strict";
const C=RelayCore,$=id=>document.getElementById(id);
const state={assets:[],active:null,nextId:1,playing:false,tick:0,manualFrame:null,lastTime:0,raf:0,speed:1,metaDirty:false,sizeDirty:false,busy:false,changed:false,toastTimer:0,highlight:null,lastDraw:"",zipInspection:null};
const reduced=matchMedia("(prefers-reduced-motion: reduce)");
const F=$("preview").getContext("2d",{alpha:true});F.imageSmoothingEnabled=false;
const current=()=>state.assets.find(a=>a.id===state.active)||null;
const numberField=id=>Number($(id).value);
const plural=(n,one,few,many)=>n%100>=11&&n%100<=14?many:n%10===1?one:n%10>=2&&n%10<=4?few:many;
const bytesText=n=>n<1024?n+" Б":n<1048576?(n/1024).toFixed(n<10240?1:0)+" КиБ":(n/1048576).toFixed(2)+" МиБ";
const settings=()=>({description:$("packDescription").value,mode:$("packMode").value,min:$("minFormat").value,max:$("maxFormat").value,legacy:$("legacyFormat").value,name:$("packName").value});
const validFilename=str=>String(str||"Oncilla-textures").trim().replace(/[^a-zA-Z0-9._ -]/g,"_").replace(/^[. ]+|[. ]+$/g,"").slice(0,64)||"Oncilla-textures";
function tell(message,error=false){const t=$("toast");clearTimeout(state.toastTimer);t.textContent=message;t.classList.toggle("error",error);t.hidden=false;state.toastTimer=setTimeout(()=>{t.hidden=true;},error?9000:4200);}
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
function changed(){state.changed=true;}
function guard(allowSize=false){
  if(state.busy){tell("Подожди завершения импорта.",true);return false;}
  if(state.metaDirty){tell("Сначала примени изменения JSON или сбрось поле.",true);$("metaText").focus();return false;}
  if(!allowSize&&state.sizeDirty){tell("Сначала примени или сбрось новый размер / тики.",true);$("frameHeight").focus();return false;}
  return true;
}
function setBusy(x){state.busy=x;for(const id of ["importStrips","importFrames","importMeta","inspectZip","addZipTextures","exportZipReport","openProject","loadDemo","exportTop","exportPack","saveProject","applyMeta","applySize","resetSize","exportMeta","exportReport"]){$(id).disabled=x||(!current()&&["importMeta","applyMeta","applySize","resetSize","exportMeta"].includes(id));}$("dropZone").classList.toggle("busy",x);}
function setMetaDirty(x){state.metaDirty=x;$("metaDirty").hidden=!x;}
function setSizeDirty(x){state.sizeDirty=x;$("applySize").classList.toggle("pending",x);}
function refreshSizeFields(a){$("frameHeight").value=a?String(a.frameHeight):"";$("baseTicks").value=a?String(a.ticks):"";setSizeDirty(false);}
function refreshMeta(a){
  let raw="";
  if(a){
    try{raw=C.stringify(C.metaFrom(a));}
    catch(_){raw=C.stringify({...(a.raw||{}),animation:{width:a.width,height:a.frameHeight,frametime:a.ticks,interpolate:!!a.interpolate,frames:a.seq.map(s=>s.ticks===a.ticks?s.index:{index:s.index,time:s.ticks})}});}
  }
  $("metaText").value=raw;setMetaDirty(false);
}
function base64Decode(s){
  if(typeof s!=="string"||s.length>Math.ceil(C.LIMIT.file/3)*4+4||s.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(s))throw Error("Некорректный base64 PNG в проекте.");
  const b=atob(s),x=new Uint8Array(b.length);for(let i=0;i<b.length;i++)x[i]=b.charCodeAt(i);return x;
}
function base64Encode(x){let out="";for(let i=0;i<x.length;i+=32768)out+=String.fromCharCode(...x.subarray(i,i+32768));return btoa(out);}
function releaseImage(a){if(a?.bitmap&&typeof a.bitmap.close==="function")a.bitmap.close();}
async function decodePng(bytes){
  const info=C.pngInfo(bytes),blob=new Blob([bytes],{type:"image/png"});
  let bitmap;
  if(typeof createImageBitmap==="function"){try{bitmap=await createImageBitmap(blob);}catch(_){}}
  if(!bitmap){
    const url=URL.createObjectURL(blob);
    try{bitmap=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error("Браузер не смог декодировать PNG."));img.src=url;});}
    finally{URL.revokeObjectURL(url);}
  }
  if(bitmap.width!==info.width||bitmap.height!==info.height){if(typeof bitmap.close==="function")bitmap.close();throw Error("Размер декодированного PNG не совпадает с IHDR.");}
  return{...info,bitmap};
}
function ensureCapacity(extraCount,extraSize){const existing=state.assets.reduce((n,a)=>n+a.png.length,0);if(state.assets.length+extraCount>C.LIMIT.assets)throw Error("В одном проекте до "+C.LIMIT.assets+" текстур.");if(existing+extraSize>C.LIMIT.pack)throw Error("Общий размер PNG превышает 64 МиБ.");}
function uniquePath(ns,base,against=state.assets){let path=base,n=2;while(against.some(a=>a.namespace===ns&&a.path===path)){path=base+"_"+n;n++;}return path;}
async function newAsset(name,bytes,opts={}){
  const info=await decodePng(bytes);
  const a={id:state.nextId++,name:String(name).slice(0,160),namespace:opts.namespace??"oncilla",path:opts.path??uniquePath("oncilla","block/"+C.slug(name)),png:bytes,width:info.width,height:info.height,frameHeight:opts.frameHeight??info.width,ticks:opts.ticks??2,seq:[],raw:{},interpolate:false,isDemo:opts.isDemo===true,bitmap:info.bitmap};
  try{
    if(opts.meta!==undefined){const m=C.parseMeta(opts.meta,a);Object.assign(a,{frameHeight:m.frameHeight,ticks:m.ticks,seq:m.seq,interpolate:m.interpolate,raw:m.raw});}
    else {try{const g=C.dimensions(a.width,a.height,a.frameHeight);a.seq=C.defaults(g.count,a.ticks);}catch(_){a.seq=[{index:0,ticks:a.ticks}];}}
    return a;
  }catch(e){releaseImage(a);throw e;}
}
function select(a){
  pause();state.active=a?.id??null;state.tick=0;state.manualFrame=null;state.lastDraw="";setMetaDirty(false);setSizeDirty(false);renderAll();
}
function resetPlayback(){
  pause();state.tick=0;state.manualFrame=null;state.lastDraw="";
}
function activeGeometry(a){try{return C.dimensions(a.width,a.height,a.frameHeight);}catch(_){return null;}}
function validActive(a){const g=a&&activeGeometry(a);if(!g)return false;try{C.normalizeSequence(a.seq,g.count);return true;}catch(_){return false;}}
function drawSourceFrame(canvas,a,index,alpha=1,clear=true){
  if(!a)return;
  const g=activeGeometry(a),sw=a.width,sh=g?g.frameHeight:a.height,sy=g?index*sh:0;
  if(canvas.width!==sw||canvas.height!==sh){canvas.width=sw;canvas.height=sh;}
  const ctx=canvas.getContext("2d");ctx.imageSmoothingEnabled=false;ctx.globalAlpha=alpha;if(clear)ctx.clearRect(0,0,sw,sh);
  ctx.drawImage(a.bitmap,0,sy,sw,sh,0,0,sw,sh);ctx.globalAlpha=1;
}
function drawPreview(force=false){
  const a=current(),g=a&&activeGeometry(a);
  $("emptyStage").hidden=!!a;$("preview").hidden=!a;
  if(!a){$("frameNumber").textContent="—";$("frameStatus").textContent="Нет текстуры";$("durationLabel").textContent="0 т";$("elapsed").textContent="0 т";return;}
  if(!g||!validActive(a)){drawSourceFrame($("preview"),a,0);$("frameNumber").textContent="—";$("frameStatus").textContent="Исправь размер / цикл";$("scrub").max=0;$("scrub").value=0;$("durationLabel").textContent="0 т";$("elapsed").textContent="0 т";return;}
  const ti=C.tickInfo(a.seq,state.tick);if(!ti)return;
  const shown=state.manualFrame!==null?state.manualFrame:ti.index;
  const isManual=state.manualFrame!==null;
  const alpha=!isManual&&a.interpolate&&state.playing?ti.progress:0;
  const ghost=$("ghost").checked;
  const key=a.id+"/"+shown+"/"+(alpha?alpha.toFixed(2):0)+"/"+ghost+"/"+ti.nextIndex;
  if(force||key!==state.lastDraw){
    const cnv=$("preview");
    if(cnv.width!==a.width||cnv.height!==a.frameHeight){cnv.width=a.width;cnv.height=a.frameHeight;}
    const ctx=cnv.getContext("2d");ctx.imageSmoothingEnabled=false;ctx.clearRect(0,0,cnv.width,cnv.height);
    if(alpha>0&&ti.nextIndex!==shown){ctx.globalCompositeOperation="source-over";drawSourceFrame(cnv,a,shown,1-alpha,false);ctx.globalCompositeOperation="lighter";drawSourceFrame(cnv,a,ti.nextIndex,alpha,false);ctx.globalCompositeOperation="source-over";}
    else drawSourceFrame(cnv,a,shown);
    if(ghost)drawSourceFrame(cnv,a,isManual?(shown+1)%g.count:ti.nextIndex,.23,false);
    state.lastDraw=key;
  }
  const whole=Math.floor(state.tick);
  $("scrub").max=Math.max(0,ti.total-1);$("scrub").value=whole;
  const marker=String(shown).padStart(2,"0"),all=String(g.count-1).padStart(2,"0");
  if($("frameNumber").dataset.marker!==marker+"/"+all){$("frameNumber").textContent=marker;const span=el("span","", "/"+all);$("frameNumber").append(span);$("frameNumber").dataset.marker=marker+"/"+all;}
  $("frameStatus").textContent=isManual?"Исходный кадр · вне цикла":"Шаг "+(ti.step+1)+" / "+a.seq.length+" · "+a.seq[ti.step].ticks+" т";
  $("elapsed").textContent=whole+" т";
  $("durationLabel").textContent=ti.total+" т · "+(ti.total/20).toFixed(2)+" с";
  updateHighlight(isManual?null:ti.step,shown);
}
function updateHighlight(step,frame){
  if(state.highlight&&state.highlight[0]===step&&state.highlight[1]===frame)return;
  state.highlight=[step,frame];
  document.querySelectorAll(".timeline-row,.ticksegment").forEach(n=>n.classList.toggle("active",step!==null&&Number(n.dataset.index)===step));
  document.querySelectorAll(".filmcell").forEach(n=>n.classList.toggle("active",Number(n.dataset.frame)===frame));
}
function updatePlayButton(){$("play").textContent=state.playing?"Пауза":"Пуск";$("play").classList.toggle("playing",state.playing);$("play").setAttribute("aria-label",state.playing?"Пауза":"Запустить цикл");$("previewMode").textContent=state.playing?"ЦИКЛ ИДЁТ":"ПРЕВЬЮ";}
function pause(){
  state.playing=false;if(state.raf)cancelAnimationFrame(state.raf);state.raf=0;state.lastTime=0;updatePlayButton();
}
function loop(ts){
  if(!state.playing)return;
  const a=current();if(!a||!validActive(a)){pause();return;}
  if(!state.lastTime)state.lastTime=ts;
  const delta=Math.min(250,Math.max(0,ts-state.lastTime));state.lastTime=ts;
  const total=a.seq.reduce((n,s)=>n+s.ticks,0);state.tick=(state.tick+delta*state.speed/50)%total;
  drawPreview();state.raf=requestAnimationFrame(loop);
}
function play(){
  const a=current();if(!a||!validActive(a)){tell("Нет корректного цикла для воспроизведения.",true);return;}
  state.manualFrame=null;state.playing=true;state.lastTime=0;updatePlayButton();state.raf=requestAnimationFrame(loop);
}
function seekStep(i){
  const a=current();if(!a||!validActive(a))return;pause();state.manualFrame=null;i=(i+a.seq.length)%a.seq.length;state.tick=a.seq.slice(0,i).reduce((n,s)=>n+s.ticks,0);drawPreview(true);
}
function selectFrame(i){
  const a=current();if(!a||!activeGeometry(a))return;
  pause();const seqi=a.seq.findIndex(s=>s.index===i);if(seqi>=0&&validActive(a))seekStep(seqi);else{state.manualFrame=i;drawPreview(true);}
}
function renderLibrary(){
  const list=$("assetList");list.replaceChildren();$("assetCount").textContent=state.assets.length+" / "+C.LIMIT.assets;
  $("removeDemo").hidden=!state.assets.some(a=>a.isDemo);if(!state.assets.length){list.append(el("div","empty-list","Библиотека пуста."));return;}
  for(const a of state.assets){
    const row=el("div","asset-row"+(a.id===state.active?" active":""));
    const btn=el("button","asset-button");btn.type="button";btn.setAttribute("aria-label","Выбрать "+a.name);btn.setAttribute("aria-pressed",a.id===state.active?"true":"false");
    const cv=el("canvas");cv.setAttribute("aria-hidden","true");drawSourceFrame(cv,a,0);
    const info=el("span","asset-info");info.append(el("strong","",a.path.split("/").at(-1)||a.name));
    const g=activeGeometry(a);info.append(el("small","",(g?g.frameWidth+"×"+g.frameHeight+" · "+g.count+" кад.":a.width+"×"+a.height+" · !")+(a.isDemo?" · ДЕМО":"")));
    btn.append(cv,info);btn.onclick=()=>{if(a.id===state.active||!guard())return;select(a);};
    const del=el("button","asset-delete","×");del.type="button";del.title="Удалить из проекта";del.setAttribute("aria-label","Удалить "+a.name);
    del.onclick=()=>{if(!guard())return;const idx=state.assets.indexOf(a);if(idx<0)return;state.assets.splice(idx,1);releaseImage(a);changed();
      if(state.active===a.id)select(state.assets[Math.min(idx,state.assets.length-1)]);else{renderLibrary();renderPack();}
      tell("Текстура убрана из проекта, исходный файл не изменён.");};
    row.append(btn,del);list.append(row);
  }
}
function renderFilm(a){
  const film=$("filmstrip");film.replaceChildren();
  const g=a&&activeGeometry(a);if(!g){film.append(el("span","micro",a?"Проверь высоту кадра.":"—"));return;}
  for(let i=0;i<g.count;i++){
    const b=el("button","filmcell");b.type="button";b.dataset.frame=i;b.setAttribute("aria-label","Исходный кадр "+i);
    const cv=el("canvas");cv.setAttribute("aria-hidden","true");drawSourceFrame(cv,a,i);b.append(cv,el("span","",String(i).padStart(2,"0")));b.onclick=()=>selectFrame(i);film.append(b);
  }
  state.highlight=null;
}
function renderTimeline(a){
  const list=$("timelineList"),bar=$("tickbar");list.replaceChildren();bar.replaceChildren();
  const steps=a?.seq.length??0;$("sequenceCount").textContent=steps+" "+plural(steps,"шаг","шага","шагов");
  const g=a&&activeGeometry(a);
  for(const id of ["addStep","exportMeta","previous","next","play","scrub"])$(id).disabled=!g||!validActive(a)||state.busy;
  document.querySelectorAll("[data-preset]").forEach(b=>b.disabled=!g||state.busy);
  if(!g){list.append(el("div","empty-list",a?"Исправь высоту кадра в параметрах.":"Добавь текстуру."));return;}
  if(!validActive(a)){list.append(el("div","empty-list","Цикл некорректен. Выбери один из пресетов."));return;}
  let total=a.seq.reduce((n,s)=>n+s.ticks,0);
  for(let i=0;i<a.seq.length;i++){
    const s=a.seq[i],seg=el("button","ticksegment",s.ticks>3?String(s.index):"");seg.type="button";seg.dataset.index=i;seg.style.flexGrow=String(s.ticks);seg.style.flexBasis="0";seg.title="Кадр "+s.index+" · "+s.ticks+" т";seg.setAttribute("aria-label",seg.title);seg.onclick=()=>seekStep(i);bar.append(seg);
    const r=el("div","timeline-row");r.dataset.index=i;r.append(el("span","number",String(i+1).padStart(2,"0")));
    const cv=el("canvas","thumb");cv.title="Просмотреть шаг "+(i+1);cv.onclick=()=>seekStep(i);drawSourceFrame(cv,a,s.index);r.append(cv);
    const fLab=el("label","","Кадр"),f=el("input");f.type="number";f.min=0;f.max=g.count-1;f.value=s.index;f.setAttribute("aria-label","Кадр шага "+(i+1));
    const tLab=el("label","","Тики"),t=el("input");t.type="number";t.min=1;t.max=C.LIMIT.ticks;t.value=s.ticks;t.setAttribute("aria-label","Тики шага "+(i+1));
    fLab.append(f);tLab.append(t);r.append(fLab,tLab);
    f.onchange=()=>{if(!guard()){f.value=s.index;return;}const v=Number(f.value);if(f.value.trim()===""||!Number.isInteger(v)||v<0||v>=g.count){tell("Кадр должен быть от 0 до "+(g.count-1)+".",true);f.value=s.index;return;}a.seq[i]={...s,index:v};afterEdit(a,i);};
    t.onchange=()=>{if(!guard()){t.value=s.ticks;return;}const v=Number(t.value);if(t.value.trim()===""||!Number.isInteger(v)||v<1||v>C.LIMIT.ticks){tell("Длительность от 1 до "+C.LIMIT.ticks+" тиков.",true);t.value=s.ticks;return;}a.seq[i]={...s,ticks:v};afterEdit(a,i);};
    const ops=el("div","timeline-ops");
    const operation=(txt,title,disabled,fn)=>{const b=el("button",txt==="×"?"del":"",txt);b.type="button";b.title=title;b.setAttribute("aria-label",title+" "+(i+1));b.disabled=disabled;b.onclick=()=>{if(guard())fn();};return b;};
    ops.append(operation("↑","Выше",i===0,()=>{[a.seq[i-1],a.seq[i]]=[a.seq[i],a.seq[i-1]];afterEdit(a,i-1);}),operation("↓","Ниже",i===a.seq.length-1,()=>{[a.seq[i+1],a.seq[i]]=[a.seq[i],a.seq[i+1]];afterEdit(a,i+1);}),operation("×","Убрать шаг",a.seq.length===1,()=>{a.seq.splice(i,1);afterEdit(a,Math.min(i,a.seq.length-1));}));r.append(ops);list.append(r);
  }
  state.highlight=null;$("scrub").max=Math.max(0,total-1);
}
function updatePath(){
  const a=current();try{$("pathView").textContent=a?C.texturePath(a.namespace,a.path):"—";$("pathView").classList.remove("bad");}
  catch(e){$("pathView").textContent=e.message;$("pathView").classList.add("bad");}
}
function displaySettings(a){
  for(const id of ["namespace","texturePath","frameHeight","baseTicks","interpolate","metaText","resetMeta","applyMeta","applySize","resetSize","importMeta"])$(id).disabled=!a||state.busy;
  $("namespace").value=a?.namespace??"";$("texturePath").value=a?.path??"";$("interpolate").checked=!!a?.interpolate;
  refreshSizeFields(a);refreshMeta(a);updatePath();
  $("dimensionHint").textContent=a?a.width+" × "+a.height+" px лист · ширина кадра "+a.width+" px.":"Ширина кадра = ширина PNG.";
}
function renderPack(){
  const s=settings();$("modernFields").hidden=s.mode!=="modern";$("legacyField").hidden=s.mode!=="legacy";
  const v=C.checkPack(state.assets,s,false);const demoCount=state.assets.filter(a=>a.isDemo).length;if(demoCount)v.warnings.push("Демо-текстур в ZIP: "+demoCount+". Убери их в библиотеке, если нужен только свой пак.");
  const totalFrames=state.assets.reduce((n,a)=>n+(activeGeometry(a)?.count??0),0);
  $("metricAssets").textContent=String(state.assets.length).padStart(2,"0");$("metricFrames").textContent=String(totalFrames).padStart(2,"0");$("metricSize").textContent=bytesText(v.byteSize);
  const card=$("validCard");card.classList.toggle("error",v.errors.length>0);card.classList.toggle("warning",!v.errors.length&&v.warnings.length>0);
  $("validIcon").textContent=v.errors.length?"!":v.warnings.length?"△":"✓";$("validTitle").textContent=v.errors.length?"Нужна правка":v.warnings.length?"Можно экспортировать":"Готов к экспорту";
  $("validSubtitle").textContent=v.errors.length?v.errors.length+" "+plural(v.errors.length,"ошибка","ошибки","ошибок")+" · "+v.warnings.length+" "+plural(v.warnings.length,"замечание","замечания","замечаний"):state.assets.length+" PNG · "+(1+state.assets.length*2)+" "+plural(1+state.assets.length*2,"файл","файла","файлов")+" · "+v.warnings.length+" "+plural(v.warnings.length,"замечание","замечания","замечаний");
  const findings=$("findings");findings.replaceChildren();
  for(const e of v.errors)findings.append(el("div","finding error",e));
  for(const w of v.warnings)findings.append(el("div","finding",w));
  const blocked=v.errors.length>0||state.busy;
  $("exportTop").disabled=blocked;$("exportPack").disabled=blocked;$("exportReport").disabled=state.busy;
  $("saveProject").disabled=state.busy||!state.assets.length;
  return v;
}
function renderAll(){
  const a=current(),g=a&&activeGeometry(a);
  $("previewName").textContent=a?.name??"нет текстуры";$("stageScale").textContent=g?g.frameWidth+" × "+g.frameHeight+" PX · NEAREST":"PIXEL · NEAREST";
  $("ghost").disabled=!g;$("speed").disabled=!g;
  displaySettings(a);renderLibrary();renderFilm(a);renderTimeline(a);renderPack();renderZipInspection();state.highlight=null;state.lastDraw="";
  $("frameNumber").dataset.marker="";drawPreview(true);updatePlayButton();
}
function afterEdit(a,step=0){
  pause();state.manualFrame=null;state.tick=a.seq.slice(0,step).reduce((n,s)=>n+s.ticks,0);changed();refreshMeta(a);renderTimeline(a);renderPack();state.lastDraw="";drawPreview(true);
}
function applySize(){
  if(!guard(true))return;
  const a=current();if(!a)return;const fh=numberField("frameHeight"),ticks=numberField("baseTicks");
  try{
    if($("baseTicks").value===""||!Number.isInteger(ticks)||ticks<1||ticks>C.LIMIT.ticks)throw Error("Базовый тик: целое 1–"+C.LIMIT.ticks+".");
    const g=C.dimensions(a.width,a.height,fh),geometryChanged=fh!==a.frameHeight;
    if(geometryChanged){a.frameHeight=fh;a.seq=C.defaults(g.count,ticks);}else a.seq=a.seq.map(s=>({index:s.index,ticks:s.ticks===a.ticks?ticks:s.ticks}));
    a.ticks=ticks;resetPlayback();changed();renderAll();tell(geometryChanged?"Размер применён. Цикл заново построен по кадрам.":"Базовые тики обновлены.");
  }catch(e){tell(e.message,true);}
}
function applyMeta(){
  if(state.busy)return;const a=current();if(!a)return;
  if(state.sizeDirty){tell("Сначала сбрось или примени ввод размера / тиков.",true);return;}
  try{const m=C.parseMeta($("metaText").value,a);Object.assign(a,{frameHeight:m.frameHeight,ticks:m.ticks,seq:m.seq,interpolate:m.interpolate,raw:m.raw});resetPlayback();changed();renderAll();tell("JSON применён."+(m.warnings.length?" "+m.warnings.join(" "):""));}
  catch(e){tell(e.message,true);}
}
function download(name,data,type){
  const b=data instanceof Blob?data:new Blob([data],{type});const url=URL.createObjectURL(b),a=document.createElement("a");a.href=url;a.download=name;a.style.display="none";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),12000);
}
function exportPack(){
  if(!guard())return;
  try{const built=C.buildPack(state.assets,settings());const filename=validFilename(settings().name).replace(/\.zip$/i,"")+".zip";download(filename,built.bytes,"application/zip");tell("ZIP подготовлен · "+built.entries.length+" файлов · "+bytesText(built.bytes.length)+". Скачивание начато.");}
  catch(e){tell(e.message,true);}
}
function exportMeta(){
  if(!guard())return;const a=current();if(!a)return;
  try{C.texturePath(a.namespace,a.path);download(a.path.split("/").at(-1)+".png.mcmeta",C.stringify(C.metaFrom(a)),"application/json");tell("JSON метаданных подготовлен.");}catch(e){tell(e.message,true);}
}
function exportReport(){
  if(!guard())return;
  const v=C.checkPack(state.assets,settings());
  const report={tool:"Texture Relay 1.0",schema:1,scope:"Вертикальные текстуры Java и метаданные; не проверка совместимости в игре.",packSettings:settings(),packMeta:v.meta??null,errors:v.errors,warnings:v.warnings,byteSize:v.byteSize,textures:v.rows};
  download(validFilename(settings().name)+".report.json",C.stringify(report),"application/json");tell("Отчёт проверки подготовлен.");
}
function saveProject(){
  if(!guard())return;
  try{let payload={format:"texture-relay-project",schema:1,settings:settings(),assets:state.assets.map(a=>({name:a.name,namespace:a.namespace,path:a.path,isDemo:a.isDemo,pngBase64:base64Encode(a.png),meta:C.metaFrom(a)}))};
    const text=JSON.stringify(payload);if(new TextEncoder().encode(text).length>C.LIMIT.project)throw Error("Проект превышает лимит файла.");
    download(validFilename(settings().name)+".relay.json",text,"application/json");state.changed=false;tell("Файл проекта подготовлен. Его можно открыть с сохранёнными PNG и циклами.");
  }catch(e){tell(e.message+" Исправь размер и цикл перед сохранением проекта.",true);}
}
const valueMax=(x,n,def="")=>typeof x==="string"&&x.length<=n?x:def;
function applyPackSettings(s){
  $("packDescription").value=valueMax(s?.description,256,"Oncilla — оригинальные текстуры");
  $("packMode").value=s?.mode==="legacy"?"legacy":"modern";
  $("minFormat").value=valueMax(s?.min,24,"69.0");$("maxFormat").value=valueMax(s?.max,24,"69.0");
  $("legacyFormat").value=valueMax(s?.legacy,10,"64");
  $("packName").value=valueMax(s?.name,64,"Oncilla-textures");
}
async function loadProject(file){
  if(!guard())return;
  if(state.changed&&!confirm("Открыть другой проект? Несохранённые в этой вкладке изменения будут заменены."))return;
  setBusy(true);let staged=[];
  try{
    if(file.size>C.LIMIT.project)throw Error("Файл проекта слишком большой.");
    let x;try{x=JSON.parse(await file.text());}catch(e){throw Error("Не удалось прочитать JSON проекта.");}
    if(x?.format!=="texture-relay-project"||x.schema!==1||!Array.isArray(x.assets)||x.assets.length>C.LIMIT.assets||!x.assets.length)throw Error("Это не поддерживаемый файл проекта Texture Relay.");
    let size=0;
    for(const entry of x.assets){
      const ns=valueMax(entry?.namespace,64,null),path=valueMax(entry?.path,200,null);
      if(ns===null||path===null||typeof entry?.name!=="string"||entry.name.length>160||!entry.meta)throw Error("Повреждённая запись текстуры.");
      const png=base64Decode(entry.pngBase64);size+=png.length;if(size>C.LIMIT.pack)throw Error("Проект превышает лимит PNG 64 МиБ.");
      staged.push(await newAsset(entry.name,png,{namespace:ns,path,meta:entry.meta,isDemo:entry.isDemo===true}));
    }
    pause();for(const a of state.assets)releaseImage(a);state.assets=staged;staged=[];state.zipInspection=null;applyPackSettings(x.settings);state.changed=false;select(state.assets[0]);tell("Проект открыт · "+state.assets.length+" текстур.");
  }catch(e){for(const a of staged)releaseImage(a);tell(e.message,true);}
  finally{setBusy(false);renderAll();}
}
async function fileBytes(file){
  if(file.size>C.LIMIT.file)throw Error(file.name+": более 16 МиБ.");
  return new Uint8Array(await file.arrayBuffer());
}
async function importStrips(files){
  if(!guard()||!files.length)return;
  setBusy(true);let added=[],bad=[],metaByName=new Map(),usedMeta=new Set();
  try{
    const pngFiles=files.filter(f=>/\.png$/i.test(f.name));
    for(const f of files){if(/\.mcmeta$/i.test(f.name)){if(metaByName.has(f.name))metaByName.set(f.name,null);else metaByName.set(f.name,f);}else if(!/\.png$/i.test(f.name))bad.push(f.name+": поддерживаются только PNG и .mcmeta.");}
    for(const file of pngFiles){
      try{
        const bytes=await fileBytes(file);ensureCapacity(1,bytes.length);let opts={};
        const exact=file.name+".mcmeta";
        if(metaByName.has(exact)){const metaFile=metaByName.get(exact);usedMeta.add(exact);if(!metaFile)throw Error("Несколько одноимённых .mcmeta; оставь одну.");if(metaFile.size>C.LIMIT.meta)throw Error("Метаданные больше 256 КиБ.");opts.meta=await metaFile.text();}
        const a=await newAsset(file.name,bytes,opts);state.assets.push(a);added.push(a);
      }catch(e){bad.push(String(file.name).slice(0,100)+": "+e.message);}
    }
    for(const [name] of metaByName)if(!usedMeta.has(name))bad.push(name+": одноимённый PNG не выбран. Можно применить через «Импорт» в параметрах.");
    if(added.length){changed();select(added.at(-1));}
    if(bad.length)tell("Добавлено: "+added.length+". Ошибки:\n"+bad.slice(0,5).join("\n")+(bad.length>5?"\n… ещё "+(bad.length-5):""),true);
    else if(added.length)tell("Добавлено PNG-листов: "+added.length+".");
  }finally{setBusy(false);renderAll();}
}
function renderZipInspection(){
  const z=state.zipInspection;const panel=$("zipInspectPanel");panel.hidden=!z;if(!z){$("addZipTextures").disabled=true;$("exportZipReport").disabled=true;return;}
  const r=z.report;$("zipTitle").textContent=z.name;
  $("zipSubtitle").textContent=r.files+" "+plural(r.files,"файл","файла","файлов")+" · "+r.stagedCount+" к импорту · "+(r.errors.length+(r.errorTextures??0))+" "+plural(r.errors.length+(r.errorTextures??0),"ошибка","ошибки","ошибок")+(r.incomplete?" · частично":"");
  const target=$("zipFindings");target.replaceChildren();
  for(const e of r.errors)target.append(el("div","zip-row error",e));
  for(const w of r.warnings)target.append(el("div","zip-row warning",w));
  if(r.pack){let v=r.pack.min_format!==undefined?"формат "+JSON.stringify(r.pack.min_format)+" … "+JSON.stringify(r.pack.max_format):"pack_format "+String(r.pack.pack_format??"—");target.append(el("div","zip-row",v));}
  for(const row of r.textures)target.append(el("div","zip-row "+row.state,row.file.split("/").at(-1)+": "+row.detail));
  if(r.staticPngWithoutSidecar)target.append(el("div","zip-row skip","Статические PNG без .mcmeta: "+r.staticPngWithoutSidecar+". Не анализировались."));
  if(!r.textures.length&&!r.errors.length)target.append(el("div","zip-row warning","Анимированных PNG с .mcmeta в основном слое не найдено."));
  $("addZipTextures").disabled=state.busy||!z.staged.some(a=>!state.assets.some(b=>a.namespace===b.namespace&&a.path===b.path));
  $("exportZipReport").disabled=state.busy;
}
async function inspectArchive(file){
  if(!guard())return;setBusy(true);
  try{
    if(file.size>C.LIMIT.pack)throw Error("ZIP больше 64 МиБ.");
    const result=await C.inspectZip(new Uint8Array(await file.arrayBuffer()));const staged=[];
    for(const a of result.staged){
      try{const img=await decodePng(a.png);if(typeof img.bitmap.close==="function")img.bitmap.close();staged.push(a);}
      catch(e){const name=C.texturePath(a.namespace,a.path)+".mcmeta",row=result.report.textures.find(x=>x.file===name);if(row){row.state="error";row.staged=false;row.detail="Декодирование PNG: "+e.message;}}
    }
    result.report.stagedCount=staged.length;result.report.errorTextures=result.report.textures.filter(x=>x.state==="error").length;
    state.zipInspection={name:String(file.name).slice(0,160),report:result.report,staged};tell("ZIP проверен. "+staged.length+" анимированных текстур можно добавить.");
  }catch(e){state.zipInspection={name:String(file.name).slice(0,160),staged:[],report:{files:0,stagedCount:0,errors:[e.message],warnings:[],textures:[],incomplete:true,scope:"Archive could not be opened safely."}};tell(e.message,true);}
  finally{setBusy(false);renderAll();}
}
async function addArchiveTextures(){
  if(!guard()||!state.zipInspection)return;setBusy(true);let added=[],bad=[];
  try{
    for(const a of state.zipInspection.staged){
      if(state.assets.some(b=>b.namespace===a.namespace&&b.path===a.path)){bad.push(a.path+": путь уже есть в проекте.");continue;}
      try{ensureCapacity(1,a.png.length);const asset=await newAsset(a.name,a.png,{namespace:a.namespace,path:a.path,meta:a.raw});state.assets.push(asset);added.push(asset);}catch(e){bad.push(a.path+": "+e.message);}
    }
    if(added.length){changed();select(added.at(-1));}
    tell("Добавлено из ZIP: "+added.length+"."+(!bad.length?"":"\n"+bad.slice(0,5).join("\n")),bad.length>0);
  }finally{setBusy(false);renderAll();}
}
async function stackFrames(files){
  if(!guard()||!files.length)return;
  setBusy(true);const loaded=[];
  try{
    if(files.length<2||files.length>C.LIMIT.frames)throw Error("Выбери от 2 до "+C.LIMIT.frames+" отдельных PNG-кадров.");
    const sorted=[...files].sort((a,b)=>a.name.localeCompare(b.name,"en",{numeric:true,sensitivity:"base"}));
    let frameSize=null,totalInput=0;
    for(const file of sorted){
      const bytes=await fileBytes(file);totalInput+=bytes.length;if(totalInput>C.LIMIT.pack)throw Error("Суммарные кадры превышают 64 МиБ.");
      const d=await decodePng(bytes);loaded.push(d);
      if(!frameSize){frameSize={width:d.width,height:d.height};C.dimensions(d.width,d.height*sorted.length,d.height);}
      if(d.width!==frameSize.width||d.height!==frameSize.height)throw Error(file.name+": размер не совпадает с первым кадром.");
    }
    const cv=document.createElement("canvas");cv.width=frameSize.width;cv.height=frameSize.height*loaded.length;
    const ctx=cv.getContext("2d");ctx.imageSmoothingEnabled=false;
    loaded.forEach((d,i)=>ctx.drawImage(d.bitmap,0,frameSize.height*i));
    const blob=await new Promise((resolve,reject)=>cv.toBlob(b=>b?resolve(b):reject(Error("Не удалось создать PNG-лист.")),"image/png"));
    const bytes=new Uint8Array(await blob.arrayBuffer());ensureCapacity(1,bytes.length);
    const name=C.slug(sorted[0].name).replace(/[_-]?\d+$/,"")||"frames";
    const a=await newAsset(name+"_strip.png",bytes,{frameHeight:frameSize.height,path:uniquePath("oncilla","block/"+name)});
    state.assets.push(a);changed();select(a);tell("Собран один вертикальный лист из "+loaded.length+" кадров (порядок по имени файла).");
  }catch(e){tell(e.message,true);}
  finally{for(const d of loaded)if(typeof d.bitmap.close==="function")d.bitmap.close();setBusy(false);renderAll();}
}
async function demo(initial=false){
  if(!initial&&!guard())return;if(state.busy)return;
  setBusy(true);let added=[];
  try{
    for(const d of window.RELAY_DEMO){
      if(state.assets.some(a=>a.namespace===d.namespace&&a.path===d.path))continue;
      const png=base64Decode(d.base64);ensureCapacity(1,png.length);
      const a=await newAsset(d.name,png,{namespace:d.namespace,path:d.path,meta:d.meta,isDemo:true});state.assets.push(a);added.push(a);
    }
    if(added.length){
      if(!initial)changed();select(added[0]);
      if(initial&&!reduced.matches&&validActive(current()))play();
      if(!initial)tell("Добавлены оригинальные демо-текстуры: "+added.length+".");
    }else if(!initial)tell("Демо-текстуры уже в проекте.");
  }catch(e){tell(e.message,true);}
  finally{setBusy(false);renderAll();}
}
function attachFile(button,input,fn){$(button).onclick=()=>{if(guard())$(input).click();};$(input).onchange=()=>{const list=Array.from($(input).files);$(input).value="";if(list.length)fn(list);};}
attachFile("importStrips","stripInput",importStrips);attachFile("importFrames","frameInput",stackFrames);
attachFile("openProject","projectInput",files=>loadProject(files[0]));
attachFile("inspectZip","zipInput",files=>inspectArchive(files[0]));
$("addZipTextures").onclick=addArchiveTextures;
$("exportZipReport").onclick=()=>{if(!guard()||!state.zipInspection)return;download(validFilename(state.zipInspection.name.replace(/\.zip$/i,""))+".zip-report.json",C.stringify(state.zipInspection.report),"application/json");tell("Отчёт проверки ZIP подготовлен.");};
attachFile("importMeta","metaInput",async files=>{
  const a=current();if(!a)return;if(!guard())return;
  const file=files[0];if(file.size>C.LIMIT.meta){tell("Метаданные больше 256 КиБ.",true);return;}
  try{$("metaText").value=await file.text();setMetaDirty(true);tell("JSON загружен для выбранной текстуры. Проверь и нажми «Применить JSON»."+(!file.name.startsWith(a.name)? " Название файла не совпадает — перепроверь соответствие PNG.":""));}catch(e){tell("Не удалось прочитать .mcmeta.",true);}
});
$("dropZone").onclick=()=>{if(guard())$("stripInput").click();};$("dropZone").onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();if(guard())$("stripInput").click();}};
for(const type of ["dragenter","dragover"]){$("dropZone").addEventListener(type,e=>{e.preventDefault();$("dropZone").classList.add("drag-over");});}
for(const type of ["dragleave","drop"]){$("dropZone").addEventListener(type,e=>{e.preventDefault();$("dropZone").classList.remove("drag-over");});}
$("dropZone").addEventListener("drop",e=>importStrips([...e.dataTransfer.files]));
$("loadDemo").onclick=()=>demo(false);
$("removeDemo").onclick=()=>{if(!guard())return;const keep=state.assets.filter(a=>!a.isDemo),gone=state.assets.filter(a=>a.isDemo);gone.forEach(releaseImage);state.assets=keep;changed();if(gone.some(a=>a.id===state.active))select(keep[0]);else{renderLibrary();renderPack();}tell("Демо убраны из проекта. Твои текстуры сохранены.");};
for(const [id,k] of [["namespace","namespace"],["texturePath","path"]])$(id).oninput=()=>{const a=current();if(!a)return;a[k]=$(id).value;changed();updatePath();renderLibrary();renderPack();};
for(const id of ["frameHeight","baseTicks"])$(id).oninput=()=>{const a=current();if(a)setSizeDirty($("frameHeight").value!==String(a.frameHeight)||$("baseTicks").value!==String(a.ticks));};
$("applySize").onclick=applySize;$("resetSize").onclick=()=>refreshSizeFields(current());
$("metaText").oninput=()=>setMetaDirty(true);$("applyMeta").onclick=applyMeta;$("resetMeta").onclick=()=>refreshMeta(current());
$("interpolate").onchange=()=>{const a=current();if(!a)return;if(!guard()){$("interpolate").checked=!!a.interpolate;return;}a.interpolate=$("interpolate").checked;changed();refreshMeta(a);state.lastDraw="";drawPreview(true);renderPack();};
$("play").onclick=()=>state.playing?pause():play();
$("previous").onclick=()=>{const a=current();if(a&&validActive(a))seekStep((C.tickInfo(a.seq,state.tick)?.step??0)-1);};
$("next").onclick=()=>{const a=current();if(a&&validActive(a))seekStep((C.tickInfo(a.seq,state.tick)?.step??0)+1);};
$("scrub").oninput=()=>{pause();state.manualFrame=null;state.tick=Number($("scrub").value);drawPreview(true);};
$("speed").onchange=()=>{state.speed=Number($("speed").value);};$("ghost").onchange=()=>drawPreview(true);
document.querySelectorAll("[data-background]").forEach(b=>b.onclick=()=>{$("canvasWrap").dataset.backdrop=b.dataset.background;document.querySelectorAll("[data-background]").forEach(x=>{x.classList.toggle("active",x===b);x.setAttribute("aria-pressed",x===b?"true":"false");});});
document.querySelectorAll("[data-preset]").forEach(b=>b.onclick=()=>{if(!guard())return;const a=current(),g=a&&activeGeometry(a);if(!g)return;try{a.seq=C.preset(g.count,a.ticks,b.dataset.preset);afterEdit(a,0);}catch(e){tell(e.message,true);}});
$("addStep").onclick=()=>{if(!guard())return;const a=current(),g=a&&activeGeometry(a);if(!g)return;if(a.seq.length>=C.LIMIT.sequence){tell("Лимит шагов цикла.",true);return;}const i=state.manualFrame??C.tickInfo(a.seq,state.tick)?.index??0;a.seq.push({index:i,ticks:a.ticks});afterEdit(a,a.seq.length-1);const list=$("timelineList");list.scrollTop=list.scrollHeight;};
for(const id of ["packDescription","packMode","minFormat","maxFormat","legacyFormat","packName"])$(id).addEventListener("input",()=>{changed();renderPack();});
$("exportTop").onclick=$("exportPack").onclick=exportPack;$("exportMeta").onclick=exportMeta;$("exportReport").onclick=exportReport;$("saveProject").onclick=saveProject;
document.addEventListener("visibilitychange",()=>{if(document.hidden&&state.playing)pause();});
if(typeof reduced.addEventListener==="function")reduced.addEventListener("change",()=>{if(reduced.matches)pause();});
window.addEventListener("beforeunload",e=>{if(state.changed||state.metaDirty||state.sizeDirty){e.preventDefault();e.returnValue="";}});
renderAll();demo(true);
})();
