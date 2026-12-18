/* ===== DATA ADAPTER: interfaz unica de datos que usa la UI =====
   La UI (storefront, admin, motor de audio) solo importa este modulo.
   Detras hay dos backends:
     · local    -> localAdapter.js  (localStorage + IndexedDB)   [sin .env]
     · remote   -> remoteAdapter.js (Supabase: tabla beats + buckets) [.env con claves]
   La UI es SIEMPRE sincrona: lee de una caché en memoria que se rellena en init().
   Las escrituras se aplican a la caché al instante y se persisten en segundo plano;
   si el backend remoto falla se emite el evento "shop:sync" (el admin lo enseña como toast)
   y se vuelve a leer el servidor para no dejar datos fantasma. */
import { localAdapter } from "./localAdapter.js";
import { slugify } from "../lib/utils.js";
import { SEED } from "../data/seed.js";
import { isConfigured } from "../config/supabase.js";

const dataAdapter=(()=>{
  const KEY="shop:products",subs=[],t0=Date.parse("2026-01-01");
  const REMOTE=isConfigured;                 // ¿hay claves de Supabase en .env?
  let list=null,ready=false,mode=REMOTE?"remote":"local";
  const now=()=>new Date().toISOString();
  const live=()=>(list||[]).filter(p=>!p.deletedAt);
  const notify=()=>subs.forEach(f=>f());
  const emit=error=>dispatchEvent(new CustomEvent("shop:sync",{detail:{ok:!error,error}}));
  const remote=()=>import("./remoteAdapter.js");   // supabase-js solo se descarga si hay claves
  const NONPUB=new Set(["hidden","draft"]);

  /* --- catálogo inicial del modo local: SEED la primera vez, localStorage después --- */
  const fromSeed=()=>SEED.map((b,i)=>({...b,type:"beat",slug:b.slug||slugify(b.title),
    availability:NONPUB.has(b.status)?"available":b.status,
    status:NONPUB.has(b.status)?b.status:"published",
    createdAt:new Date(t0+i*864e5).toISOString(),updatedAt:new Date(t0+i*864e5).toISOString(),deletedAt:null}));
  const loadLocal=()=>{let l=localAdapter.kvGet(KEY,null);if(!l){l=fromSeed();localAdapter.kvSet(KEY,l)}return l};

  /* ---------- arranque ---------- */
  async function init(){
    if(ready)return list;
    if(REMOTE){
      try{list=await (await remote()).loadProducts()}
      catch(e){console.error("[supabase] no se pudo leer el catálogo; se muestra la copia local",e);list=loadLocal();emit(e)}
    }else list=loadLocal();
    ready=true;notify();return list
  }
  /* Vuelve a leer el backend. Devuelve true si algo cambió (la UI decide si recarga). */
  async function refresh(force){
    if(!REMOTE)return false;
    const before=JSON.stringify(list||[]);
    try{const next=await (await remote()).loadProducts();
      if(force||JSON.stringify(next)!==before){list=next;notify();return true}
    }catch(e){console.warn("[supabase] refresh",e)}
    return false
  }
  /* Persiste una escritura: en local es síncrono, en remoto va en segundo plano. */
  function write(op){
    if(mode!=="remote"){localAdapter.kvSet(KEY,list);notify();return}
    notify();
    remote().then(op).then(()=>{}).catch(e=>{console.error("[supabase]",e);emit(e);refresh(true)})
  }
  const strip=o=>{const{id:_i,createdAt:_c,updatedAt:_u,...rest}=o;return rest};

  /* ---------- Beats ---------- */
  const api={
    sub:f=>subs.push(f),
    getBeats:live,getBeat:id=>live().find(p=>p.id===id)||null,
    getPublishedBeats:()=>live().filter(p=>p.type==="beat"&&p.status==="published"),
    uniqueSlug(v,except){const b=slugify(v)||"beat";let n=b,i=2;
      while((list||[]).some(p=>p.slug===n&&p.id!==except))n=b+"-"+i++;return n},
    createBeat(p){
      const d=strip(p),t=now();
      const n=1+Math.max(0,...(list||[]).map(x=>+String(x.id).split("-")[1]||0));
      const id=mode==="remote"?crypto.randomUUID():"beat-"+String(n).padStart(3,"0");
      const r={type:"beat",availability:"available",status:"draft",...d,id,createdAt:t,updatedAt:t,deletedAt:null};
      list=[...(list||[]),r];
      write(rr=>rr.createProduct(r));
      return r},
    updateBeat(id,patch){
      const i=(list||[]).findIndex(p=>p.id===id);if(i<0)return null;
      const next=[...(list||[])];next[i]={...next[i],...strip(patch),id,updatedAt:now()};
      list=next;const r=next[i];
      write(rr=>rr.updateProduct(id,r));
      return r},
    deleteBeat:id=>api.updateBeat(id,{deletedAt:now()}),   // soft delete (igual en ambos backends)
    publishBeat:id=>api.updateBeat(id,{status:"published"}),
    unpublishBeat:id=>api.updateBeat(id,{status:"draft"})};
  const beats=api;

  /* ---------- Ajustes de la tienda ----------
     No hay columna para esto en Supabase y solo los usa el admin: se quedan en el navegador. */
  const SKEY="shop:settings",
        DEFAULTS={producer:"Zeven",store:"Beats & Sound",currency:"USD",previewDuration:30};
  const settings={
    get:()=>({...DEFAULTS,...localAdapter.kvGet(SKEY,{})}),
    update:patch=>localAdapter.kvSet(SKEY,{...localAdapter.kvGet(SKEY,{}),...patch})};

  /* ---------- Media ---------- */
  const media={
    get:ref=>mode==="remote"?remote().then(r=>r.getMedia(ref)):localAdapter.getMedia(ref),
    save:file=>mode==="remote"?remote().then(r=>r.saveMedia(file)):localAdapter.putMedia(file),
    remove:ref=>mode==="remote"?remote().then(r=>r.deleteMedia(ref)):localAdapter.deleteMedia(ref)};

  return{
    // ciclo de vida
    init,refresh,isRemote:()=>REMOTE,mode:()=>mode,
    importSeed:async()=>{const rr=await remote();let n=0;
      for(const s of fromSeed()){await rr.createProduct(s);n++}
      list=await rr.loadProducts();notify();return n},
    // beats
    getBeats:beats.getBeats,getBeat:beats.getBeat,getPublishedBeats:beats.getPublishedBeats,
    createBeat:beats.createBeat,updateBeat:beats.updateBeat,deleteBeat:beats.deleteBeat,
    publishBeat:beats.publishBeat,unpublishBeat:beats.unpublishBeat,
    uniqueSlug:beats.uniqueSlug,subscribe:beats.sub,
    // settings
    getSettings:settings.get,updateSettings:settings.update,
    // media
    getMedia:media.get,saveMedia:media.save,deleteMedia:media.remove};
})();

export { dataAdapter };
