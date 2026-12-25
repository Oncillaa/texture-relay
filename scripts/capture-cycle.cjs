/* Capture each real rendered frame from the running offline app. */
const {chromium}=require("playwright"),fs=require("fs"),path=require("path");
const root=path.resolve(__dirname,".."),out=path.join(root,"qa","cycle-frames");
(async()=>{
  fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox"],headless:true});
  try{const p=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:"reduce",offline:true});await p.goto("file://"+path.join(root,"index.html"));await p.waitForFunction(()=>document.querySelectorAll(".filmcell").length===12&&!document.querySelector("#play").disabled);
    const meta=JSON.parse(await p.locator("#metaText").inputValue());const a=meta.animation;let timing=[];
    for(let i=0;i<a.frames.length;i++){const f=a.frames[i],idx=typeof f==="number"?f:f.index,ticks=typeof f==="number"?a.frametime:f.time;await p.locator('[data-frame="'+idx+'"]').click();await p.screenshot({path:path.join(out,String(i).padStart(2,"0")+".png"),clip:await p.locator(".stage").boundingBox()});timing.push(ticks*50);}
    fs.writeFileSync(path.join(out,"timing.json"),JSON.stringify(timing));console.log("Captured",timing.length,"UI preview frames; loop duration",timing.reduce((a,b)=>a+b,0),"ms.");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
