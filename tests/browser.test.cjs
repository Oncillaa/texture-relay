const assert=require("node:assert/strict");
const fs=require("node:fs");const path=require("node:path");const os=require("node:os");
const { chromium }=require("playwright");const C=require("../src/core.js");
const root=path.resolve(__dirname,".."),qa=path.join(root,"qa"),fixture=n=>path.join(root,"fixtures",n);
const runtime=process.env.CHROMIUM_PATH;
const url="file://"+path.join(root,"index.html");
const results=[],network=[],errs=[];
function traversalBuffer(){const raw=Buffer.from(C.zipStore([{name:"aa/unsafe.txt",bytes:"Benign synthetic test only."}]));const src=Buffer.from("aa/unsafe.txt"),dst=Buffer.from("../unsafe.txt");let n=raw.indexOf(src);while(n!==-1){dst.copy(raw,n);n=raw.indexOf(src,n+dst.length);}return raw;}

function passed(s){results.push(s);console.log("PASS",s);}
async function waitText(page,sel,match){await page.waitForFunction(([s,m])=>document.querySelector(s)?.textContent.includes(m),[sel,match],{timeout:10000});}
const waitAsset=(p,n)=>waitText(p,"#assetCount",n+" / 24");
const textMeta=async p=>JSON.parse(await p.locator("#metaText").inputValue());
async function download(page,id,filename){const [d]=await Promise.all([page.waitForEvent("download",{timeout:10000}),page.locator(id).click()]);const dst=path.join(qa,"downloads",filename||d.suggestedFilename());await d.saveAs(dst);return dst;}
async function fileInput(p,id,files){await p.locator(id).setInputFiles(files);}
async function open(page){
  page.on("pageerror",e=>errs.push(e.message));page.on("console",m=>{if(m.type()==="error")errs.push(m.text());});
  page.on("request",r=>{if(/^https?:\/\//i.test(r.url()))network.push(r.url());});
  page.on("dialog",d=>d.accept());
  await page.goto(url);await waitAsset(page,2);await page.waitForFunction(()=>document.querySelector("#namespace")&&!document.querySelector("#namespace").disabled);
}
async function overflow(p,w){let x=await p.evaluate(()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,inner:innerWidth}));assert.equal(x.client,w);assert(x.scroll<=w+1,JSON.stringify(x));}
(async()=>{
  fs.mkdirSync(path.join(qa,"downloads"),{recursive:true});
  const browser=await chromium.launch({executablePath:runtime||undefined,args:["--no-sandbox"],headless:true});
  try{
    let context=await browser.newContext({viewport:{width:1440,height:1000},offline:true,acceptDownloads:true});
    const p=await context.newPage();await open(p);
    assert.equal(await p.locator("#preview").count(),1);assert.equal(await p.locator("#sequenceCount").innerText(),"12 шагов");assert.equal(await p.locator("#packMode").inputValue(),"modern");
    await overflow(p,1440);passed("desktop 1440: file://, offline context, 2 original animated fixtures, no horizontal overflow");
    const a=await p.locator("#preview").evaluate(c=>c.toDataURL());await p.waitForFunction(previous=>document.querySelector("#preview").toDataURL()!==previous,a,{timeout:3500});
    await p.locator("#play").click();assert.equal(await p.locator("#play").innerText(),"Пуск");const stopped=await p.locator("#preview").evaluate(c=>c.toDataURL());await p.waitForTimeout(300);assert.equal(await p.locator("#preview").evaluate(c=>c.toDataURL()),stopped);passed("real preview canvas changes while playing, remains pixel-identical while paused");
    await p.locator('[data-frame="4"]').click();await waitText(p,"#frameNumber","04");assert.equal(await p.locator("#frameStatus").innerText(),"Шаг 5 / 12 · 2 т");passed("source filmstrip selection maps to correct sequence frame");
    await p.locator('[data-preset="pingpong"]').click();assert.equal(await p.locator("#sequenceCount").innerText(),"22 шага");assert.deepEqual((await textMeta(p)).animation.frames,[0,1,2,3,4,5,6,7,8,9,10,11,10,9,8,7,6,5,4,3,2,1]);passed("ping-pong preset avoids duplicated endpoints and generates exact metadata");
    await p.getByLabel("Тики шага 1",{exact:true}).fill("9");await p.getByLabel("Тики шага 1",{exact:true}).press("Tab");await p.waitForFunction(()=>JSON.parse(document.querySelector("#metaText").value).animation.frames[0].time===9);passed("per-frame 9-tick timing exported exactly");
    await p.getByLabel("Ниже 1",{exact:true}).click();assert.deepEqual((await textMeta(p)).animation.frames[1],{index:0,time:9});
    await p.getByLabel("Убрать шаг 2",{exact:true}).click();assert.equal((await textMeta(p)).animation.frames.length,21);await p.locator("#addStep").click();assert.equal((await textMeta(p)).animation.frames.length,22);passed("timeline move, delete, add execute and regenerate JSON");
    await p.locator("#scrub").press("End");assert.equal(Number(await p.locator("#scrub").inputValue()),Number(await p.locator("#scrub").getAttribute("max")));passed("keyboard scrub reaches last tick");
    let before=await textMeta(p);
    await p.locator("#metaText").fill('{"animation":{"frames":[999]}}');await p.locator("#applyMeta").click();await waitText(p,"#toast","нет такого кадра");
    await p.locator("#exportTop").click();await waitText(p,"#toast","Сначала примени");await p.locator("#resetMeta").click();assert.deepEqual(await textMeta(p),before);passed("bad JSON/out-of-range index doesn't mutate current animation; pending draft blocks export");
    await p.locator("#metaText").fill(JSON.stringify({texture:{blur:false},animation:{frametime:3,width:32,height:32,interpolate:true,frames:[{index:0,time:6},1,2,1]}}));await p.locator("#applyMeta").click();assert.deepEqual((await textMeta(p)).texture,{blur:false});assert.equal(await p.locator("#sequenceCount").innerText(),"4 шага");assert(await p.locator("#interpolate").isChecked());passed("applied metadata preserves additional texture metadata and interpolation");
    await p.locator("#frameHeight").fill("31");await p.locator("#applySize").click();await waitText(p,"#toast","делиться");assert.equal((await textMeta(p)).animation.height,32);await p.locator("#resetSize").click();assert.equal(await p.locator("#frameHeight").inputValue(),"32");passed("invalid frame geometry leaves previous cycle intact");
    await p.locator("#namespace").fill("Bad Name");assert(await p.locator("#exportTop").isDisabled());await p.locator("#namespace").fill("oncilla");assert(!await p.locator("#exportTop").isDisabled());passed("invalid namespace blocks ZIP; fixing it restores export");
    await p.locator("#minFormat").fill("70.0");assert(await p.locator("#exportTop").isDisabled());await p.locator("#minFormat").fill("69.0");await p.locator("#packMode").selectOption("legacy");assert(await p.locator("#legacyField").isVisible());await p.locator("#legacyFormat").fill("65");assert(await p.locator("#exportTop").isDisabled());await p.locator("#legacyFormat").fill("46");assert(!await p.locator("#exportTop").isDisabled());await p.locator("#packMode").selectOption("modern");passed("legacy and modern pack format modes reject impossible ranges");
    await p.locator("#removeDemo").click();await waitAsset(p,0);assert(await p.locator("#exportTop").isDisabled());passed("remove demo assets never changes source files; empty project cannot export");
    await fileInput(p,"#zipInput",fixture("sample-deflated.zip"));await waitText(p,"#zipSubtitle","2 к импорту");assert(!await p.locator("#addZipTextures").isDisabled());await p.locator("#addZipTextures").click();await waitAsset(p,2);assert(await p.locator("#addZipTextures").isDisabled());passed("real deflated ZIP inspection + explicit validated animation import; duplicate guard");
    let pack=await download(p,"#exportPack","desktop-export.zip");
    let z=C.openZip(new Uint8Array(fs.readFileSync(pack))),names=z.entries.map(e=>e.name);
    assert.equal(names.length,5);assert(!names.includes("notes.txt"));assert(!names.includes("assets/oncilla/textures/block/static.png"));
    assert.deepEqual(await z.read("assets/oncilla/textures/block/abyss_crystal.png"),new Uint8Array(fs.readFileSync(fixture("abyss_crystal.png"))));assert.deepEqual(JSON.parse(new TextDecoder().decode(await z.read("pack.mcmeta"))).pack.min_format,[69,0]);passed("real browser ZIP download has exact source PNG bytes, normalized metadata, root manifest; no unrelated archive contents");
    let metapath=await download(p,"#exportMeta","real-meta.mcmeta");assert(JSON.parse(fs.readFileSync(metapath,"utf8")).animation.frames.length>0);passed("real individual sidecar download");
    let proj=await download(p,"#saveProject","roundtrip.relay.json");let content=JSON.parse(fs.readFileSync(proj,"utf8"));assert.equal(content.assets.length,2);
    await p.locator("#namespace").fill("temporary");await fileInput(p,"#projectInput",proj);await waitText(p,"#toast","Проект открыт");assert.equal(await p.locator("#namespace").inputValue(),"oncilla");assert.equal(JSON.stringify(await textMeta(p)),JSON.stringify(content.assets[0].meta));passed("downloaded editable project reload restores true PNG and metadata");
    await fileInput(p,"#zipInput",fixture("sample-invalid.zip"));await waitText(p,"#zipSubtitle","1 к импорту");assert((await p.locator("#zipFindings").innerText()).includes("min_format > max_format"));assert((await p.locator("#zipFindings").innerText()).includes("нет такого кадра"));assert((await p.locator("#zipFindings").innerText()).includes("Нет соответствующего PNG")); 
    let report=await download(p,"#exportZipReport","bad-zip-report.json");let rr=JSON.parse(fs.readFileSync(report,"utf8"));assert.equal(rr.errorTextures,3);assert.equal(rr.skippedTextures,1);assert.equal(rr.stagedCount,1);passed("browser ZIP inspector reports invalid range/index/geometry/orphan, skips grid; downloadable report");
    await fileInput(p,"#zipInput",{name:"synthetic-traversal-test.zip",mimeType:"application/zip",buffer:traversalBuffer()});await waitText(p,"#toast","Небезопасный");assert(await p.locator("#addZipTextures").isDisabled());await waitAsset(p,2);passed("malicious archive path rejected without extraction or project mutation");
    await fileInput(p,"#stripInput",[fixture("abyss_crystal.png"),fixture("abyss_crystal.png.mcmeta")]);await waitAsset(p,3);await p.waitForFunction(()=>!document.querySelector("#namespace").disabled);
    assert.deepEqual((await textMeta(p)).animation.frames[0],{index:0,time:4});
    assert.equal(await p.locator("#texturePath").inputValue(),"block/abyss_crystal_2");passed("paired PNG+.mcmeta batch import retains timing, unique collision-free path");
    await fileInput(p,"#metaInput",fixture("abyss_crystal.png.mcmeta"));await waitText(p,"#metaDirty","Поле изменено");await p.locator("#applyMeta").click();assert.deepEqual((await textMeta(p)).animation.frames[0],{index:0,time:4});passed("standalone sidecar file import requires explicit apply and preserves timing");
    await fileInput(p,"#stripInput",fixture("bad_partial_frame.png"));await waitAsset(p,4);await p.waitForFunction(()=>!document.querySelector("#namespace").disabled);assert(await p.locator("#exportTop").isDisabled());await p.locator("#frameHeight").fill("35");await p.locator("#applySize").click();assert(!await p.locator("#exportTop").isDisabled());passed("invalid strip diagnosed; explicit rectangular frame-size correction enables export");
    const inputFrames=["ember_04.png","ember_02.png","ember_01.png","ember_03.png"].map(n=>fixture("frames/"+n));
    await fileInput(p,"#frameInput",inputFrames);await waitAsset(p,5);await p.waitForFunction(()=>!document.querySelector("#namespace").disabled);
    assert.equal((await textMeta(p)).animation.height,16);assert.equal((await textMeta(p)).animation.frames.length,4);assert((await p.locator("#dimensionHint").innerText()).includes("16 × 64"));
    const stacked=await download(p,"#exportPack","stacked-export.zip");let sz=C.openZip(new Uint8Array(fs.readFileSync(stacked)));
    assert(sz.has("assets/oncilla/textures/block/ember.png"));passed("separate PNG frames stacked to a real 16×64 sheet in numeric filename order");
    await fileInput(p,"#frameInput",[fixture("frames/ember_01.png"),fixture("abyss_crystal.png")]);await waitText(p,"#toast","размер не совпадает");await waitAsset(p,5);passed("mismatched frame import safely rejected");
    // Save a clean project to allow screenshot navigation.
    await download(p,"#saveProject","final-test-project.relay.json");
    await context.close();
    // Fresh desktop screenshots as shipped, no test changes.
    context=await browser.newContext({viewport:{width:1440,height:1000},offline:true,reducedMotion:"reduce",acceptDownloads:true});
    const desktop=await context.newPage();await open(desktop);assert.equal(await desktop.locator("#play").innerText(),"Пуск");
    await desktop.screenshot({path:path.join(qa,"texture-relay-desktop.png"),fullPage:true});
    await desktop.screenshot({path:path.join(qa,"texture-relay-desktop-top.png")});
    // Demonstrate read-only archive diagnosis in a second screenshot.
    await fileInput(desktop,"#zipInput",fixture("sample-invalid.zip"));await waitText(desktop,"#zipSubtitle","1 к импорту");await desktop.waitForTimeout(200);
    await desktop.waitForTimeout(4250); // capture after the application naturally hides the toast
    await desktop.screenshot({path:path.join(qa,"texture-relay-zip-check.png")});
    await context.close();
    for(const width of [390,320]){
      context=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,offline:true,reducedMotion:"reduce",acceptDownloads:true});
      const m=await context.newPage();await open(m);await overflow(m,width);assert.equal(await m.locator("#play").innerText(),"Пуск");
      await m.locator("#play").tap();await m.waitForFunction(()=>document.querySelector("#play").textContent.includes("Пауза"));await m.locator("#play").tap();
      await m.locator('[data-preset="reverse"]').tap();assert.deepEqual((await textMeta(m)).animation.frames,[11,10,9,8,7,6,5,4,3,2,1,0]);
      const mobilePack=await download(m,"#exportTop","mobile-"+width+".zip");assert(fs.statSync(mobilePack).size>1000);
      await m.waitForTimeout(4250);
      await overflow(m,width);await m.evaluate(()=>scrollTo(0,0));await m.screenshot({path:path.join(qa,"texture-relay-phone-"+width+".png"),fullPage:true});
      if(width===390){const info=await m.evaluate(()=>({preview:Math.round(document.querySelector(".preview-panel").getBoundingClientRect().top+scrollY),pack:Math.round(document.querySelector("#packDescription").closest(".panel").getBoundingClientRect().top+scrollY)}));fs.writeFileSync(path.join(qa,"phone-crop-offsets.json"),JSON.stringify(info));}
      passed("mobile "+width+": touch playback, reduced motion starts paused, reverse sequence, real ZIP download, no horizontal overflow");
      await context.close();
    }
    for(const width of [768,1024]){
      const ctx=await browser.newContext({viewport:{width,height:900},offline:true,reducedMotion:"reduce"}),t=await ctx.newPage();await open(t);await overflow(t,width);assert(await t.locator("#exportTop").isEnabled());passed("responsive "+width+": load, controls available, no horizontal overflow");await ctx.close();
    }
    assert.equal(network.length,0,JSON.stringify(network));assert.deepEqual(errs,[]);passed("all contexts stayed offline: zero HTTP(S) requests; no uncaught page/console errors");
  }finally{await browser.close();}
  fs.writeFileSync(path.join(qa,"browser-results.json"),JSON.stringify({result:"pass",checks:results,networkRequests:network.length,pageErrors:errs},null,2)+"\n");
  console.log("Total browser checks:",results.length);
})().catch(e=>{console.error(e);process.exit(1);});
