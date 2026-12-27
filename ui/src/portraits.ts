import {invoke} from "@tauri-apps/api/core";
import {type AccountView} from "./api";
import type {RankLike} from "./ranks";

export interface PublicStats {
  fetchedAt:number;
  icon:string|null;
  iconId?:number|null;
  championIcons?:Record<string,string>;
  wins:number|null;
  losses:number|null;
  flex:RankLike|null;
  champions:{name:string,wins:number,losses:number}[];
  matches:{champion:string,win:boolean,kills:number,deaths:number,assists:number,minutes:number}[];
}

export const publicId=(a:AccountView)=>!!a.name && /^[^#]+#[^#\s]+$/u.test(a.name.trim());
const eligible=(a:AccountView)=>publicId(a)&&!a.riotIdNotFound;
export const validImage=(s?:string|null)=>s && /^data:image\/(?:jpeg|png|webp),[A-Za-z0-9%._~-]+$/.test(s)?s:"";
const key=(a:AccountView)=>JSON.stringify([a.region,a.name]);
type Entry={at:number;value?:PublicStats;error?:string;icon:string;full:boolean};
const cache=new Map<string,Entry>();
// At most five champion portraits per profile. Keep the lightweight stats and
// summoner icons available when scrolling back through the library.
const detailed=new Set<string>();
const MAX_DETAILED=16;
const PROFILE_TTL=300_000, RETRY_DELAY=60_000;
type Job={account:AccountView;key:string;full:boolean;refresh:boolean};
const jobs=new Map<string,Job>(), inflight=new Map<string,Job>();
const rows=new Map<Element,{account:AccountView;key:string}>();
const byProfile=new Map<string,Set<Element>>();
const visible=new Set<Element>();
const deferred=new Map<string,AccountView>();
let pausedUntil=0, pumpTimer=0, nextPump=0, active=0, selected="", detailTimer=0;
let refreshTimer=0, selectedDetails=true;
let selectedAccount:AccountView|undefined;

async function request(a:AccountView,portraits:boolean,refresh:boolean):Promise<PublicStats>{
  if(import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)){
    await new Promise(r=>setTimeout(r,a.name.startsWith("Lux")?400:100));
    const wins=a.name.startsWith("Lux")?48:44;
    return {fetchedAt:Date.now(),wins,losses:80-wins,icon:null,flex:{tier:"Gold",division:"I",lp:"51"},champions:[],matches:["Vi","Jax","Vi","Gwen","Vi"].map((champion,i)=>({champion,win:i%2===0,kills:5+i,deaths:3,assists:9-i,minutes:25+i}))};
  }
  return invoke<PublicStats>("profile_stats",{riotId:a.name,region:a.region,portraits,refresh});
}
export const art=(a:AccountView)=>eligible(a)?cache.get(key(a))?.icon||"":"";
export const stats=(a:AccountView)=>eligible(a)?cache.get(key(a)):undefined;
export const profileRows=(a:AccountView):Iterable<Element>=>byProfile.get(key(a))??[];

function rememberDetails(k:string){
  detailed.delete(k);
  detailed.add(k);
  if(detailed.size<=MAX_DETAILED)return;
  for(const oldKey of detailed){
    if(oldKey===selected)continue;
    detailed.delete(oldKey);
    const old=cache.get(oldKey);
    if(old?.value){
      delete old.value.championIcons;
      old.full=false;
    }
    break;
  }
}

export function forget(a:AccountView){
  const k=key(a);
  cache.delete(k);jobs.delete(k);inflight.delete(k);deferred.delete(k);detailed.delete(k);
  if(k===selected){clearTimeout(detailTimer);detailTimer=0;selected="";selectedAccount=undefined}
}
function hasVisibleRow(k:string){
  const group=byProfile.get(k);
  if(group)for(const row of group)if(visible.has(row)&&row.isConnected)return true;
  return false;
}
function schedulePump(delay:number){
  if(document.hidden||active>=2||jobs.size===0)return;
  const now=Date.now();
  const due=Math.max(now+delay,pausedUntil);
  if(pumpTimer&&nextPump<=due)return;
  clearTimeout(pumpTimer);
  nextPump=due;
  pumpTimer=window.setTimeout(pump,due-now);
}
function publish(account:AccountView){
  window.dispatchEvent(new CustomEvent("la-profile",{detail:account}));
}
const fresh=(entry:Entry,full:boolean)=>Date.now()-entry.at<(entry.error?RETRY_DELAY:PROFILE_TTL)
  && (!!entry.error||!full||entry.full);
function pump(){
  clearTimeout(pumpTimer);
  pumpTimer=0;
  if(document.hidden||active>=2||jobs.size===0)return;
  if(Date.now()<pausedUntil){schedulePump(0);return}
  // Skip rows scrolled away without recursive calls or scanning the whole list.
  let next=inflight.has(selected)?undefined:jobs.get(selected);
  // An enrichment request for an old selection is redundant when its icon is
  // already cached. This also covers a switch to TFT before the queue drains.
  const cached=next&&cache.get(selected);
  if(next&&cached&&!next.refresh&&fresh(cached,selectedDetails&&next.full)){
    jobs.delete(selected);
    next=undefined;
  }
  if(!next)for(const candidate of jobs.values()){
    if(inflight.has(candidate.key))continue;
    const old=cache.get(candidate.key);
    if((candidate.refresh||!old||!fresh(old,false))&&hasVisibleRow(candidate.key)){next=candidate;break}
    jobs.delete(candidate.key);
  }
  const job=next;
  if(!job)return;
  const k=job.key;
  jobs.delete(k);
  const prior=cache.get(k);
  active++;inflight.set(k,job);
  // A queued selection may have changed before a slot became available.
  const withChampions=k===selected && selectedDetails && job.full && !!prior?.value;
  request(job.account,withChampions,job.refresh).then(value=>{
    if(inflight.get(k)!==job)return;
    const icon=validImage(value.icon)||prior?.icon||"";
    const full=withChampions||(!value.champions.length&&!value.matches.length);
    cache.set(k,{at:Date.now(),value,icon,full});
    if(value.championIcons)rememberDetails(k);
    else detailed.delete(k);
  }).catch((e:unknown)=>{
    if(inflight.get(k)!==job)return;
    const error=(e as {code?:string})?.code||"failed";
    if(error==="profile_rate_limited")pausedUntil=Date.now()+RETRY_DELAY;
    detailed.delete(k);
    cache.set(k,{at:Date.now(),error,icon:prior?.icon||"",full:false});
  }).finally(()=>{
    active--;
    if(inflight.get(k)===job){
      inflight.delete(k);
      if(document.hidden)deferred.set(k,job.account);
      else publish(job.account);
    }
    schedulePump(160);
  });
  schedulePump(160);
}
function enqueue(a:AccountView,full=false,refresh=false){
  if(document.hidden||!eligible(a))return;
  const k=key(a),old=cache.get(k),pending=inflight.get(k);
  // A manual refresh during an automatic read needs one forced follow-up.
  // Keep the existing request in flight and merge repeated clicks by key.
  if(pending&&(!refresh||pending.refresh))return;
  if(!refresh&&old&&fresh(old,full))return;
  const prior=jobs.get(k);
  jobs.set(k,{account:a,key:k,full:full||!!prior?.full,refresh:refresh||!!prior?.refresh});
  if(!pending)schedulePump(20);
}
const observer=new IntersectionObserver(items=>{
  for(const entry of items){
    const row=entry.target;
    const target=rows.get(row);
    if(!entry.isIntersecting||!target||!row.isConnected){visible.delete(row);continue}
    visible.add(row);
    enqueue(target.account,selectedDetails&&target.key===selected);
  }
});
function detach(row:Element,k:string){
  const group=byProfile.get(k);
  group?.delete(row);
  if(group?.size===0)byProfile.delete(k);
}
export function observeAccount(row:Element,a:AccountView){
  const previous=rows.get(row);
  const k=eligible(a)?key(a):"";
  if(!previous)observer.observe(row);
  if(previous?.key!==k){
    if(previous?.key)detach(row,previous.key);
    if(k){
      const group=byProfile.get(k)??new Set<Element>();
      group.add(row);
      byProfile.set(k,group);
    }
  }
  if(previous?.account===a&&previous.key===k)return;
  rows.set(row,{account:a,key:k});
  if(visible.has(row))enqueue(a,selectedDetails&&k===selected);
}
export function unobserveAccount(row:Element){
  const k=rows.get(row)?.key;
  if(k)detach(row,k);
  observer.unobserve(row);visible.delete(row);rows.delete(row);
}
export function requestSelected(a:AccountView|undefined,details=true){
  selectedAccount=a;
  const k=a&&eligible(a)?key(a):"";
  if(selected!==k||selectedDetails!==details){
    clearTimeout(detailTimer);detailTimer=0;selected=k;selectedDetails=details;
    if(details&&detailed.has(k))rememberDetails(k);
  }
  if(document.hidden||!a||!k)return;
  const old=cache.get(k);
  if((old&&fresh(old,details))||inflight.has(k)||detailTimer)return;
  detailTimer=window.setTimeout(()=>{
    detailTimer=0;
    if(selected===k)enqueue(a,details);
  },160);
}
export function refreshPortraits(force=false){
  if(document.hidden)return;
  if(selectedAccount)enqueue(selectedAccount,selectedDetails,force);
  for(const row of visible){
    const target=rows.get(row);
    if(row.isConnected&&target&&target.key!==selected)enqueue(target.account,false,force);
  }
  pump();
}
function monitorVisibleProfiles(){
  clearInterval(refreshTimer);
  if(document.hidden){
    clearTimeout(detailTimer);detailTimer=0;
    clearTimeout(pumpTimer);pumpTimer=0;
    return;
  }
  for(const account of deferred.values())publish(account);
  deferred.clear();
  refreshPortraits();
  refreshTimer=window.setInterval(refreshPortraits,60_000);
}
document.addEventListener("visibilitychange",monitorVisibleProfiles);
monitorVisibleProfiles();
