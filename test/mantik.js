// kullanım: node logic.js <www klasörü>
const fs=require('fs'),vm=require('vm'),path=require('path');
const dir=process.argv[2];let ok=0,bad=0;
const t=(n,c,x)=>{c?ok++:bad++;console.log((c?'  ok   ':'  HATA ')+n+(c?'':'  -> '+JSON.stringify(x)))};
const ls={};const st={getItem:k=>k in ls?ls[k]:null,setItem:(k,v)=>{ls[k]=String(v)},removeItem:k=>delete ls[k]};
const el=()=>new Proxy(function(){}, {get:(o,k)=>k===Symbol.toPrimitive?()=>'':k==='length'?0:k===Symbol.iterator?undefined:el(),set:()=>true,apply:()=>el()});
const c={console:{log(){}},localStorage:st,document:{getElementById:()=>el(),addEventListener(){},querySelectorAll:()=>[],visibilityState:'visible',body:el(),createElement:()=>el()},navigator:{onLine:true},setTimeout,clearTimeout,setInterval,clearInterval,Date,Math,JSON,Audio:function(){return el()},Blob,atob,btoa,URL,fetch:async()=>{throw new Error('ağ yok')},indexedDB:{}};
c.window=c;c.globalThis=c;vm.createContext(c);
for(const f of ['rehber.js','obd.js','brain.js','muzik.js'])vm.runInContext(fs.readFileSync(path.join(dir,f),'utf8'),c,{filename:f});
const app=fs.readFileSync(path.join(dir,'app.js'),'utf8');
const g=(n)=>{const m=app.match(new RegExp('function '+n+'\\([\\s\\S]*?\\n\\}'));if(m)vm.runInContext(m[0],c)};
g('piperParts');g('isStopPhrase');g('wakeSplit');
for(const n of ['STOP_RE','WAKE_RE']){const m=app.match(new RegExp('const '+n+' = .*;'));vm.runInContext(m[0].replace('const ','var '),c)}
const r=(s)=>vm.runInContext(s,c);
(async()=>{
 console.log('Seslendirme');
 for(const s of ['Fiyatı 15.000 lira.','Sıcaklık 12.5 derece efendim.','Toplantı 14.30 saatinde başlıyor.']){const p=r(`piperParts(${JSON.stringify(s)})`);t('sayı bölünmez: '+s,p.length===1,p)}
 const p2=r(`piperParts('İlk cümle bu. İkinci cümle de bu! Üçüncü?')`);t('cümleler ayrılır',p2.length>=2,p2);
 const long='Bugün dolar kuru yaklaşık kırk iki lira seviyesinde ve altının gramı 15.000 liraya yaklaşmış durumda efendim. Dilerseniz ayrıntıları da araştırabilirim, birkaç kaynağa bakmam yeterli.';
 const sf=r(`splitFirst(${JSON.stringify(long)})`);t('ilk parça sayı ortasında bitmez',!/\d\.$/.test(sf[0]),sf);t('parçalar metni korur',(sf[0]+' '+sf[1]).replace(/\s+/g,' ').trim()===long,sf);
 console.log('Hafıza');
 r(`saveMemory([{text:'Adım Efe',category:'kisisel'},{text:'Kahveyi sade içer',category:'tercih'}])`);
 await r(`runTool('forget',{text:''},{})`);t('boş "unut" hafızayı silmez',r('memory().length')===2,r('memory()'));
 await r(`runTool('forget',{text:'kahve'},{})`);t('"kahve" silinir',r('memory().length')===1);
 await r(`runTool('remember',{},{})`);t('boş bilgi kaydedilmez',r('memory().every(m=>!!m.text)'),r('memory()'));
 r(`saveMemory([{text:"Parola ipucu $& ve $' işareti",category:'bilgi'}])`);t('hafızadaki $ işaretleri bozulmaz',r('systemPrompt()').includes("$& ve $' işareti"));
 console.log('Hatırlatıcı');
 c.Capacitor={Plugins:{LocalNotifications:{getPending:async()=>({notifications:[{id:1},{id:2},{id:3}]})}}};
 r(`saveReminders([{id:1,text:'geçmiş',at:Date.now()-60000},{id:2,text:'gelecek',at:Date.now()+60000},{id:3,text:'her gün',at:Date.now()-60000,daily:true}])`);
 t('çalmış hatırlatıcı listeden düşer, günlük kalır',(await r('syncReminders()')).map(x=>x.id).join()==='2,3',r('reminders()'));delete c.Capacitor;
 console.log('Sohbet');
 r(`saveCfg({key:'x',yerel:true});store.set('models',{model:'a',candidates:['a','b'],fast:'',at:Date.now()})`);
 c.fetch=async(u,o)=>({ok:true,status:200,text:async()=>JSON.stringify(JSON.parse(o.body).model==='a'?{}:{choices:[{message:{content:'Merhaba'}}]})});
 let a;try{a=await r(`runTurn('selam',{})`)}catch(e){a='! '+e.message}t('boş cevapta sıradaki model denenir',a==='Merhaba',a);
 r('clearHistory()');c.fetch=()=>new Promise(()=>{});const t0=Date.now();const pr=r(`runTurn('uzun soru',{})`).catch(e=>'! '+e.message);setTimeout(()=>r('cancelTurn()'),100);
 a=await Promise.race([pr,new Promise(z=>setTimeout(()=>z('BEKLİYOR'),2500))]);t('durdur düğmesi hemen etki eder',a==='Durdum.',a+' '+(Date.now()-t0)+'ms');
 console.log('Komutlar');
 for(const [s,w] of [['obd modunu aç',1],['hata kodlarını tara',1],['bugün hava nasıl',0],['aracımı nereye park ettim',0]])t('OBD: '+s,!!r(`OBD.command(${JSON.stringify(s)})`)===!!w);
 for(const [s,w] of [['Jarvis bugün hava nasıl','bugün hava nasıl'],['hey carvis','' ],['servis nerede',null],['Saat kaç Jarvis','Saat kaç'],['yarvis ışığı aç','ışığı aç'],['jar vis saat kaç','saat kaç'],['garaj nerede',null],['yarı fiyatına mı',null],['her var olan',null],['yer var mı',null],['gür ve gur var',null]])t('uyandırma: '+s,r(`wakeSplit(${JSON.stringify(s)})`)===w,r(`wakeSplit(${JSON.stringify(s)})`));
 const rows=[{id:1,ad:'Annem',numara:'05321112233'},{id:2,ad:'Ali Yılmaz',numara:'05321112234'},{id:3,ad:'Ali Kaya',numara:'05321112235'},{id:4,ad:'Selim',numara:'05321112236'}];c.rows=rows;
 for(const [s,n] of [['annemi',1],["Ali'yi",2],["Ali Kaya'yı",1],["Selime'yi",0]])t('rehber: '+s,r(`REH.match(rows,${JSON.stringify(s)},true)`).length===n,r(`REH.match(rows,${JSON.stringify(s)},true)`));
 t('numara biçimi',r(`REH.intl('0532 111 22 33')`)==='905321112233');
 r('OBD._t.setProto(6)');const d=r(`OBD._t.parseDtcs('7E8 06 43 02 01 71 03 00\\r',3)`);t('OBD: P0171+P0300',d.codes.join()==='P0171,P0300',d);
 const d2=r(`OBD._t.parseDtcs('7E8100A430401710300\\r7E82104200101000000\\r',3)`);t('OBD çok parçalı 4 kod',d2.codes.length===4,d2);
 t('OBD: NO DATA "arıza yok" sayılmaz',!r(`OBD._t.parseDtcs('NO DATA',3)`).answered);
 for(const [s,w] of [['teşekkürler',1],['tamam bu kadar',1],['bu kadar uzun süren yolu kısalt lütfen',0]])t('bitirme: '+s,r(`isStopPhrase(${JSON.stringify(s)})`)===!!w);
 console.log(`\n${ok} geçti, ${bad} kaldı`);process.exit(0);
})();
