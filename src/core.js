/* Texture Relay, original offline core. No browser APIs required. */
(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.RelayCore=api;})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const LIMIT={file:16*1024*1024,pixels:16*1024*1024,axis:8192,frames:128,sequence:512,ticks:1200,assets:24,pack:64*1024*1024,meta:256*1024,project:92*1024*1024,zipExpanded:128*1024*1024,zipEntries:4096,zipMetaEntries:256};
  const isObj=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const nat=(x,min=0,max=0x7fffffff)=>Number.isInteger(x)&&x>=min&&x<=max;
  const power2=x=>nat(x,1)&&(x&(x-1))===0;
  const cleanJson=x=>JSON.parse(JSON.stringify(x));
  const encode=x=>new TextEncoder().encode(x);
  const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
  function crc32(bytes){let c=0xffffffff;for(let i=0;i<bytes.length;i++)c=crcTable[(c^bytes[i])&255]^(c>>>8);return (c^0xffffffff)>>>0;}
  function pngInfo(input) {
    const bytes=input instanceof Uint8Array?input:new Uint8Array(input);
    if(bytes.length>LIMIT.file) throw Error("PNG больше 16 МиБ.");
    if(bytes.length<45||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))throw Error("Это не PNG.");
    const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    let pos=8, width=0,height=0,idat=false,ended=false,bitDepth=0,colorType=0;
    while(pos+12<=bytes.length){
      const size=dv.getUint32(pos),end=pos+12+size;
      if(end>bytes.length)throw Error("PNG обрывается внутри блока.");
      const kind=String.fromCharCode(...bytes.subarray(pos+4,pos+8));
      if(!/^[A-Za-z]{4}$/.test(kind))throw Error("Некорректный блок PNG.");
      if(crc32(bytes.subarray(pos+4,end-4))!==dv.getUint32(end-4))throw Error("PNG: контрольная сумма блока "+kind+" не совпадает.");
      if(pos===8){
        if(kind!=="IHDR"||size!==13)throw Error("Первый блок PNG должен быть IHDR.");
        width=dv.getUint32(pos+8);height=dv.getUint32(pos+12);bitDepth=bytes[pos+16];colorType=bytes[pos+17];
        if(!nat(width,1,LIMIT.axis)||!nat(height,1,LIMIT.axis)||width*height>LIMIT.pixels)throw Error("Слишком большой PNG: до 8192 px на сторону и 16 млн пикселей.");
        if(![0,2,3,4,6].includes(colorType)||!([1,2,4,8,16].includes(bitDepth)))throw Error("Неподдерживаемый тип PNG.");
      }else if(kind==="IHDR")throw Error("PNG содержит второй IHDR.");
      if(kind==="acTL"||kind==="fcTL"||kind==="fdAT")throw Error("APNG не подходит: импортируй обычный PNG или отдельные кадры.");
      if(kind==="IDAT")idat=true;
      if(kind==="IEND"){if(size!==0||end!==bytes.length)throw Error("Неверное завершение PNG.");ended=true;break;}
      pos=end;
    }
    if(!ended||!idat||!width)throw Error("PNG не содержит полного изображения.");
    return {width,height,bitDepth,colorType,bytes:bytes.length};
  }
  function dimensions(width,height,frameHeight=width){
    if(!nat(width,1,LIMIT.axis)||!nat(height,1,LIMIT.axis)||width*height>LIMIT.pixels)throw Error("Размер PNG вне лимита редактора.");
    if(!nat(frameHeight,1,height)||height%frameHeight!==0)throw Error("Высота листа должна делиться на высоту кадра без остатка.");
    const count=height/frameHeight;
    if(count>LIMIT.frames)throw Error("До "+LIMIT.frames+" кадров в одной текстуре.");
    return{frameWidth:width,frameHeight,count};
  }
  function defaults(count,ticks=2){return Array.from({length:count},(_,index)=>({index,ticks}));}
  function preset(count,ticks,kind){
    if(!nat(count,1,LIMIT.frames)||!nat(ticks,1,LIMIT.ticks))throw Error("Размер цикла вне лимита.");
    let indices=Array.from({length:count},(_,i)=>i);
    if(kind==="reverse")indices.reverse();
    if(kind==="pingpong")indices=indices.concat(indices.slice(1,-1).reverse());
    return indices.map(index=>({index,ticks}));
  }
  function normalizeSequence(seq,count){
    if(!Array.isArray(seq)||!seq.length||seq.length>LIMIT.sequence)throw Error("Цикл должен содержать от 1 до "+LIMIT.sequence+" шагов.");
    return seq.map((s,i)=>{
      if(!isObj(s)||!nat(s.index,0,count-1))throw Error("Шаг "+(i+1)+": нет такого кадра.");
      if(!nat(s.ticks,1,LIMIT.ticks))throw Error("Шаг "+(i+1)+": длительность должна быть целой, 1–"+LIMIT.ticks+" тиков.");
      return {index:s.index,ticks:s.ticks};
    });
  }
  function parseMeta(input,dims){
    let raw;
    if(typeof input==="string"){if(encode(input).length>LIMIT.meta)throw Error("Метаданные больше 256 КиБ.");try{raw=JSON.parse(input);}catch(e){throw Error("Не разобран JSON .mcmeta: "+e.message);}}
    else {const text=JSON.stringify(input);if(typeof text!=="string"||encode(text).length>LIMIT.meta)throw Error("Метаданные больше 256 КиБ или некорректны.");raw=JSON.parse(text);}
    if(!isObj(raw)||!own(raw,"animation")||!isObj(raw.animation))throw Error("Нужен JSON-объект с разделом animation.");
    const a=raw.animation;
    const frameWidth=own(a,"width")?a.width:dims.width;
    const frameHeight=own(a,"height")?a.height:dims.width;
    if(own(a,"width")!==own(a,"height"))throw Error("Этот редактор поддерживает явные width и height только вместе.");
    if(frameWidth!==dims.width)throw Error("Этот редактор работает с вертикальными листами: width должен равняться ширине PNG (не сетка из нескольких столбцов).");
    const g=dimensions(dims.width,dims.height,frameHeight);
    const ticks=own(a,"frametime")?a.frametime:1;
    if(!nat(ticks,1,LIMIT.ticks))throw Error("frametime должен быть целым числом 1–"+LIMIT.ticks+".");
    if(own(a,"interpolate")&&typeof a.interpolate!=="boolean")throw Error("interpolate должен быть true или false.");
    let seq,warnings=[];
    if(!own(a,"frames")||(Array.isArray(a.frames)&&a.frames.length===0)){
      seq=defaults(g.count,ticks);if(own(a,"frames"))warnings.push("Пустой frames будет нормализован в последовательный цикл.");
    } else {
      if(!Array.isArray(a.frames)||a.frames.length>LIMIT.sequence)throw Error("frames должен быть массивом, до "+LIMIT.sequence+" шагов.");
      seq=a.frames.map(s=>typeof s==="number"?{index:s,ticks}:isObj(s)?{index:s.index,ticks:own(s,"time")?s.time:ticks}:{index:NaN,ticks:NaN});
    }
    seq=normalizeSequence(seq,g.count);
    const extraTop=Object.keys(raw).filter(k=>k!=="animation");
    const extraAnimation=Object.keys(a).filter(k=>!["width","height","frametime","interpolate","frames"].includes(k));
    if(extraTop.length||extraAnimation.length)warnings.push("Дополнительные поля верхнего уровня и animation сохранены, но не проверяются редактором.");
    if(Array.isArray(a.frames)&&a.frames.some(s=>isObj(s)&&Object.keys(s).some(k=>!["index","time"].includes(k))))warnings.push("Неизвестные ключи внутри frames нормализуются в index/time.");
    return{...g,ticks,interpolate:!!a.interpolate,seq,raw,warnings};
  }
  function metaFrom(asset){
    const g=dimensions(asset.width,asset.height,asset.frameHeight), seq=normalizeSequence(asset.seq,g.count);
    if(!nat(asset.ticks,1,LIMIT.ticks))throw Error("Базовый frametime вне лимита.");
    const raw=isObj(asset.raw)?cleanJson(asset.raw):{};
    const a=isObj(raw.animation)?raw.animation:{};
    raw.animation={...a,width:asset.width,height:asset.frameHeight,frametime:asset.ticks,interpolate:!!asset.interpolate,frames:seq.map(s=>s.ticks===asset.ticks?s.index:{index:s.index,time:s.ticks})};
    return raw;
  }
  function texturePath(namespace,path){
    if(typeof namespace!=="string"||!namespace||namespace.length>64||!/^[a-z0-9_.-]+$/.test(namespace)||namespace==="."||namespace==="..")throw Error("Namespace: только a-z, 0-9, подчёркивание, точка, дефис.");
    if(typeof path!=="string"||!path||path.length>200||!/^[a-z0-9_.\/-]+$/.test(path)||path.startsWith("/")||path.endsWith("/")||path.split("/").some(s=>s==="."||s===".."||!s)||path.toLowerCase().endsWith(".png"))throw Error("Путь: например block/crystal, без .png; только строчные ASCII, /, _, -, . и цифры.");
    if(namespace.length>64||path.split("/").some(s=>s.length>80))throw Error("Слишком длинное имя.");
    return "assets/"+namespace+"/textures/"+path+".png";
  }
  function modernVersion(value){
    const a=Array.isArray(value)?value: String(value).trim().split(".").map(x=>/^\d+$/.test(x)?Number(x):NaN);
    if(a.length<1||a.length>2||!nat(a[0],65)||!nat(a.length===2?a[1]:0))throw Error("Современный формат: major.minor, major ≥ 65 (например 69.0).");
    // Bare numbers are normalized to explicit minor zero, not open ended ranges.
    return[a[0],a.length===2?a[1]:0];
  }
  const versionCmp=(x,y)=>x[0]===y[0]?Math.sign(x[1]-y[1]):Math.sign(x[0]-y[0]);
  function packMeta(settings){
    const description=typeof settings.description==="string"?settings.description.trim():"";
    if(!description||description.length>256)throw Error("Описание пакета: от 1 до 256 символов.");
    if(settings.mode==="legacy"){
      const legacy=typeof settings.legacy==="string"&&/^\d+$/.test(settings.legacy)?Number(settings.legacy):settings.legacy;
      if(!nat(legacy,1,64))throw Error("Для старого формата pack_format: целое 1–64.");
      return{pack:{pack_format:legacy,description}};
    }
    if(settings.mode!=="modern")throw Error("Выберите формат метаданных.");
    const min=modernVersion(settings.min),max=modernVersion(settings.max);
    if(versionCmp(min,max)>0)throw Error("Минимальный формат пакета больше максимального.");
    return{pack:{description,min_format:min,max_format:max}};
  }
  function tickInfo(seq,tick){
    if(!seq.length)return null;
    const total=seq.reduce((acc,s)=>acc+s.ticks,0);
    let t=((tick%total)+total)%total;
    for(let i=0;i<seq.length;i++){if(t<seq[i].ticks)return {step:i,progress:t/seq[i].ticks,index:seq[i].index,nextIndex:seq[(i+1)%seq.length].index,total};t-=seq[i].ticks;}
    return null;
  }
  function validation(asset){
    let errors=[],warnings=[],count=0,duration=0,path="";
    try{path=texturePath(asset.namespace,asset.path);}catch(e){errors.push(e.message);}
    try{const g=dimensions(asset.width,asset.height,asset.frameHeight);count=g.count;const m=metaFrom(asset);duration=asset.seq.reduce((sum,s)=>sum+s.ticks,0);if(count===1)warnings.push("Только один исходный кадр: движения не будет.");if(new Set(asset.seq.map(s=>s.index)).size<count)warnings.push("Некоторые исходные кадры не используются в цикле.");if(!power2(g.frameWidth)||!power2(g.frameHeight))warnings.push("Степень двойки обычно лучше подходит для атласов и mipmaps.");if(g.frameWidth!==g.frameHeight)warnings.push("Прямоугольные кадры: фактический вид зависит от модели/атласа.");if(Object.keys(m).some(k=>k!=="animation")||Object.keys(m.animation).some(k=>!["width","height","frametime","interpolate","frames"].includes(k)))warnings.push("Дополнительные ключи .mcmeta сохранены, но не валидировались.");if(Array.isArray(asset.raw?.animation?.frames)&&asset.raw.animation.frames.some(s=>isObj(s)&&Object.keys(s).some(k=>!["index","time"].includes(k))))warnings.push("Неизвестные ключи внутри frames будут отброшены при нормализации index/time.");}catch(e){errors.push(e.message);}
    return{errors,warnings,count,duration,path};
  }
  function checkPack(assets,settings,verifyPng=true){
    const errors=[],warnings=[],rows=[],paths=new Set();let byteSize=0,meta;
    if(!assets.length||assets.length>LIMIT.assets)errors.push("Пакет должен включать 1–"+LIMIT.assets+" текстур.");
    try{meta=packMeta(settings);}catch(e){errors.push(e.message);}
    for(const a of assets){
      let v=validation(a);let p=v.path;
      if(!a.png||!(a.png instanceof Uint8Array))v.errors.push("Нет бинарного PNG.");
      else {
        if(verifyPng)try{const actual=pngInfo(a.png);if(actual.width!==a.width||actual.height!==a.height)v.errors.push("PNG и параметры изображения расходятся.");}catch(e){v.errors.push(e.message);}
        byteSize+=a.png.length;
      }
      if(p&&paths.has(p))v.errors.push("Дублирующийся путь в пакете.");
      if(p)paths.add(p);
      const name=a.path||a.name||"Текстура";
      errors.push(...v.errors.map(x=>name+": "+x));warnings.push(...v.warnings.map(x=>name+": "+x));
      rows.push({name, ...v});
    }
    if(byteSize>LIMIT.pack)errors.push("Размер входных PNG превышает 64 МиБ.");
    return{errors,warnings,rows,meta,byteSize};
  }
  function safeZipName(name){
    return typeof name==="string"&&name.length>0&&name.length<65000&&!name.startsWith("/")&&!name.endsWith("/")&&!name.includes("\\")&&!name.includes("\0")&&!/^[A-Za-z]:/.test(name)&&!name.split("/").some(s=>!s||s==="."||s==="..");
  }
  function zipStore(entries){
    if(!Array.isArray(entries)||!entries.length||entries.length>65535)throw Error("Неверное количество ZIP-файлов.");
    const seen=new Set(),prepared=[];
    let localLength=0,centralLength=0;
    for(const entry of entries){
      if(!safeZipName(entry.name)||seen.has(entry.name))throw Error("Небезопасный или повторный путь ZIP.");
      seen.add(entry.name);
      const name=encode(entry.name),data=entry.bytes instanceof Uint8Array?entry.bytes:encode(entry.bytes);
      if(name.length>65535)throw Error("Слишком длинное имя ZIP.");
      const crc=crc32(data);
      prepared.push({name,data,crc,offset:localLength});
      localLength+=30+name.length+data.length;centralLength+=46+name.length;
      if(localLength+centralLength+22>LIMIT.pack+8*1024*1024)throw Error("ZIP превышает лимит редактора.");
    }
    const out=new Uint8Array(localLength+centralLength+22),dv=new DataView(out.buffer);
    const u16=(pos,n)=>dv.setUint16(pos,n,true),u32=(pos,n)=>dv.setUint32(pos,n,true);
    const flags=0x800,time=0,date=(46<<9)|(1<<5)|1; // 2026-01-01 fixed, reproducible.
    let p=0,q=localLength;
    for(const e of prepared){
      u32(p,0x04034b50);u16(p+4,20);u16(p+6,flags);u16(p+8,0);u16(p+10,time);u16(p+12,date);u32(p+14,e.crc);u32(p+18,e.data.length);u32(p+22,e.data.length);u16(p+26,e.name.length);u16(p+28,0);
      out.set(e.name,p+30);out.set(e.data,p+30+e.name.length);p+=30+e.name.length+e.data.length;
      u32(q,0x02014b50);u16(q+4,20);u16(q+6,20);u16(q+8,flags);u16(q+10,0);u16(q+12,time);u16(q+14,date);u32(q+16,e.crc);u32(q+20,e.data.length);u32(q+24,e.data.length);u16(q+28,e.name.length);u16(q+30,0);u16(q+32,0);u16(q+34,0);u16(q+36,0);u32(q+38,0);u32(q+42,e.offset);out.set(e.name,q+46);q+=46+e.name.length;
    }
    u32(q,0x06054b50);u16(q+4,0);u16(q+6,0);u16(q+8,prepared.length);u16(q+10,prepared.length);u32(q+12,centralLength);u32(q+16,localLength);u16(q+20,0);
    return out;
  }

  // Read only ordinary single-volume ZIP32 archives. No extraction to disk.
  function openZip(input){
    const bytes=input instanceof Uint8Array?input:new Uint8Array(input);
    if(bytes.length<22||bytes.length>LIMIT.pack)throw Error("ZIP должен быть обычным архивом до 64 МиБ.");
    const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=p=>dv.getUint16(p,true),u32=p=>dv.getUint32(p,true);
    let eocd=-1;
    for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===bytes.length){eocd=i;break;}
    if(eocd<0)throw Error("Конец ZIP не найден (архив повреждён или не ZIP).");
    if(u16(eocd+4)!==0||u16(eocd+6)!==0||u16(eocd+8)!==u16(eocd+10))throw Error("Многотомные ZIP не поддерживаются.");
    const count=u16(eocd+10),csize=u32(eocd+12),coff=u32(eocd+16);
    if(count===65535||csize===0xffffffff||coff===0xffffffff)throw Error("ZIP64 не поддерживается.");
    if(count>LIMIT.zipEntries||coff+csize!==eocd)throw Error("Таблица ZIP повреждена или более "+LIMIT.zipEntries+" записей.");
    let entries=[],seen=new Set(),ranges=[],p=coff,total=0;
    const decoder=new TextDecoder("utf-8",{fatal:true});
    for(let i=0;i<count;i++){
      if(p+46>eocd||u32(p)!==0x02014b50)throw Error("Повреждённая таблица ZIP.");
      const madeBy=u16(p+4)>>>8,flags=u16(p+8),method=u16(p+10),crc=u32(p+16),compressed=u32(p+20),size=u32(p+24),nameLen=u16(p+28),extraLen=u16(p+30),commentLen=u16(p+32),disk=u16(p+34),ext=u32(p+38),off=u32(p+42);
      const nstart=p+46,next=nstart+nameLen+extraLen+commentLen;
      if(next>eocd||!nameLen||disk!==0)throw Error("Неверные поля ZIP.");
      if((flags&~0x080e)!==0||flags&1)throw Error("Зашифрованные или нестандартные записи ZIP не поддерживаются.");
      if(![0,8].includes(method))throw Error("ZIP использует неподдерживаемый метод сжатия "+method+".");
      if(compressed===0xffffffff||size===0xffffffff||off===0xffffffff)throw Error("ZIP64 не поддерживается.");
      if(madeBy===3&&((ext>>>16)&0xf000)===0xa000)throw Error("Символические ссылки в ZIP не поддерживаются.");
      const nbytes=bytes.subarray(nstart,nstart+nameLen);let name;try{name=decoder.decode(nbytes);}catch(_){throw Error("Имя файла ZIP не в ASCII/UTF-8.");}
      const isDir=name.endsWith("/");
      if(!safeZipName(isDir?name.slice(0,-1):name)||seen.has(name)||/[\x00-\x1f\x7f]/.test(name))throw Error("Небезопасный или повторный путь внутри ZIP.");
      seen.add(name);
      if(isDir&&(size!==0||compressed!==0&&method===0))throw Error("Каталог ZIP содержит данные.");
      if(method===0&&compressed!==size)throw Error("Размер несжатой записи ZIP не совпадает.");
      total+=size;if(total>LIMIT.zipExpanded)throw Error("Распакованный ZIP превышает лимит 128 МиБ.");
      if(off+30>coff||u32(off)!==0x04034b50)throw Error("Локальная запись ZIP отсутствует.");
      const localFlags=u16(off+6),localMethod=u16(off+8),localNameLen=u16(off+26),localExtraLen=u16(off+28),dataOffset=off+30+localNameLen+localExtraLen;
      if(localFlags!==flags||localMethod!==method||localNameLen!==nameLen||dataOffset+compressed>coff)throw Error("Локальная запись ZIP расходится с таблицей.");
      if(!nbytes.every((x,j)=>bytes[off+30+j]===x))throw Error("Имя локальной записи ZIP расходится с таблицей.");
      if(!(flags&8)&&(u32(off+14)!==crc||u32(off+18)!==compressed||u32(off+22)!==size))throw Error("Локальные размеры или CRC ZIP расходятся с таблицей.");
      ranges.push([off,dataOffset+compressed]);entries.push({name,isDir,method,crc,compressed,size,dataOffset});p=next;
    }
    if(p!==eocd)throw Error("Рассогласование размера таблицы ZIP.");
    ranges.sort((a,b)=>a[0]-b[0]);for(let i=1;i<ranges.length;i++)if(ranges[i][0]<ranges[i-1][1])throw Error("Записи ZIP пересекаются.");
    const byName=new Map(entries.map(e=>[e.name,e]));
    async function read(name,max=LIMIT.file){
      const e=byName.get(name);if(!e||e.isDir)throw Error("Файл не найден в ZIP: "+name);
      if(e.size>max)throw Error("Запись ZIP превышает лимит: "+name);
      const raw=bytes.subarray(e.dataOffset,e.dataOffset+e.compressed);let out;
      if(e.method===0)out=raw.slice();
      else {
        if(typeof DecompressionStream!=="function")throw Error("Браузер не умеет распаковывать DEFLATE ZIP; попробуй современный Chromium/Firefox или ZIP без сжатия.");
        let ds;try{ds=new DecompressionStream("deflate-raw");}catch(_){throw Error("Браузер не поддерживает DEFLATE raw; используй ZIP без сжатия.");}
        const reader=new Blob([raw]).stream().pipeThrough(ds).getReader();let parts=[],len=0;
        try{
          while(true){const {done,value}=await reader.read();if(done)break;len+=value.length;if(len>e.size||len>max){await reader.cancel();throw Error("Фактический размер распакованного файла превышает объявленный.");}parts.push(value);}
        }catch(err){try{await reader.cancel();}catch(_){}throw Error("DEFLATE: "+err.message);}
        out=new Uint8Array(len);let pos=0;for(const value of parts){out.set(value,pos);pos+=value.length;}
      }
      if(out.length!==e.size||crc32(out)!==e.crc)throw Error("Размер или CRC распакованной записи не совпадает: "+name);
      return out;
    }
    return{entries,has:name=>byName.has(name),read,size:bytes.length,expandedSize:total};
  }
  function inspectPackMeta(raw){
    let errors=[],warnings=[],summary={};
    if(!isObj(raw)||!isObj(raw.pack))return{errors:["pack.mcmeta не содержит объект pack."],warnings,summary};
    const p=raw.pack;
    if(!own(p,"description")||p.description===null)errors.push("pack.mcmeta: не указано описание.");
    summary.description=typeof p.description==="string"?p.description.slice(0,160):"Компонент текста/другой формат";
    if(own(p,"pack_format")){
      summary.pack_format=p.pack_format;if(!nat(p.pack_format,1))errors.push("pack_format должен быть положительным целым.");
    }
    const version=(v,max=false)=>{
      let a=Array.isArray(v)?v:[v];if(a.length<1||a.length>2||!nat(a[0],1)||(a.length===2&&!nat(a[1])))throw Error("Неверное min_format или max_format.");
      return[a[0],a.length===2?a[1]:max?0x7fffffff:0];
    };
    if(own(p,"min_format")||own(p,"max_format")){
      summary.min_format=p.min_format;summary.max_format=p.max_format;
      try{
        const lo=version(p.min_format),hi=version(p.max_format,true);
        if(versionCmp(lo,hi)>0)errors.push("min_format > max_format.");
        if(lo[0]>=65&&own(p,"supported_formats"))errors.push("В новом диапазоне от 65 поле supported_formats не допускается.");
        if(lo[0]<65){
          if(!own(p,"pack_format")||!own(p,"supported_formats"))errors.push("Диапазон включает старый формат: нужны pack_format и supported_formats.");
          warnings.push("Смешанный диапазон старого и нового форматов: содержимое supported_formats этим инструментом не проверяется.");
        }
      }catch(e){errors.push(e.message);}
    } else if(!own(p,"pack_format"))errors.push("В pack.mcmeta отсутствуют поля версии.");
    else if(nat(p.pack_format,65))warnings.push("Для современного формата от 65 обычно нужны min_format и max_format. Проверь версию игры.");
    if(own(p,"supported_formats"))summary.supported_formats=p.supported_formats;
    return {errors,warnings,summary};
  }
  async function inspectZip(input){
    const archive=openZip(input),report={scope:"ZIP32: pack.mcmeta и анимированные текстуры основного слоя; модели, атласы, overlays и запуск игры не проверяются.",files:archive.entries.filter(e=>!e.isDir).length,zipBytes:archive.size,expandedBytes:archive.expandedSize,pack:null,errors:[],warnings:[],textures:[],incomplete:false,stagedCount:0};
    const decoder=new TextDecoder("utf-8",{fatal:true});
    async function json(name){return JSON.parse(decoder.decode(await archive.read(name,LIMIT.meta)));}
    if(!archive.has("pack.mcmeta"))report.errors.push("pack.mcmeta отсутствует в корне ZIP (возможно, лишняя папка-обёртка).");
    else try{const p=inspectPackMeta(await json("pack.mcmeta"));report.pack=p.summary;report.errors.push(...p.errors);report.warnings.push(...p.warnings);}catch(e){report.errors.push("pack.mcmeta: "+e.message);}
    const pattern=/^assets\/([a-z0-9_.-]+)\/textures\/(.+)\.png\.mcmeta$/;
    const relevant=archive.entries.filter(e=>!e.isDir&&pattern.test(e.name));
    const mismatchedPaths=archive.entries.filter(e=>!e.isDir&&e.name.startsWith("assets/")&&/\/textures\/.+\.png\.mcmeta$/i.test(e.name)&&!pattern.test(e.name));
    for(const e of mismatchedPaths.slice(0,15))report.warnings.push("Нестандартное имя sidecar: "+e.name);
    const otherPng=archive.entries.filter(e=>!e.isDir&&/^assets\/[a-z0-9_.-]+\/textures\/.+\.png$/.test(e.name)&&!archive.has(e.name+".mcmeta")).length;
    report.staticPngWithoutSidecar=otherPng;
    if(relevant.length>LIMIT.zipMetaEntries){report.incomplete=true;report.warnings.push("Проверены первые "+LIMIT.zipMetaEntries+" sidecar из "+relevant.length+". Остальные не просмотрены.");}
    if(archive.entries.some(e=>!e.isDir&&/\/assets\/[^/]+\/textures\/.*\.png\.mcmeta$/.test(e.name)&&!e.name.startsWith("assets/")))report.warnings.push("Sidecar в overlay/вложенных каталогах не анализируются.");
    let staged=[],stagedBytes=0;
    for(const entry of relevant.slice(0,LIMIT.zipMetaEntries)){
      const m=entry.name.match(pattern),ns=m[1],path=m[2],name=entry.name.slice(0,-7); // remove '.mcmeta'
      let row={file:entry.name,state:"ok",detail:""};report.textures.push(row);
      try{
        const expected=texturePath(ns,path);if(expected!==name||!archive.has(name))throw Error("Нет соответствующего PNG в этом же пути.");
        const meta=await json(entry.name);
        if(!isObj(meta))throw Error("Sidecar не является объектом JSON.");
        if(!own(meta,"animation")){row.state="skip";row.detail="Нет animation; не анимированный sidecar.";continue;}
        const png=await archive.read(name,LIMIT.file),info=pngInfo(png),parsed=parseMeta(meta,info);
        const asset={namespace:ns,path,name:name.split("/").at(-1),png,width:info.width,height:info.height,frameHeight:parsed.frameHeight,ticks:parsed.ticks,seq:parsed.seq,interpolate:parsed.interpolate,raw:meta};
        const v=validation(asset);if(v.errors.length)throw Error(v.errors.join(" "));
        row.detail=parsed.count+" кадров · "+parsed.seq.length+" шагов · "+v.duration+" т";
        if(v.warnings.length||parsed.warnings.length){row.state="warning";row.detail+="; "+[...v.warnings,...parsed.warnings].join(" ");}
        if(staged.length<LIMIT.assets&&stagedBytes+png.length<=LIMIT.pack){staged.push(asset);stagedBytes+=png.length;row.staged=true;}
        else{row.staged=false;row.detail+="; превышен лимит импорта, проверка выполнена.";report.incomplete=true;}
      }catch(e){row.state=e.message.startsWith("Этот редактор")?"skip":"error";row.detail=e.message;}
    }
    report.stagedCount=staged.length;report.errorTextures=report.textures.filter(r=>r.state==="error").length;report.skippedTextures=report.textures.filter(r=>r.state==="skip").length;
    return{report,staged};
  }
  const stringify=x=>JSON.stringify(x,null,2)+"\n";
  function buildPack(assets,settings){
    const check=checkPack(assets,settings);
    if(check.errors.length)throw Error(check.errors.join("\n"));
    let entries=[{name:"pack.mcmeta",bytes:stringify(check.meta)}];
    for(const a of assets){
      const p=texturePath(a.namespace,a.path);
      entries.push({name:p,bytes:a.png},{name:p+".mcmeta",bytes:stringify(metaFrom(a))});
    }
    return{bytes:zipStore(entries),entries:entries.map(x=>x.name),check};
  }
  function slug(name){
    let s=String(name).replace(/\.png$/i,"").toLowerCase().replace(/[^a-z0-9_.-]+/g,"_").replace(/^[._-]+|[._-]+$/g,"").slice(0,60);
    return s||"texture";
  }
  return{LIMIT,crc32,pngInfo,dimensions,defaults,preset,normalizeSequence,parseMeta,metaFrom,texturePath,modernVersion,packMeta,tickInfo,validation,checkPack,zipStore,openZip,inspectPackMeta,inspectZip,buildPack,stringify,slug};
});
