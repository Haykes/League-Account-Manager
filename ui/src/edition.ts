import { invoke } from "@tauri-apps/api/core";
import { $, esc, toast, modal, reducedMotion, type ModalAction } from "./dom";
import { keyId, keyOf, accountLabel, type AccountView } from "./api";
import { lang, t, localeTag, localizeRank } from "./i18n";
import { type RankLike, type Mode, isRanked, rankLabel, rankOf, normalizeTier } from "./ranks";

import { getAppearance, roleIcon, roleName } from "./appearance";
import { publicId, art, requestSelected, stats, type PublicStats, validImage } from "./portraits";
const words = {
  fr:["Mes comptes","Favoris","Récents","Statistiques","Tous les rangs","Connexion","Niv.","Sélectionner","Tri par","Dernier accès","Profil précédent","Profil suivant","Réessayer","Victoires","Défaites","Matchs récents","Champions joués","Aucune donnée récente disponible","Chargement des statistiques…","Statistiques indisponibles","Profil public requis","Panorama","Favori","Fermer","V","D","Mot de passe à renseigner"],
  en:["My accounts","Favorites","Recent","Statistics","All tiers","Log in","Lv.","Select","Sort by","Last used","Previous profile","Next profile","Retry","Wins","Losses","Recent matches","Champions played","No recent data available","Loading statistics…","Statistics unavailable","Public profile required","Panorama","Favorite","Close","W","L","Password required"],
  de:["Konten","Favoriten","Zuletzt","Statistiken","Alle Ränge","Anmelden","St.","Auswählen","Sortieren","Zuletzt","Zurück","Weiter","Erneut versuchen","Siege","Niederlagen","Letzte Spiele","Champions","Keine aktuellen Daten","Lädt…","Statistiken nicht verfügbar","Profil erforderlich","Panorama","Favorit","Schließen","S","N","Passwort erforderlich"],
  es:["Mis cuentas","Favoritos","Recientes","Estadísticas","Rangos","Entrar","Nv.","Elegir","Orden","Último uso","Anterior","Siguiente","Reintentar","Victorias","Derrotas","Partidas recientes","Campeones","Sin datos recientes","Cargando…","Estadísticas no disponibles","Se requiere perfil público","Panorama","Favorito","Cerrar","V","D","Falta la contraseña"],
  pt:["Contas","Favoritos","Recentes","Estatísticas","Elos","Entrar","Nv.","Selecionar","Ordenar","Último uso","Anterior","Seguinte","Repetir","Vitórias","Derrotas","Partidas recentes","Campeões","Sem dados recentes","A carregar…","Sem estatísticas","Perfil necessário","Panorama","Favorito","Fechar","V","D","Palavra-passe em falta"],
  tr:["Hesaplar","Favoriler","Son","İstatistikler","Tüm ligler","Giriş","Sv.","Seç","Sırala","Son işlem","Önceki","Sonraki","Tekrar dene","Galibiyet","Mağlubiyet","Son maçlar","Şampiyonlar","Veri yok","Yükleniyor…","İstatistikler yok","Profil gerekli","Panorama","Favori","Kapat","G","M","Şifre gerekli"],
  zh:["我的账号","收藏","最近","统计","所有段位","登录","等级","选择","排序","最近使用","上一个","下一个","重试","胜场","负场","最近对局","常用英雄","暂无近期数据","加载中…","统计不可用","需要公开资料","Panorama","收藏","关闭","胜","负","需要密码"],
  zhTw:["我的帳號","收藏","最近","統計","所有牌位","登入","等級","選擇","排序","最近使用","上一個","下一個","重試","勝場","敗場","最近對戰","常用英雄","暫無近期資料","載入中…","統計無法使用","需要公開資料","Panorama","收藏","關閉","勝","負","需要密碼"],
};
export const word=(n:number)=>words[lang()][n]??words.en[n];
export const svg=(id:string)=>`<svg class="ico" aria-hidden="true"><use href="#v-${id}"/></svg>`;
export const uid=(a: AccountView)=>keyId(keyOf(a));
export const prefId=(a:AccountView)=>a.preferenceKey || (import.meta.env.DEV?"demo-"+uid(a):"");
export const norm=(value:string)=>value.toLowerCase().normalize("NFD").replace(/\p{M}/gu,"");
export {publicId,forget} from "./portraits";
export const french=(fr:string,en:string)=>lang()==="fr"?fr:en;
export const appearance=(a:AccountView)=>getAppearance(prefId(a));
export function initials(a:AccountView){
  return Array.from(accountLabel(a).split("#")[0].trim()).slice(0,2).join("").toLocaleUpperCase(localeTag())||"LA";
}
export function avatar(a:AccountView,large=false){
  const pic=art(a);
  const css=large?"heroAvatar":"avatar";
  return pic?`<img draggable="false" alt="" class="${css}" src="${pic}">`:
    `<span class="${css} monogram" aria-hidden="true">${esc(initials(a))}</span>`;
}
export function crest(rank:RankLike,title="",mode:Mode="lol"){
  const tier=normalizeTier(rank.tier);
  const image=tier==="Error"||tier==="Unranked"?"/ranks/unranked.png":"/league/ranks/"+tier.toLowerCase()+".png";
  return `<span class="rankBlock vTier ${tier}" data-game="${mode}" data-tooltip="${esc(title||rankLabel(rank))}">
   <span class="rankCrest emblem"><img draggable="false" alt="" src="${image}"></span>
   <span class="ranktxt"><strong class="rank-name">${esc(rankLabel(rank))}</strong>${isRanked(rank)&&rank.lp?`<small>${esc(rank.lp)} LP</small>`:""}</span></span>`;
}
export async function goDpm(a:AccountView){
  if(!publicId(a))return;
  if(import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)){toast("info","DPM · "+a.name);return}
  try{await invoke("open_dpm",{riotId:a.name,region:a.region})}catch{toast("error",t("toast.openFailed"))}
}
type Look=ReturnType<typeof getAppearance>;
export const glyph=(m:Look)=>`<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="${esc(m.symbol)}"/></svg>`;
export const marker=(m:Look, showRole = true)=>{
 const role = showRole ? roleName(m.role) : "";
 const hint = [m.label, role].filter(Boolean).join(" · ");
 if(!hint)return "";
 return `<span class="rep" title="${esc(hint)}">${role ? roleIcon(m.role) : glyph(m)}<span>${esc(m.label || role)}</span></span>`;
};
export const splitName=(a:AccountView)=>{
 const label=accountLabel(a),index=label.lastIndexOf("#");
 return {name:esc(index>0?label.slice(0,index):label),tag:esc(index>0?label.slice(index):"")};
};
const horizons=[36,19,19,31,24,47,38,31,31,47];
const light=['#228f85','#cb673b','#7b61c2','#ba3c37','#4d93df','#366099','#7b9428','#b43c28','#b97e35','#318153'];
export function landscape(m:Look){
 return `<span aria-hidden="true" class="scene art${m.place}${m.size==="cover"?" ownScene":""}" style="--art:${esc(m.artwork)};--scale:${esc(m.size)};--pos:${esc(m.position)};--horizon:${horizons[m.place]??38}%"></span>`;
}
let stageKey="",panelKey="",panelProfile="";
function paintStage(m:Look|undefined){
 const stage=$("#stage");
 const id=m?m.artwork+"|"+m.position:"";
 if(id===stageKey)return;
 stageKey=id;
 if(!m){stage.replaceChildren();return}
 const old=stage.lastElementChild;
 stage.insertAdjacentHTML("beforeend",landscape(m));
 const next=stage.lastElementChild!;
 if(old&&!reducedMotion()){
  stage.replaceChildren(old,next);
  const fx=next.animate([{opacity:0},{opacity:1}],{duration:280,easing:"ease-out"});
  fx.onfinish=()=>{if(stage.lastElementChild===next)old.remove()};
 }else stage.replaceChildren(next);
}

const act=(id:string,label:string,ic:string,cls="icon",text=false)=>`<button type="button" class="${cls}" data-panel="${id}" aria-label="${esc(label)}" data-tooltip="${esc(label)}">${svg(ic)}${text?esc(label):""}</button>`;
const winRate=(s?:PublicStats)=>s?.wins!=null&&s.losses!=null&&s.wins+s.losses>0?Math.round(s.wins*100/(s.wins+s.losses))+" %":"";
function champ(s:PublicStats,name:string){
 const src=validImage(s.championIcons?.[name]);
 return src?`<img src="${src}" alt="${esc(name)}">`:`<span class="champInitial">${esc(Array.from(name).slice(0,2).join(""))}</span>`;
}
function recent(s:PublicStats){
 const matches=s.matches.slice(0,5);
 if(matches.length)return `<div class="matches">${matches.map(m=>{
   const kda=`${m.kills}/${m.deaths}/${m.assists}`,hint=esc(`${m.champion} · ${m.win?word(13):word(14)} · ${kda} · ${m.minutes} min`);
   return `<button type="button" data-panel="details" aria-label="${hint}" data-tooltip="${hint}" class="match ${m.win?"win":"loss"}"><span class="gameIcon">${champ(s,m.champion)}<span class="result">${word(m.win?24:25)}</span></span><span class="kda">${kda}</span></button>`
 }).join("")}</div>`;
 if(s.champions.length)return `<div class="matches">${s.champions.slice(0,5).map(c=>`<button class="match champ" data-panel="details" data-tooltip="${esc(c.name)} · ${c.wins} ${word(24)} · ${c.losses} ${word(25)}"><span class="gameIcon">${champ(s,c.name)}</span><span class="kda">${esc(c.name)}</span></button>`).join("")}</div>`;
 return `<p class="quiet">${word(17)}</p>`;
}
function status(a:AccountView){
 if(!publicId(a)||a.riotIdNotFound)return `<button class="textbtn" data-panel="edit">${t(a.riotIdNotFound?"card.riotIdNotFound":"card.addRiotId")}</button>`;
 const e=stats(a)?.error;
 return `<p role="status" class="quiet">${e?`${e==="profile_rate_limited"?t("rank.limited"):word(19)} · OP.GG <button class="textbtn" data-panel="retry">${word(12)}</button>`:word(18)}</p>`;
}
function detailContents(a:AccountView,mode:Mode){
 const s=mode==="lol"?stats(a)?.value:undefined;
 const row=(name:string,first:string,second:string,third:string,cls:string)=>`<div class="detailGame"><span>${s?champ(s,name):""}${esc(name)}</span><b class="${cls}">${first}</b><span>${second}</span><span>${third}</span></div>`;
 const games=s?.matches.slice(0,5).map(m=>row(m.champion,french(m.win?"Victoire":"Défaite",m.win?"Win":"Loss"),`${m.kills} / ${m.deaths} / ${m.assists}`,m.minutes+" min",m.win?"won":"lost")).join("");
 const champions=s?.champions.slice(0,5).map(c=>row(c.name,c.wins+" "+word(24),c.losses+" "+word(25),Math.round(100*c.wins/Math.max(1,c.wins+c.losses))+" %","won")).join("");
 const hist=mode==="lol"?a.lol.reachedLastSeason:a.tft.lastSet;
 return `
 <strong>${esc([accountLabel(a),a.regionDisplay,appearance(a).label].filter(Boolean).join(" · "))}</strong>
 <p>${mode==="lol"?"Solo/Duo":"TFT"} · ${esc(rankLabel(rankOf(a,mode)))} ${rankOf(a,mode).lp?esc(rankOf(a,mode).lp)+" LP":""}${s?.flex?" &nbsp; / &nbsp; Flex · "+esc(rankLabel(s.flex)):""}</p>
 ${hist?`<p>${t(mode==="lol"?"card.lastSeason":"card.lastSet")} · ${esc(localizeRank(hist))}</p>`:""}
 ${s&&winRate(s)?`<p>${word(13)} · ${winRate(s)} · ${s.wins} ${word(24)} / ${s.losses} ${word(25)}</p>`:""}
 ${a.description?`<p class="detailNote">${esc(a.description)}</p>`:""}
 ${s?`<h3>${word(games?15:16)}</h3>${games||champions||word(17)}<small>OP.GG · ${new Date(s.fetchedAt).toLocaleTimeString(localeTag(),{hour:"2-digit",minute:"2-digit"})}</small>`:mode==="lol"?`<p>${!publicId(a)||a.riotIdNotFound?word(20):word(stats(a)?.error?19:18)}</p>`:""}
`;
}
export function showDetails(a:AccountView,mode:Mode){
 const actions:ModalAction[]=[];
 if(publicId(a)){
  if(mode==="lol")actions.push({value:"dpm",label:"DPM"});
  actions.push({value:"opgg",label:"OP.GG"});
 }
 if(mode==="lol"&&publicId(a)&&!a.riotIdNotFound)actions.push({value:"retry",label:word(12)});
 actions.push({value:"close",label:word(23),kind:"primary"});
 let root:HTMLElement;
 const sync=()=>{
   const retry=root.querySelector<HTMLButtonElement>('[data-value="retry"]');
   if(retry)retry.hidden=!stats(a)?.error;
 };
 const update=(e:Event)=>{
   const current=(e as CustomEvent<AccountView>).detail;
   if(current.name!==a.name||current.region!==a.region)return;
   $(".detailSheet",root).innerHTML=detailContents(a,mode);
   sync();
 };
 return modal({title:word(3),body:'<div class="detailSheet">'+detailContents(a,mode)+'</div>',actions,
   onOpen(el){
     root=el;
     sync();
     if(mode==="lol")window.addEventListener("la-profile",update);
   }
 }).finally(()=>window.removeEventListener("la-profile",update));
}
export function drawPanel(a:AccountView|undefined,mode:Mode,wide:boolean,pinned:boolean,flags:string,dupe:boolean,session:string,lastUsed:number | undefined){
 const el=$("#inspector"),root=$("#laV1");
 if(!a){
  requestSelected(undefined);el.hidden=true;el.replaceChildren();panelKey="";panelProfile="";paintStage(undefined);return
 }
 requestSelected(a,mode==="lol");
 const m=appearance(a),entry=stats(a),lol=mode==="lol";
 const sig=JSON.stringify([uid(a),a,mode,wide,pinned,flags,lang(),m.label,m.place,m.color,m.artwork,entry?.at,dupe,m.role,session,lastUsed]);
 if(sig===panelKey)return;
 const switching=!!panelProfile && panelProfile!==uid(a);
 panelProfile=uid(a);
 panelKey=sig;
 const s=lol?entry?.value:undefined;
 const r=rankOf(a,mode),{name,tag}=splitName(a),region=esc(a.regionDisplay);
 const focus=el.contains(document.activeElement)?(document.activeElement as HTMLElement)?.dataset.panel:null;
 el.hidden=false;el.style.setProperty("--ink",m.accent);root.style.setProperty("--aura",light[m.place]);
 paintStage(wide?m:undefined);
 const rank=publicId(a)&&!a.riotIdNotFound?crest(r,"",mode):status(a);
 const title=french("Personnaliser ce compte","Customize profile"),queue=lol?"Solo/Duo":"TFT";
 const role = lol && m.role !== "none" ? `<span class="hero-role">${roleIcon(m.role)}${roleName(m.role)}</span>` : "";
 const connected = session ? `<span class="session-caption">${esc(session)}</span>` : "";
 const tags = m.label || role || connected ? `<span class="profile-tags">${marker(m,false)}${role}${connected}</span>` : "";
 const action = session ? french("Continuer","Continue") : french("Se connecter",word(5));
 const login=`<button class="launch" data-panel="login" title="${esc(a.hasPassword?t("card.loginTitle"):word(26))}" aria-label="${esc((a.hasPassword?action:word(26))+" · "+accountLabel(a)+" · "+a.regionDisplay)}">${svg(a.hasPassword?"login":"edit")}<span>${a.hasPassword?action:t("menu.edit")}${!wide&&a.hasPassword?`<span class="onAccount">${french(" avec "," · ")}${name}${dupe?tag:""}</span>`:""}</span><b>${region}</b></button>`;
 const level=a.level?`<span>${t("card.level")} ${esc(a.level)}</span>`:"";
 const rate=winRate(s);
 const meta=`<div class="heroMeta"><strong>${wide?tag||region:region}</strong>${wide&&tag?"<span>"+region+"</span>":""}${level}${!wide?"":`<button class="star icon" data-panel="star" aria-label="${word(22)}" aria-pressed="${pinned}">${svg("star")}</button>`}${flags}</div>`;
 const hist=lol?a.lol.reachedLastSeason:a.tft.lastSet;
 const note=a.description && norm(a.description.trim())!==norm(m.label)?`<p class="personalNote" data-tooltip="${esc(a.description)}">${esc(a.description)}</p>`:"";
 const last = lastUsed ? `<time class="last-use" datetime="${new Date(lastUsed).toISOString()}">${word(9)} · ${esc(new Date(lastUsed).toLocaleString(localeTag(), {dateStyle:"short",timeStyle:"short"}))}</time>` : "";
 const statsButton=act("details",word(3),"barChart","moreStats",true);
 const more=act("menu",t("card.more"),"details","icon more");
 if(wide){
  el.innerHTML=`<div class="showcase">
  <div class="identity">${tags ? `<button class="alias" data-panel="paint" title="${title}">${tags}</button>` : ""}
   <h2 id="inspectorTitle" class="${Array.from(accountLabel(a).split("#")[0]).length>10?"long":""}">${name}</h2>${meta}
  </div>
  <div class="standings">${rank}<div class="queue">${queue}${rate?`<small>${rate} ${french("de victoires",word(13))}</small>`:""}</div></div>
  <div class="playRow">${login}${statsButton}${more}</div>${note}${last}</div>
  <button class="place" data-panel="paint" title="${title}">${svg("art")}<span>${esc(m.location)}</span>${svg("edit")}</button>`;
 }else{
  const summary=s?.matches.length?`<span class="summary">${s.matches.filter(g=>g.win).length} ${word(24)} · ${s.matches.filter(g=>!g.win).length} ${word(25)}</span>`:"";
  el.innerHTML=`<div class="hero"><div class="panorama">${landscape(m)}</div>
  <div class="heroTools">${act("paint",french("Personnaliser","Customize"),"edit","editArt")}${act("close","Panorama","wideView","editArt")}</div>
  <div class="heroName"><button class="portrait" data-panel="paint" aria-label="${title}">${avatar(a,true)}${svg("edit")}</button>
   <div class="titleText">${tags}<h2 id="inspectorTitle">${name} <span>${tag}</span></h2>${meta}${note}${last}</div></div></div>
  <div class="insights">
   <div class="metrics"><div><h3>${queue}</h3>${rank}</div>${lol?`<div><h3>Flex</h3>${s?.flex?crest(s.flex):"—"}</div>`:""}
    ${rate?`<div class="rate record"><h3>${word(13)}</h3><strong class="percent">${rate}</strong><span class="score"><b>${s?.wins} ${word(24)}</b> · <b>${s?.losses} ${word(25)}</b></span></div>`:""}</div>
   <div class="${lol?"history":"tftInfo"}"><div class="historyTop"><h3>${lol?word(s?.matches.length||!s?15:16):"Teamfight Tactics"}${summary}</h3>
   <div>${publicId(a)?(lol?act("dpm","DPM","out","link",true):"")+act("opgg","OP.GG","out","link",true):""}</div></div>
   ${lol?s?recent(s):status(a):`<p class="quiet">${hist?t("card.lastSet")+" · "+esc(localizeRank(hist)):word(17)}</p>`}</div>
  </div>
  <div class="call">${act("prev",word(10),"back","prev")}${login}${act("next",word(11),"forward","next")}</div>`
 }
 if (switching && !reducedMotion()) {
   el.querySelector(".heroName, .showcase .identity")?.animate(
     [{ opacity:.45, transform:"translateY(4px)" }, { opacity:1, transform:"none" }],
     { duration:160, easing:"ease-out" }
   );
 }
 if(focus)el.querySelector<HTMLElement>('[data-panel="'+focus+'"]')?.focus({preventScroll:true});
}
