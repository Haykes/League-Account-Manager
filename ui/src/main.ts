import "./styles.css";
import "./features.css";
import "./login.css";
import "./league.css";
import "./client-controls.css";

import { ApiError, accountLabel, api, events, keyId, keyOf, parseAccountLine, type AccountView, type Ban, type Decay, type DecayObservation, type Key, type LocaleOption, type Schedule, type Settings, type UpdateAccount } from "./api";
import { openLoginOverlay, type LoginOverlay } from "./login";
import { LANGUAGES, applyStatic, asLang, en, errorText, fromBrowser, lang, localeTag, needsLanguageChoice, setLang, t, tierName, useLang, type Lang, type MessageKey } from "./i18n";
import { $, closeMenu, contextMenu, esc, fragment, leave, modal, reducedMotion, toast } from "./dom";
import { hydrateIcons, icon } from "./icons";
import { observeSelects } from "./dropdown";
import { watchTierNames } from "./fit";
import { wireControlMotion } from "./motion";
import { wireTooltips } from "./tooltips";
import { failStartup, revealApp } from "./startup";
import { displayOptions, saveDisplay } from "./display-preferences";
import "./display-form.css";
import "./collection.css";
import "./private.css";
import { wireWindow } from "./window-frame";
import { invoke } from "@tauri-apps/api/core";
import { svg, word, uid, prefId, publicId, norm, appearance, initials, avatar, marker, splitName, landscape, showDetails, french, crest, drawPanel, forget, goDpm } from "./edition";
import "./profiles.css";
import { bindReordering } from "./reorder";
import { SessionMonitor } from "./session";
import { initAppearances, openAppearance, forgetAppearance, roleName } from "./appearance";
import { observeAccount, unobserveAccount, art, refreshPortraits, profileRows } from "./portraits";
import {
  APEX,
  TIER_ORDER,
  duoEligibility,
  rankObservation,
  type DuoResult,
  compareRanks,
  emblem,
  isRanked,
  normalizeTier,

  rankLabel,
  rankOf,
  type Mode,
} from "./ranks";

type View = "grid" | "list" | "wide";
type Sort = "rank" | "name" | "level" | "region" | "manual";

const state = {
  accounts: [] as AccountView[],
  loadFailed: false,
  regions: [] as string[],
  locales: [] as LocaleOption[],
  mode: "lol" as Mode,
  view: "wide" as View,
  libraryView: "grid" as "list" | "grid",
  sticky: true,
  last: "",
  scope: "all" as "all" | "fav" | "recent",
  favorites: new Set<string>(),
  recent: [] as string[],
  lastUsed: new Map<string, number>(),

  sort: "rank" as Sort,
  order: [] as string[],
  tierFilter: null as string | null,
  search: "",
  regionFilter: "all",
  friendTier: "all",
  friendDivision: "I",
  selected: null as string | null,
  pending: new Set<string>(),
  refreshing: false,
  refreshTotal: 0,
  refreshDone: 0,
  settings: null as Settings | null,
  schedule: null as Schedule | null,
};

// ---------------------------------------------------------------- preferences

const PREFS_KEY = import.meta.env.DEV ? "leagueaccounts.dev.prefs" : "leagueaccounts.prefs";

function loadPrefs(): void {
  try {
    const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}");
    if (Array.isArray(prefs.favorites)) state.favorites = new Set(prefs.favorites.filter((k:unknown) => typeof k === "string"));
    if (Array.isArray(prefs.recent)) state.recent = prefs.recent.filter((k:unknown) => typeof k === "string").slice(0,30);
    if (Array.isArray(prefs.lastUsed)) {
      for (const pair of prefs.lastUsed) {
        if (Array.isArray(pair) && typeof pair[0] === "string" && Number.isSafeInteger(pair[1]) &&
          pair[1] > 0 && pair[1] <= Date.now()) state.lastUsed.set(pair[0], pair[1]);
      }
    }
    if (typeof prefs.region === "string") state.regionFilter = prefs.region;
    if (TIER_ORDER.some(x => x === prefs.tier)) state.tierFilter = prefs.tier;
    if (prefs.mode === "lol" || prefs.mode === "tft") state.mode = prefs.mode;
    if (prefs.view === "grid" || prefs.view === "list") state.libraryView = prefs.view;
    if (prefs.libraryView === "grid" || prefs.libraryView === "list") state.libraryView = prefs.libraryView;
    if (prefs.panoramaVersion === 1 && ["wide","grid","list"].includes(prefs.view)) state.view = prefs.view;
    if (typeof prefs.last === "string") state.last = prefs.last;
    if (typeof prefs.sticky === "boolean") state.sticky = prefs.sticky;
    if (Array.isArray(prefs.order)) state.order = prefs.order.filter((id: unknown) => typeof id === "string");
    if (["rank", "name", "level", "region", "manual"].includes(prefs.sort)) state.sort = prefs.sort;
  } catch {
    // Storage unavailable: keep defaults.
  }
}

function savePrefs(): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({
      mode:state.mode, view:state.view, libraryView:state.libraryView, panoramaVersion:1,
      last:state.last, sticky:state.sticky, sort:state.sort, order:state.order, favorites:[...state.favorites],
      recent:state.recent, lastUsed:[...state.lastUsed], tier:state.tierFilter, region:state.regionFilter
    }));
  } catch {
    // Non-essential.
  }
}

// ---------------------------------------------------------------- helpers

// The backing array is replaced on imports and deletions. Individual rank
// updates replace one element in place, keeping the index valid.
const accountIndex = new Map<string, number>();
let indexed: AccountView[] | undefined;
function indexOfAccount(id: string) {
  if (indexed !== state.accounts) {
    indexed = state.accounts;
    accountIndex.clear();
    indexed.forEach((account,i) => accountIndex.set(uid(account), i));
  }
  return accountIndex.get(id);
}
function byId(id: string) {
  const index = indexOfAccount(id);
  return index === undefined ? undefined : state.accounts[index];
}

const desktop = matchMedia("(min-width:910px) and (min-height:570px)");
const wide = () => state.view === "wide" && desktop.matches && state.accounts.length > 0;
const layout = () => wide() ? "wide" : state.libraryView;
const names = new Map<string, number>();
const baseName = (a:AccountView) => norm(accountLabel(a).split("#")[0]);
const duplicate = (a:AccountView) => (names.get(baseName(a)) ?? 0) > 1;

const sessions = new SessionMonitor(renderAccounts);
function sessionCaption(account: AccountView): string {
  const phase = sessions.forProfile(prefId(account));
  if (phase === "playing") return french("En partie","In game");
  return phase === "connected" ? french("Connecté","Signed in") : "";
}

function syncPanel(): void {
  const a = state.selected ? byId(state.selected) : undefined;
  drawPanel(a, state.mode, wide(), !!a && state.favorites.has(prefId(a)),
    a ? banChip(a) + decayChip(a) : "", !!a && duplicate(a), a ? sessionCaption(a) : "", a ? state.lastUsed.get(prefId(a)) : undefined);
}

function keepInView(): void {
  document.querySelector<HTMLElement>("#accounts .selected")?.scrollIntoView({block:"nearest",inline:"nearest"});
}

function changeView(view: View): void {
  if(view === "wide" && !desktop.matches)return;
  state.view = view;
  if(view !== "wide") state.libraryView = view;
  savePrefs();
  render();
  keepInView();
}

function toggleFavorite(a:AccountView):void{
  const k = prefId(a);
  if(!k)return;
  if(state.favorites.has(k)) state.favorites.delete(k);
  else state.favorites.add(k);
  savePrefs();
  renderAccounts();
  keepInView();
}

function customize(a:AccountView):void{
  openAppearance(prefId(a),accountLabel(a)+" · "+a.regionDisplay,art(a));
}

async function details(a:AccountView):Promise<void>{
  select(uid(a));
  const action = await showDetails(a,state.mode);
  if(action==="retry"){forget(a);syncPanel()}
  if(action==="dpm")await goDpm(a);
  if(action==="opgg")await guard(()=>api.openProfile(keyOf(a),state.mode==="tft"),"toast.openFailed");
}

function duoFor(account: AccountView): DuoResult | null {
  if (state.mode !== "lol" || state.friendTier === "all") return null;
  const friend = { tier: state.friendTier, division: state.friendDivision, lp: "" };
  const server = state.regions.includes(account.regionDisplay) ? account.regionDisplay : null;
  // Filter on the rank the card shows, however old it is.
  return duoEligibility(account.lol, friend, server);
}

function visibleAccounts(all = false): AccountView[] {
  const query = norm(state.search.trim()).split(/\s+/).filter(Boolean);
  const regions = query.length ? new Set(state.regions.map(norm)) : null;
  const list = all ? [...state.accounts] : state.accounts.filter((account) => {
    if (state.scope === "fav" && !state.favorites.has(prefId(account))) return false;
    if (state.scope === "recent" && !state.recent.includes(prefId(account))) return false;
    const rank = rankOf(account, state.mode);
    if (query.length) {
      const server=norm(account.regionDisplay);
      const look=appearance(account);
      const text=norm([account.name, account.accountId, account.description, server, rank.tier, look.searchLabel, look.location,
        state.mode === "lol" ? roleName(look.role) : "",
        tierName(normalizeTier(rank.tier)), rankLabel(rank)].join(" "));
      if (!query.every(q => regions?.has(q) ? server===q : text.includes(q))) return false;
    }
    if (state.regionFilter !== "all" && account.regionDisplay !== state.regionFilter) return false;
    if (state.tierFilter && normalizeTier(rank.tier) !== state.tierFilter) return false;
    return duoFor(account) !== "outside";
  });
  const byName = (a: AccountView, b: AccountView) => accountLabel(a).localeCompare(accountLabel(b), localeTag());
  const positions = new Map(state.sort === "manual" ? state.order.map((id,i)=>[id,i] as const) : []);
  const position = (account: AccountView) => positions.get(prefId(account)) ?? positions.size;
  const sorters: Record<Sort, (a: AccountView, b: AccountView) => number> = {
    manual: (a, b) => position(a) - position(b),
    rank: (a, b) => compareRanks(rankOf(a, state.mode), rankOf(b, state.mode)) || byName(a, b),
    name: byName,
    level: (a, b) => (Number(b.level) || 0) - (Number(a.level) || 0) || byName(a, b),
    region: (a, b) => a.regionDisplay.localeCompare(b.regionDisplay) || byName(a, b),
  };
  if(state.scope==="recent") return list.sort((a,b)=>state.recent.indexOf(prefId(a))-state.recent.indexOf(prefId(b)));
  const sorter = sorters[state.sort];
  return list.sort((a,b) => (state.sticky && Number(state.favorites.has(prefId(b))) - Number(state.favorites.has(prefId(a)))) || sorter(a,b));
}

function moveAccount(from: string, to: string) {
  if (state.scope === "recent" || from === to) return;
  const visible = visibleAccounts();
  const i = visible.findIndex(account => uid(account) === from);
  const j = visible.findIndex(account => uid(account) === to);
  if (i < 0 || j < 0) return;
  const pinned = (index: number) => state.favorites.has(prefId(visible[index]));
  if (state.sticky && pinned(i) !== pinned(j)) {
    toast("info", french("Favoris en tête","Favorites first"),
      french("Décoche cette option dans Filtres pour mélanger les deux groupes.","Uncheck this option in Filters to mix both groups."));
    return;
  }
  // Reorder only visible slots, preserving filtered-out profiles at their indexes.
  const order = visible.map(prefId);
  const shown = new Set(order);
  order.splice(j, 0, order.splice(i, 1)[0]);
  let cursor = 0;
  state.order = visibleAccounts(true).map(prefId).map(id => shown.has(id) ? order[cursor++] : id);
  const firstMove = state.sort !== "manual";
  state.sort = "manual";
  savePrefs();
  renderControls();
  renderAccounts();
  select(from, true);
  if (firstMove) toast("info", french("Ordre personnalisé", "Custom order"),
    french("Tu peux changer le tri dans Filtres.","You can change sorting in Filters."));
}

// ---------------------------------------------------------------- card rendering

const signatures = new WeakMap<HTMLElement, string>();
function cardSignature(account: AccountView): string {
  const m = appearance(account);
  return JSON.stringify([layout(), state.scope === "recent", duplicate(account), m.color, m.artwork, m.place, m.label, m.role, sessionCaption(account),
    account, state.mode, state.favorites.has(prefId(account)), lang(), banChip(account), decayChip(account),
    rankObservation(account, state.mode).status,
  ]);
}

/** The suspension still in force; a timed one disappears once it ends. */
function activeBan(account: AccountView): Ban | null {
  const ban = account.ban;
  return ban && (ban.until == null || ban.until > Date.now()) ? ban : null;
}

function banRemaining(until: number): string {
  const minutes = Math.max(1, Math.ceil((until - Date.now()) / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days) return t("ban.days", { d: days, h: hours });
  if (hours) return t("ban.hours", { h: hours, m: minutes % 60 });
  return t("ban.minutes", { m: minutes });
}

let dateFormatter: Intl.DateTimeFormat | undefined;
let dateLocale = "";
function dateTime(until: number) {
  const locale = localeTag();
  if (!dateFormatter || locale !== dateLocale) {
    dateLocale = locale;
    dateFormatter = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  }
  return dateFormatter.format(until);
}

function banChip(account: AccountView): string {
  const ban = activeBan(account);
  if (!ban) return "";
  const label = ban.until == null ? t("ban.permanent") : t("ban.chip", { time: banRemaining(ban.until) });
  const detail = ban.until == null ? t("ban.permanent") : t("ban.until", { date: dateTime(ban.until) });
  return `<span class="flag banned-label" aria-label="${esc(label)}" data-tooltip="${esc(detail)}">${icon("alert", 13)}${esc(label.split(" · ")[0])}</span>`;
}

const DAY_MS = 86_400_000;
/** Tiers Riot decays for inactivity; it starts at Diamond. */
const DECAY_TIERS = new Set(["Diamond", ...APEX]);
/**
 * Days a Flex rank can keep losing LP before it surely leaves Diamond, for a
 * reading saved before the backend worked it out from the reported tier: all
 * of Diamond is 400 LP, lost at 50 a day. Nothing else reports a Flex rank, so
 * a Flex count out of days for longer is dropped rather than left red for good.
 */
const FLEX_DECAY_DAYS = 8;

interface DecayLeft {
  solo: number | null;
  flex: number | null;
  soonest: number;
}

/**
 * Banked days left in each queue: what the League client last reported, minus
 * one for every day since. Riot reports decay only to the signed-in account's
 * client, so this is an estimate until the client is open on that account
 * again, accurate to about a day (Riot's nightly check runs at its own hour).
 */
function decayLeft(account: AccountView, decay: Decay): DecayLeft | null {
  const now = Date.now();
  const elapsed = (readAt: number) => Math.max(0, Math.floor((now - readAt) / DAY_MS));
  const flexElapsed = elapsed((decay.flexObservation ?? decay).readAt);
  // A Solo/Duo rank OP.GG shows below Diamond since the reading can no longer
  // decay (decay itself demotes out of Diamond). An OP.GG rank older than the
  // reading is not trusted over it: OP.GG lags behind a promotion. Flex has no
  // other source than the client, so it is only trusted for as long as decay
  // could leave it in Diamond.
  const solo = rankOf(account, "lol");
  const provenance = account.rankProvenance;
  const rankAt = provenance?.sourceUpdatedAt ?? provenance?.fetchedAt ?? 0;
  const soloDecays = lastRead(decay) > rankAt || !isRanked(solo) || DECAY_TIERS.has(normalizeTier(solo.tier));
  const result = {
    solo: soloDecays && decay.solo != null ? Math.max(0, decay.solo - elapsed(decay.readAt)) : null,
    flex: decay.flex != null && flexElapsed - decay.flex <= (decay.flexDecayLimit ?? FLEX_DECAY_DAYS)
      ? Math.max(0, decay.flex - flexElapsed) : null,
  };
  const known = [result.solo, result.flex].filter((days): days is number => days != null);
  return known.length ? { ...result, soonest: Math.min(...known) } : null;
}

/** When the League client last reported this reading; older saves only know when it changed. */
const lastRead = (observation: DecayObservation): number =>
  Math.max(observation.readAt, observation.seenAt);

/** Explain the countdown: what each queue has left, how decay works and how fresh the count is. */
function decayDetail(decay: Decay, left: DecayLeft): string {
  const queues = [
    left.solo == null ? "" : t("decay.solo", { d: left.solo }),
    left.flex == null ? "" : t("decay.flex", { d: left.flex }),
  ].filter(Boolean).join(" · ");
  const observation = left.flex === left.soonest && left.solo !== left.soonest
    ? decay.flexObservation ?? decay : decay;
  return [
    t("decay.banked", { queues }),
    t("decay.rules", { diamond: tierName("Diamond"), master: tierName("Master") }),
    t("decay.read", { date: dateTime(lastRead(observation)) }),
  ].join("\n");
}

function decayChip(account: AccountView): string {
  if (state.mode !== "lol" || !account.decay) return "";
  const left = decayLeft(account, account.decay);
  if (!left) return "";
  const decaying = left.soonest === 0;
  const urgency = decaying ? " is-decaying" : left.soonest <= 3 ? " is-soon" : "";
  const label = decaying ? t("decay.now") : t("decay.chip", { d: left.soonest });
  return `<span class="flag decay-label${urgency}" aria-label="${esc(label)}" data-tooltip="${esc(label+" · "+decayDetail(account.decay, left))}">${svg("clock")}${decaying?"!":left.soonest+(lang()==="fr"?" j":"d")}</span>`;
}

/** Where the rank comes from and when, in the rank's tooltip rather than on the card. */
function rankTooltip(account: AccountView): string {
  const { status, source, sourceAt, fetchedAt } = rankObservation(account, state.mode);
  const label = status === "rate_limited" ? t("rank.limited")
    : status === "unavailable" && normalizeTier(rankOf(account, state.mode).tier) !== "Error" ? t("rank.error")
    : status === "stale" ? t("rank.stale") : "";
  return [
    label,
    source,
    sourceAt && t("rank.asOf", { date: dateTime(sourceAt) }),
    fetchedAt && t("rank.checked", { date: dateTime(fetchedAt) }),
  ].filter(Boolean).join("\n");
}

function profileTitle(account: AccountView): string {
  const m = appearance(account);
  return [accountLabel(account), account.regionDisplay, m.label, state.mode === "lol" && roleName(m.role),
    sessionCaption(account)].filter(Boolean).join(" · ");
}

function cardInner(account: AccountView, pending: boolean): string {
  const fav = state.favorites.has(prefId(account));
  const label = esc(accountLabel(account));
  const rank = rankOf(account,state.mode);
  const valid = account.name && !account.riotIdNotFound;
  const action = account.hasPassword ? word(5) : t("menu.edit");
  const hint = account.hasPassword ? t("card.loginTitle") : word(26);
  const moveHint = state.scope === "recent" ? word(2) : french("Glisser pour déplacer · Alt + ↑ / ↓","Drag to reorder · Alt + ↑ / ↓");
  const rankView = valid ? crest(rank,rankTooltip(account),state.mode) :
    '<button class="missing-rank" data-act="edit" data-tooltip="'+esc(t(account.name?"card.riotIdNotFound":"card.noRiotId"))+'">'+svg("edit")+esc(t(account.name?"card.updateRiotId":"card.addRiotId"))+'</button>';
  const notes = banChip(account)+decayChip(account);
  const m = appearance(account), {name,tag}=splitName(account), dupe=duplicate(account);
  const title = esc(profileTitle(account));
  const session = sessionCaption(account);
  const badge = session ? `<span class="session-check" title="${esc(session)}" role="img" aria-label="${esc(session)}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8l3.2 3.2L13 4.8"/></svg></span>` : "";
  if(wide()){
    return `<button type="button" class="pick identity" aria-label="${title}" title="${title}" aria-controls="inspector" aria-busy="${pending}" tabindex="-1">
      <span class="medal" title="${moveHint}">${avatar(account)}${badge}${fav?svg("star").replace('class="ico"','class="ico pinned"'):""}</span>
      <strong>${name}${dupe?tag:""}</strong>${marker(m,state.mode==="lol")}</button>`;
  }
  const meta=dupe?`<span class="disambiguate">${tag}</span>`:
    account.level?`<span>${word(6)} ${esc(account.level)}</span>`:"";
  return `${layout()==="grid"?landscape(m):""}
    <button class="star icon" data-act="star" aria-label="${word(22)} · ${label}" aria-pressed="${fav}" data-tooltip="${word(22)}">${svg("star")}</button>
    <div class="pick identity${dupe?" duplicate":""}" aria-busy="${pending}" title="${title}">
      <span class="profile-face" title="${moveHint}">${avatar(account)}${badge}</span>
      <span class="who"><strong>${name}${dupe?"":`<span class="tag">${tag}</span>`}</strong>
      <span class="meta"><b>${esc(account.regionDisplay)}</b>${meta}${notes}</span></span>
      ${marker(m,state.mode==="lol")}${rankView}
    </div>
    <div class="rowTools">
      <button class="icon quick connect" data-act="login" aria-label="${esc(hint)} · ${label}" data-tooltip="${esc(hint)}">${svg(account.hasPassword?"login":"edit")}<span class="sr">${esc(action)}</span></button>
      <button class="icon more more-btn" data-act="menu" aria-haspopup="menu" aria-label="${esc(t("card.more"))} · ${label}" data-tooltip="${esc(t("card.more"))}">${svg("details")}</button>
    </div>`;
}

function setSelected(element: HTMLElement, value: boolean) {
  if (element.classList.contains("selected") === value) return;
  element.classList.toggle("selected", value);
  element.classList.toggle("chosen", value);
  element.querySelector("button.pick")?.setAttribute("aria-pressed", String(value));
}

function updateCard(element: HTMLElement, account: AccountView): void {
  const id = keyId(keyOf(account));
  const pending = state.pending.has(id);
  setSelected(element, state.selected === id);
  const marker = pending ? "1" : "0";
  if (element.dataset.pending !== marker) {
    element.dataset.pending = marker;
    element.querySelector(".pick")?.setAttribute("aria-busy", String(pending));
  }
  const signature = cardSignature(account);
  if (signatures.get(element) === signature) return;
  signatures.set(element, signature);
  element.style.setProperty("--ink", appearance(account).accent);
  element.setAttribute("aria-label", profileTitle(account));
  element.classList.toggle("session-active", !!sessionCaption(account));
  element.classList.toggle("banned", activeBan(account) !== null);
  element.classList.toggle("apex", APEX.has(normalizeTier(rankOf(account, state.mode).tier)));
  const active = element.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.act : undefined;
  element.innerHTML = cardInner(account, pending);
  element.querySelector("button.pick")?.setAttribute("aria-pressed",String(state.selected===id));
  if(active) element.querySelector<HTMLElement>('[data-act="'+active+'"]')?.focus({preventScroll:true});
}

/** The running version, from the backend at boot; Settings shows it. */
let appVersion = "";


const accountRows = new Map<string, HTMLElement>();
let badgeTimer = 0;
/** A decay badge changes once per day from its last observation. Only timed
 * suspensions need minute-level updates. Nothing wakes up for static rows. */
function scheduleBadges(accounts: AccountView[]): void {
  clearTimeout(badgeTimer);
  if (document.hidden) return;
  const now = Date.now();
  let delay = Infinity;
  for (const {ban, decay} of accounts) {
    if (ban?.until && ban.until > now) {
      delay = Math.min(delay, (ban.until - now) % 60_000 || 60_000);
    }
    if (!decay || state.mode !== "lol") continue;
    for (const observation of [decay, decay.flexObservation]) {
      if (observation?.readAt) {
        delay = Math.min(delay, DAY_MS - Math.max(now - observation.readAt, 0) % DAY_MS);
      }
    }
  }
  if (Number.isFinite(delay)) badgeTimer = window.setTimeout(renderAccounts, delay + 50);
}
function renderAccounts(): void {
  const container = $("#accounts");
  initAppearances(state.accounts.map(prefId));
  names.clear();
  for(const a of state.accounts) names.set(baseName(a),(names.get(baseName(a))??0)+1);
  document.documentElement.classList.toggle("isWide",wide());
  $("#workspace").classList.toggle("vacant",state.loadFailed || !state.accounts.length);
  container.classList.toggle("cards",layout()==="grid");
  container.classList.toggle("chronological",state.scope==="recent");
  for(const btn of document.querySelectorAll<HTMLButtonElement>("[data-view]")){
    btn.setAttribute("aria-pressed",String(btn.dataset.view===layout()));
    btn.classList.toggle("active",btn.dataset.view===layout());
    if(btn.dataset.view==="wide")btn.disabled=!state.accounts.length;
  }
  $("#toggleText").textContent=wide()?french("Bibliothèque","Library"):"Panorama";
  const list = state.loadFailed ? [] : visibleAccounts();
  scheduleBadges(list);
  $("#load-error").hidden = !state.loadFailed;
  container.hidden=!list.length;
  $("#workspace").classList.toggle("noresults",!list.length);
  $<HTMLButtonElement>("#open-add").disabled = state.loadFailed;
  $("#account-count").hidden = state.loadFailed;
  $("#account-count").textContent = t("page.count", { shown: list.length, total: state.accounts.length });
  const existing = accountRows;
  const wanted = new Set(list.map((account) => keyId(keyOf(account))));
  if (!state.selected || !wanted.has(state.selected)) {
    const next = list.find(a=>prefId(a)===state.last) ?? list[0];
    state.selected = next ? uid(next) : null;
  }
  existing.forEach((element, id) => {
    if (!wanted.has(id)) {unobserveAccount(element);element.remove();existing.delete(id)}
  });


  list.forEach((account, index) => {
    const id = keyId(keyOf(account));
    let element = existing.get(id);
    const mounted = !!element;
    if (!element) {
      element = document.createElement("article");
      element.className = "card account";
      element.dataset.key = id;
      element.tabIndex = 0;
      element.addEventListener("focusin", () => select(id));
      existing.set(id, element);
    }
    element.classList.toggle("toprow", index === 0);
    element.classList.toggle("lastrow", index === list.length-1);
    updateCard(element, account);
    if (container.children[index] !== element) {
      container.insertBefore(element, container.children[index] ?? null);
      if (mounted && !reducedMotion()) {
        element.getAnimations().forEach(animation => animation.cancel());
        element.animate([{ opacity: .4 }, { opacity: 1 }], { duration: 200, easing: "linear" });
      }
    }
    observeAccount(element,account);
  });
  $("#count").textContent=String(state.accounts.length);
  $("#nFav").textContent=String(state.accounts.filter(a=>state.favorites.has(prefId(a))).length);
  document.querySelectorAll<HTMLElement>("[data-scope]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.scope===state.scope)));
  const active = !!(state.search || state.tierFilter || state.regionFilter!=="all" || (state.mode==="lol" && state.friendTier!=="all"));
  const count=Number(!!state.tierFilter)+Number(state.regionFilter!=="all")+Number(state.mode==="lol"&&state.friendTier!=="all");
  $("#filtersBtn b").hidden=!count;
  $("#filtersBtn b").textContent=String(count);
  $("#activeFilters").hidden = !active;
  $("#filter-note").textContent = $("#account-count").textContent;
  syncPanel();

  const empty = $("#empty");
  empty.hidden = state.loadFailed || list.length > 0;
  if (!empty.hidden) {
    const noAccounts = state.accounts.length === 0;
    empty.innerHTML = `
      <div class="empty-art"><img src="/league/icons/empty-poro.svg" width="88" height="88" alt="" /></div>
      <h2>${t(noAccounts ? "empty.noneTitle" : "empty.noMatchTitle")}</h2>
      <p>${t(noAccounts ? "empty.noneText" : "empty.noMatchText")}</p>
      ${noAccounts && state.settings ? `<p class="client-detection">${state.settings.riotClientFound
        ? t("empty.clientFound")
        : `${t("settings.clientMissing")} ${t("empty.clientHelp")}`}</p>` : ""}
      ${
        noAccounts
          ? `<div class="first-buttons"><button class="btn btn-primary" data-empty="add">${icon("plus")} ${t("side.add")}</button>
             <button class="soft" data-empty="import" data-tooltip="${esc(t("import.hint"))}">${icon("upload")} ${t("side.import")}</button></div>`
          : `<button class="btn btn-ghost" data-empty="clear">${icon("x")} ${t("empty.clear")}</button>`
      }`;
  }
}

// ---------------------------------------------------------------- tier filter

function renderDistribution(): void {
  const filter=$<HTMLSelectElement>("#rank-filter");
  const tiers=new Set(state.accounts.map(a=>normalizeTier(rankOf(a,state.mode).tier)));
  if (state.tierFilter && !tiers.has(state.tierFilter)) state.tierFilter=null;
  filter.replaceChildren(new Option(word(4),""));
  for (const tier of TIER_ORDER) if (tiers.has(tier)) filter.add(new Option(tierName(tier),tier));
  filter.value=state.tierFilter??"";
  filter.parentElement?.classList.toggle("set",!!state.tierFilter);
  $("#region-filter").parentElement?.classList.toggle("set",state.regionFilter!=="all");
}

function renderControls(): void {
  document.documentElement.dataset.mode = state.mode;
  $("#queue-label").textContent = t(state.mode === "lol" ? "page.queueLol" : "page.queueTft");
  document.querySelectorAll<HTMLButtonElement>(".mode-btn").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.mode === state.mode));
    button.setAttribute("aria-selected", String(button.dataset.mode === state.mode));
  });
  $<HTMLInputElement>("#pinFav").checked=state.sticky;
  $("#duo-button").hidden=state.mode!=="lol";
  $("#friend-wrap").hidden=state.mode!=="lol" || $("#duo-button").getAttribute("aria-expanded")!=="true";
  $("#duo-button").classList.toggle("set",state.friendTier!=="all");
  const sort=$<HTMLSelectElement>("#sort");
  sort.querySelector('[value="recent"]')?.remove();
  sort.disabled=state.scope==="recent";
  if (sort.disabled) sort.add(new Option(word(9),"recent"));

  $("#friend-wrap").classList.toggle("collapsed", state.mode !== "lol");
  $("#friend-wrap").inert = state.mode !== "lol";
  sort.value=sort.disabled?"recent":state.sort;
}

function render(): void {
  populateRegions();
  renderSchedule();
  renderControls();
  renderDistribution();
  renderAccounts();
}

// ---------------------------------------------------------------- actions

function upsert(account: AccountView): void {
  const id = keyId(keyOf(account));
  const index = indexOfAccount(id);
  if (index !== undefined) state.accounts[index] = account;
  else {
    accountIndex.set(id, state.accounts.length);
    state.accounts.push(account);
    sessions.invalidate();
  }
}

const describe = (error: unknown): string =>
  error instanceof ApiError ? errorText(error.code, error.detail) : errorText("unknown", String(error));

async function retryLoad(): Promise<void> {
  const button = $<HTMLButtonElement>("#retry-load");
  if (button.disabled || !state.loadFailed) return;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  const hint = $("#load-error p");
  hint.textContent = "";
  try {
    state.accounts = await api.retryLoadAccounts();
    sessions.invalidate();
    state.loadFailed = false;
    render();
    if (document.activeElement === document.body || document.activeElement === button) {
      $(state.accounts.length ? "#search" : "#open-add").focus();
    }
  } catch {
    hint.dataset.i18n = "load.failedAgain";
    hint.textContent = t("load.failedAgain");
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
    if (state.loadFailed && document.activeElement === document.body) button.focus();
  }
}

async function guard<T>(
  work: () => Promise<T>, failTitle: MessageKey, form?: HTMLElement,
): Promise<{ ok: true; value: T } | { ok: false }> {
  form?.querySelector(".form-error")?.remove();
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    // Backend details may include paths or account identifiers. Show only translated copy.
    const reason = error instanceof ApiError && !["unknown", "save_failed"].includes(error.code)
      ? errorText(error.code) : "";
    if (form) {
      const note = fragment(`<div class="inline-error form-error" role="alert">${icon("alert", 16)}<span></span></div>`);
      $("span:last-child", note).textContent = reason || t(failTitle);
      const body = form.querySelector(".modal-body");
      if (body) body.after(note);
      else form.append(note);
      note.scrollIntoView({ block: "nearest" });
    } else {
      toast("error", t(failTitle), reason, 5000);
    }
    return { ok: false };
  }
}

async function copyId(account: AccountView): Promise<void> {
  if ((await guard(() => api.copyAccountId(keyOf(account)), "toast.copyFailed")).ok) {
    toast("success", t("toast.idCopied"));
  }
}

/// Copy the account's `Name#TAG`. A Riot ID is public information, so like the
/// username it goes straight to the clipboard.
async function copyRiotId(account: AccountView): Promise<void> {
  const riotId = accountLabel(account);
  try {
    await navigator.clipboard.writeText(riotId);
  } catch {
    toast("error", t("toast.copyFailed"));
    return;
  }
  toast("success", t("toast.riotIdCopied"));
}

async function copyPassword(account: AccountView): Promise<void> {
  const ttl = await guard(() => api.copyPassword(keyOf(account)), "toast.passFailed");
  if (ttl.ok) toast("success", t("toast.passCopied"), t("toast.passCopiedText", { seconds: ttl.value }));
}

let loginBusy = false;
let activeLogin: LoginOverlay | null = null;

/** Ask before closing an open League/TFT client or match that belongs to another account. */
async function confirmCloseLeague(account: AccountView, inGame: boolean): Promise<boolean> {
  const answer = await modal({
    title: t(inGame ? "login.inGameTitle" : "login.closeTitle"),
    body: `<div class="warning${inGame ? " danger" : ""}">${icon("alert", 18)}<p>${esc(
      t(inGame ? "login.inGameText" : "login.closeText", { name: accountLabel(account) }),
    )}</p></div>`,
    // Standalone TFT does not report in-match state, so Enter always cancels rather than closing an active client.
    defaultValue: "cancel",
    actions: [
      { label: t("common.cancel"), value: "cancel" },
      { label: t("login.closeConfirm"), value: "close", kind: inGame ? "danger" : "primary" },
    ],
  });
  return answer === "close";
}

/** Ask before signing in to an account Riot reported as banned. */
async function confirmBannedLogin(account: AccountView, ban: Ban): Promise<boolean> {
  const name = accountLabel(account);
  const text = ban.until == null
    ? t("ban.permanentText", { name })
    : t("ban.text", { name, date: dateTime(ban.until), time: banRemaining(ban.until) });
  const answer = await modal({
    title: t("ban.title"),
    body: `<div class="warning danger">${icon("alert", 18)}<p>${esc(text)}</p></div>`,
    actions: [
      { label: t("common.cancel"), value: "cancel" },
      { label: t("ban.confirm"), value: "login", kind: "danger" },
    ],
  });
  return answer === "login";
}

async function login(account: AccountView): Promise<void> {
  if (loginBusy) return;
  if (!account.hasPassword) return editAccount(account);
  loginBusy = true;
  sessions.pause();
  try {
    // A banned account can still sign in to the Riot Client; only the game disconnects.
    const launching = state.settings?.loginMethod !== "previous" && Boolean(state.settings?.launchGame);
    const ban = launching ? activeBan(account) : null;
    if (ban && !(await confirmBannedLogin(account, ban))) return;
    await runLogin(account, false, ban !== null);
  } finally {
    loginBusy = false;
    activeLogin = null;
    sessions.resume();
  }
}

async function runLogin(account: AccountView, closeRunning = false, launchBanned = false): Promise<void> {
  const viaRiot = state.settings?.loginMethod !== "previous";
  const key = keyOf(account);

  // Never sign another account in under an open League client or match.
  if (viaRiot && !closeRunning) {
    const checked = await guard(() => api.gameStatus(key), "toast.loginFailed");
    if (!checked.ok) return;
    const status = checked.value;
    if ((status.clientOpen || status.inGame) && !status.sameAccount) {
      if (!(await confirmCloseLeague(account, status.inGame))) return;
      return runLogin(account, true, launchBanned);
    }
  }

  const launching = Boolean(viaRiot && state.settings?.launchGame);

  const overlay = openLoginOverlay({
    account,
    appearance:{...appearance(account),avatar:art(account),initials:initials(account),plain:document.documentElement.classList.contains("plain")},
    viaRiot,
    closeLeague: closeRunning,
    launchGame: launching,
    onCancel: () => void api.cancelLogin(),
  });
  activeLogin = overlay;
  try {
    const result = await api.login(key, state.mode === "tft", closeRunning, launchBanned);
    const k=prefId(account);
    if(k && (result==="signedIn" || result==="alreadySignedIn" || result==="typed")){
      if (result !== "typed") state.lastUsed.set(k, Date.now());
      state.recent=[k,...state.recent.filter(x=>x!==k)].slice(0,30);
      savePrefs();
      renderAccounts();
    }
    if (result === "signedIn") {
      overlay.succeed(t("login.success"));
    } else if (result === "alreadySignedIn") {
      overlay.succeed(t("toast.alreadySignedIn"));
    } else if (result === "typed") {
      if (viaRiot) overlay.finishInClient();
      else overlay.succeed(t("toast.loggedIn"));
    }
  } catch (error) {
    if (error instanceof ApiError && error.code === "login_cancelled") {
      overlay.close();
    } else if (error instanceof ApiError && error.code === "account_banned") {
      // Riot reported the ban after sign-in; the game was not started.
      const until = Number(error.detail) || null;
      overlay.fail(
        until == null ? t("ban.stoppedPermanent") : t("ban.stopped", { date: dateTime(until), time: banRemaining(until) }),
        t("ban.title"),
      );
    } else if (error instanceof ApiError && error.code === "league_running") {
      // The client was opened between the check and the login: ask again.
      overlay.close();
      activeLogin = null;
      return runLogin(account, false, launchBanned);
    } else {
      overlay.fail(describe(error));
    }
  }
}

function select(id: string | null, focus = false): void {
  const previous = state.selected;
  const changed=previous!==id;
  state.selected = id;
  const next=id ? byId(id) : undefined;
  if(next && state.last!==prefId(next)){state.last=prefId(next);savePrefs()}
  if(!changed&&!focus)return;
  const prior = previous ? accountRows.get(previous) : undefined;
  if (changed && prior) setSelected(prior, false);
  const element = id ? accountRows.get(id) : undefined;
  if (element) {
    setSelected(element, true);
    if (focus) {
      element.focus({ preventScroll: true });
      element.scrollIntoView({ block:"nearest", inline:"nearest", behavior: reducedMotion() ? "auto" : "smooth" });
    }
  }
  syncPanel();
}

/** Toggle a password field between masked and readable. */
function wireReveal(root: ParentNode): void {
  const reveal = root.querySelector<HTMLElement>("[data-reveal]");
  const input = root.querySelector<HTMLInputElement>('[name="password"]');
  if (!reveal || !input) return;
  reveal.addEventListener("click", () => {
    const hidden = input.type === "password";
    input.type = hidden ? "text" : "password";
    reveal.innerHTML = icon(hidden ? "eye-off" : "eye", 15);
  });
}

/** `<option>` list for the per-account game language, including "Riot's choice". */
function localeOptionsHtml(selected: string | null): string {
  const auto = `<option value=""${selected ? "" : " selected"}>${esc(t("locale.auto"))}</option>`;
  return auto + state.locales
    .map((locale) => {
      const mark = locale.homePageWorks ? "" : ` — ${esc(t("locale.homeBroken"))}`;
      return `<option value="${esc(locale.code)}"${locale.code === selected ? " selected" : ""}>${esc(locale.name)}${mark}</option>`;
    })
    .join("");
}

/**
 * Picking `zh_CN` silently costs the user the client's home page, so ask
 * before it is kept. The dialog offers the two locales that render it and,
 * for anyone who insists on `zh_CN`, the external plugin that repairs it.
 * Resolves with the locale to use, or null when the pick is unchanged.
 */
async function askHomeFix(select: HTMLSelectElement, chosen: string): Promise<void> {
  const locale = state.locales.find((entry) => entry.code === chosen);
  if (!locale || locale.homePageWorks) return;
  const previous = select.dataset.previous ?? "";
  const choice = await modal({
    title: t("locale.fixTitle"),
    body: `
      <p class="hint">${t("locale.fixBody")}</p>
      <p class="hint">${t("locale.fixPartial")}</p>
      <p class="hint">${t("locale.fixPlugin")}</p>
      <div class="fix-links">
        <button type="button" class="btn btn-ghost" data-pengu-link>${t("locale.fixPengu")}</button>
        <button type="button" class="btn btn-ghost" data-author-link>${t("locale.fixAuthor")}</button>
      </div>`,
    actions: [
      { label: t("locale.fixZhMy"), value: "zh_MY", kind: "primary" },
      { label: t("locale.fixZhTw"), value: "zh_TW" },
      { label: t("locale.keepZhCn"), value: "keep" },
    ],
    stacked: true,
    onOpen: (root) => {
      // Both open a page and leave the dialog open: they are references for
      // the third paragraph, not the dialog's decision.
      root.querySelectorAll<HTMLElement>("[data-pengu-link], [data-author-link]").forEach((link) => {
        link.addEventListener("click", () => {
          const pengu = link.hasAttribute("data-pengu-link");
          void guard(
            () => (pengu ? api.openPenguLoader() : api.openHomeFixAuthor()),
            "toast.browserFailed",
          );
        });
      });
    },
  });
  if (choice === null) {
    select.value = previous;
    return;
  }
  select.value = choice === "keep" ? chosen : choice;
  select.dataset.previous = select.value;
}

/// Ask before a broken-home-page language is kept, and remember the last
/// good pick so dismissing the dialog can put it back.
function wireHomeFix(select: HTMLSelectElement): void {
  select.dataset.previous = select.value;
  select.addEventListener("change", () => {
    const chosen = select.value;
    const locale = state.locales.find((entry) => entry.code === chosen);
    if (!locale || locale.homePageWorks) {
      // A good pick is remembered immediately; the prompt would have no
      // earlier value to fall back to otherwise.
      select.dataset.previous = chosen;
      return;
    }
    void askHomeFix(select, chosen);
  });
}

/// The profile-update skip only means anything for a Vietnamese account, so
/// the toggle appears once that region is chosen instead of sitting there for
/// every account as a flag the user has to reason about.
function wireVnToggle(root: ParentNode): void {
  const region = root.querySelector<HTMLSelectElement>('select[name="region"]');
  const toggle = root.querySelector<HTMLElement>("[data-vn-only]");
  if (!region || !toggle) return;
  const update = () => {
    const vietnamese = region.value.toLowerCase() === "vn";
    toggle.hidden = !vietnamese;
    if (!vietnamese) {
      const box = toggle.querySelector<HTMLInputElement>('input[name="skipProfileUpdate"]');
      if (box) box.checked = false;
    }
  };
  region.addEventListener("change", update);
  update();
}

async function editAccount(account: AccountView): Promise<void> {
  const localeOptions = localeOptionsHtml(account.locale);
  await modal({
    title: t("edit.title"),
    body: `
      <label class="field"><span>${t("edit.riotId")} <em>${t("add.optional")}</em></span>
        <input name="name" value="${esc(account.name)}" placeholder="${esc(t("add.riotIdPh"))}" spellcheck="false" /></label>
      <label class="field"><span>${t("edit.description")}</span>
        <input name="description" value="${esc(account.description)}" placeholder="${esc(t("edit.descriptionPh"))}" /></label>
      <div class="field-row">
        <label class="field"><span>${t("edit.locale")}</span>
          <div class="select-wrap full"><select name="locale">${localeOptions}</select></div></label>
      </div>
      <label class="field"><span>${t("edit.password")}</span>
        <div class="password">
          <input name="password" type="password" autocomplete="new-password" placeholder="${esc(account.hasPassword?t("edit.passwordPh"):word(26))}" />
          <button type="button" class="icon-btn" data-reveal aria-label="${esc(t("add.show"))}" data-tooltip="${esc(t("add.show"))}">${icon("eye", 15)}</button>
        </div></label>
      <label class="toggle-row" data-vn-only${account.region === "vn" ? "" : " hidden"}>
        <span class="toggle-text"><strong>${esc(t("vn.skip"))}</strong><span>${esc(t("vn.skipHint"))}</span></span>
        <input type="checkbox" name="skipProfileUpdate" ${account.skipProfileUpdate ? "checked" : ""}/>
        <span class="switch"></span>
      </label>
      <p class="hint">${t("edit.hint")}</p>
      <p class="hint">${t("edit.localeHint")}</p>`,
    actions: [
      { label: t("common.cancel"), value: "cancel" },
      { label: t("common.save"), value: "save", kind: "primary" },
    ],
    onOpen: (root) => {
      wireReveal(root);
      wireHomeFix($<HTMLSelectElement>('[name="locale"]', root));
      if(!account.hasPassword) $<HTMLInputElement>('[name="password"]', root).focus();
    },
    onSubmit: async (value, root) => {
      if (value !== "save") return true;
      const name = $<HTMLInputElement>('[name="name"]', root).value;
      const description = $<HTMLInputElement>('[name="description"]', root).value;
      const locale = $<HTMLSelectElement>('[name="locale"]', root).value || null;
      const password = $<HTMLInputElement>('[name="password"]', root).value;
      const skipProfileUpdate = $<HTMLInputElement>('[name="skipProfileUpdate"]', root).checked;
      const input: UpdateAccount = {
        name,
        description,
        locale,
        password: password.trim() || undefined,
        skipProfileUpdate,
      };
      const updated = await guard(() => api.updateAccount(keyOf(account), input),
        "toast.saveFailed", root,
      );
      if (!updated.ok) return false;
      forget(account);
      upsert(updated.value);
      render();
      toast("success", t("toast.updated"));
      return true;
    },
  });
}

async function deleteAccount(account: AccountView): Promise<void> {
  const answer = await modal({
    title: t("delete.title"),
    body: `
      <div class="confirm-account">
        ${emblem(rankOf(account, state.mode).tier, 44, state.mode)}
        <div><strong>${esc(accountLabel(account))}</strong><span>${esc(account.accountId)} · ${esc(account.regionDisplay)}</span></div>
      </div>
      <p class="hint">${t("delete.hint")}</p>`,
    actions: [
      { label: t("common.cancel"), value: "cancel" },
      { label: t("delete.confirm"), value: "delete", kind: "danger" },
    ],
  });
  if (answer !== "delete") return;
  const id = keyId(keyOf(account));
  if (!(await guard(() => api.deleteAccount(keyOf(account)), "toast.deleteFailed")).ok) return;
  const element = document.querySelector<HTMLElement>(`#accounts > .card[data-key="${CSS.escape(id)}"]`);
  if (element) {unobserveAccount(element);await leave(element, "card-out")}
  state.accounts = state.accounts.filter((candidate) => keyId(keyOf(candidate)) !== id);
  if (state.selected === id) state.selected = null;
  forget(account);
  forgetAppearance(prefId(account));
  if(state.last===prefId(account))state.last="";
  state.favorites.delete(prefId(account));
  state.lastUsed.delete(prefId(account));
  state.order = state.order.filter(k => k !== prefId(account));
  sessions.invalidate();
  state.recent=state.recent.filter(k=>k!==prefId(account));
  savePrefs();
  render();
  toast("success", t("toast.deleted"));
}

function previewLogin(account: AccountView): void {
  if (loginBusy || document.querySelector(".login-overlay")) return;
  // This local overlay has its own lifecycle. It never subscribes to Riot login events.
  const preview = openLoginOverlay({
    account, preview: true, viaRiot: true, closeLeague: false, launchGame: true,
    appearance: { ...appearance(account), avatar: art(account), initials: initials(account),
      plain: document.documentElement.classList.contains("plain") },
    onCancel: () => preview.close()
  });
}

function openMenu(account: AccountView, x: number, y: number, trigger?: HTMLElement): void {
  select(keyId(keyOf(account)));
  contextMenu(x, y, [
    { label: french("Personnaliser","Customize"), icon:"pencil", run:()=>customize(account) },
    { label: french("Aperçu de la connexion","Preview sign-in"), icon:"eye", run:()=>previewLogin(account) },
    { label: word(3), icon:"external-link", separate:true, run:()=>void details(account) },
    ...(publicId(account) && state.mode==="lol" ? [{label:"DPM",icon:"external-link",run:()=>void goDpm(account)}] : []),
    ...(account.name ? [{
      label: t("card.copyRiotId"), icon:"copy", run:()=>void copyRiotId(account),
    }, {
      label: t(state.mode === "lol" ? "menu.opgg" : "menu.opggTft"),
      icon: "external-link",
      run: () => void guard(() => api.openProfile(keyOf(account), state.mode === "tft"), "toast.openFailed"),
    }] : []),
    { label: t("menu.copyUsername"), icon: "copy", separate:true, run: () => void copyId(account) },
    { label: t("card.copyPassword"), icon: "key", run: () => void copyPassword(account) },
    { label: t("menu.edit"), icon: "pencil", separate:true, run: () => void editAccount(account) },
    { label: t("menu.delete"), icon: "trash", danger: true, run: () => void deleteAccount(account) },
  ], trigger ?? accountRows.get(uid(account)));
}

async function refreshAll(force = false): Promise<void> {
  if (!state.loadFailed) refreshPortraits(true);
  if (state.loadFailed || state.refreshing || state.schedule?.running) return;
  state.refreshing = true;
  state.refreshTotal = 0;
  state.refreshDone = 0;
  renderSchedule();
  const count = await guard(() => api.refreshRanks(force), "toast.refreshFailed");
  if (!count.ok) {
    state.refreshing = false;
    renderSchedule();
    return;
  }
  state.refreshTotal = count.value;
  renderSchedule();
}

// ---------------------------------------------------------------- schedule & settings

/** "h:mm:ss" or "m:ss", like the client's ladder-update countdown. */
function countdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const pad = (value: number) => String(value).padStart(2, "0");
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60];
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

let scheduleTimer = 0;
/** The native scheduler controls refreshes independently of this display timer. */
function renderSchedule(): void {
  clearTimeout(scheduleTimer);
  if (document.hidden) return;
  const root = $<HTMLButtonElement>("#schedule");
  const schedule = state.schedule;
  const running = Boolean(schedule?.running || state.refreshing);
  const remaining = schedule?.nextAt ? schedule.nextAt - Date.now() : 0;
  let label: string;
  let time = "";
  if (running) {
    label = t("schedule.running").replace(/…$/, "");
    if (state.refreshTotal) time = `${state.refreshDone}/${state.refreshTotal}`;
  } else if (!schedule || !schedule.enabled) {
    label = t("schedule.off");
  } else if (remaining > 1000) {
    label = `${t("schedule.nextLabel")}:`;
    time = countdown(remaining);
    // The countdown is off-screen outside a refresh. Update it on demand
    // for the focused/hovered control instead of rewriting the DOM at idle.
    if (root.matches(":focus, :hover")) scheduleTimer = window.setTimeout(renderSchedule, 1000);
  } else {
    label = t("schedule.soon");
  }
  const note = $("#status-note");
  note.textContent = time ? label+" "+time : label;
  note.title = word(21)+" · "+appVersion;
  root.classList.toggle("off", !schedule?.enabled && !running);
  root.classList.toggle("running", running);
  root.disabled = state.loadFailed || running;
  $<HTMLButtonElement>("#rank-save-error button").disabled = root.disabled;
  root.setAttribute("aria-busy", String(running));
  $(".ladder-update-label", root).textContent = label;
  $(".ladder-update-time", root).textContent = time;
}

/** Interface size presets in percent; the backend zooms the window and resizes it with them. */
const UI_SCALES = [80, 90, 100, 110, 125, 150, 175, 200];

let settingsOpen = false;

async function openSettings(): Promise<void> {
  if (settingsOpen) return;
  settingsOpen = true;
  try {
    await openSettingsModal();
  } finally {
    settingsOpen = false;
  }
}

async function openSettingsModal(): Promise<void> {
  const loaded = await guard(() => api.getSettings(), "toast.settingsFailed");
  if (!loaded.ok) return;
  const current = loaded.value;
  const languageOptions = LANGUAGES.map(
    (language) => `<option value="${language.code}"${language.code === lang() ? " selected" : ""}>${esc(language.name)}</option>`,
  ).join("");
  const percent = new Intl.NumberFormat(localeTag(), { style: "percent" });
  // Keep a size set outside the presets (edited settings file) selectable.
  const scaleOptions = [...new Set([...UI_SCALES, current.uiScale])]
    .sort((a, b) => a - b)
    .map((scale) => `<option value="${scale}"${scale === current.uiScale ? " selected" : ""}>${esc(percent.format(scale / 100))}</option>`)
    .join("");
  const toggle = (name: string, checked: boolean, label: string, hint = "", disabled = false) => `
    <label class="toggle-row${disabled ? " disabled" : ""}">
      <span class="toggle-text"><strong>${esc(label)}</strong>${hint ? `<span>${esc(hint)}</span>` : ""}</span>
      <input type="checkbox" name="${name}" ${checked ? "checked" : ""} ${disabled ? "disabled" : ""}/>
      <span class="switch"></span>
    </label>`;
  await modal({
    title: t("settings.title"),
    wide: true,
    body: `
      <div class="settings-grid">
      <div class="settings-col">
      <section class="settings-section">
        <h3>${esc(t("settings.general"))}</h3>
        <label class="field inline"><span>${esc(t("settings.language"))}</span>
          <div class="select-wrap"><select name="language">${languageOptions}</select></div></label>
        <label class="field inline"><span>${esc(t("settings.scale"))}</span>
          <div class="select-wrap"><select name="uiScale">${scaleOptions}</select></div></label>
        ${toggle("launchAtStartup", current.launchAtStartup, t("settings.startup"))}
        ${toggle("startMinimized", current.startMinimized, t("settings.minimized"), t("settings.minimizedHint"))}
      </section>
      <section class="settings-section">
        <h3>${esc(t("settings.refresh"))}</h3>
        ${toggle("autoRefresh", current.autoRefresh, t("settings.autoRefresh"))}
        <div class="interval-row">
          <span>${esc(t("settings.interval"))}</span>
          <div class="interval-presets">${[5, 15, 30, 60, 120].map((value) => `<button type="button" data-interval="${value}">${value}</button>`).join("")}</div>
          <label class="interval-input"><input name="intervalMinutes" type="number" min="5" max="1440" step="5" value="${current.intervalMinutes}"/><span>${esc(t("settings.minutes"))}</span></label>
        </div>
      </section>
      </div>
      <div class="settings-col">
      <section class="settings-section">
        <h3>${esc(t("settings.login"))}</h3>
        <label class="radio-row"><input type="radio" name="loginMethod" value="riot" ${current.loginMethod === "riot" ? "checked" : ""}/>
          <span class="toggle-text"><strong>${esc(t("settings.methodRiot"))}</strong><span>${esc(current.riotClientFound ? t("settings.methodRiotHint") : t("settings.clientMissing"))}</span></span></label>
        <label class="radio-row"><input type="radio" name="loginMethod" value="previous" ${current.loginMethod === "previous" ? "checked" : ""}/>
          <span class="toggle-text"><strong>${esc(t("settings.methodPrevious"))}</strong><span>${esc(t("settings.methodPreviousHint"))}</span></span></label>
        ${toggle("launchGame", current.launchGame, t("settings.launchGame"), t("settings.launchGameHint"))}
      </section>
      <section class="settings-section display-options">
        <h3>${esc(t("settings.display"))}<small>${esc(t("settings.edition", { version: appVersion }))}</small></h3>
        ${displayOptions.map(option => toggle(option, document.documentElement.classList.contains(option), t(`settings.${option}` as const))).join("")}
      </section>
      </div>
      <section class="settings-section settings-footer-section">
        <h3>${esc(t("settings.data"))}</h3>
        <div class="settings-tools">
          ${state.loadFailed ? "" : `
          <button type="button" class="btn btn-ghost" data-tool="import">${icon("download", 14)}${esc(t("side.import"))}</button>
          <button type="button" class="btn btn-ghost" data-tool="export">${icon("upload", 14)}${esc(t("side.export"))}</button>`}
          <button type="button" class="btn btn-ghost" data-tool="logs">${icon("folder-open", 14)}${esc(t("side.logs"))}</button>
          <button type="button" class="btn btn-ghost" data-tool="shortcuts">${icon("keyboard", 14)}${esc(t("side.shortcuts"))}</button>
        </div>
        ${state.loadFailed ? "" : `<p class="import-note">${esc(t("import.hint"))}</p>`}
        <p class="settings-tool-result" role="status" hidden></p>
      </section>
      </div>`,
    actions: [
      { label: t("common.cancel"), value: "cancel" },
      { label: t("common.save"), value: "save", kind: "primary" },
    ],
    onOpen: (root) => {
      const interval = $<HTMLInputElement>('[name="intervalMinutes"]', root);
      const autoRefresh = $<HTMLInputElement>('[name="autoRefresh"]', root);
      const launchGame = $<HTMLInputElement>('[name="launchGame"]', root);
      const sync = () => {
        root.querySelectorAll<HTMLElement>("[data-interval]").forEach((button) => button.classList.toggle("active", button.dataset.interval === interval.value));
        root.querySelector(".interval-row")?.classList.toggle("disabled", !autoRefresh.checked);
        const riot = $<HTMLInputElement>('[name="loginMethod"][value="riot"]', root).checked;
        launchGame.disabled = !riot;
        launchGame.closest(".toggle-row")?.classList.toggle("disabled", !riot);
        const animateLogin = $<HTMLInputElement>('[name="animateLogin"]', root);
        animateLogin.disabled = $<HTMLInputElement>('[name="still"]', root).checked;
        animateLogin.closest(".toggle-row")?.classList.toggle("disabled", animateLogin.disabled);
      };
      const toolResult = $<HTMLElement>(".settings-tool-result", root);
      const showToolResult = (kind: "success" | "error", text: string) => {
        toolResult.dataset.kind = kind;
        toolResult.textContent = text;
        toolResult.hidden = !text;
        if (text) toolResult.scrollIntoView({ block: "nearest" });
      };
      root.addEventListener("click", (event) => {
        // Tools open over Settings, so unsaved changes survive them.
        const tool = (event.target as HTMLElement).closest<HTMLElement>("[data-tool]")?.dataset.tool;
        if (tool === "import") void importData(showToolResult);
        if (tool === "export") void exportData(showToolResult);
        if (tool === "logs") {
          void guard(() => api.openLogsFolder(), "toast.logsFailed").then((res) => {
            if (!res.ok) showToolResult("error", t("toast.logsFailed"));
          });
        }
        if (tool === "shortcuts") showShortcuts();
        const preset = (event.target as HTMLElement).closest<HTMLElement>("[data-interval]");
        if (preset) {
          interval.value = preset.dataset.interval ?? "30";
          sync();
        }
      });
      root.addEventListener("input", sync);
      root.addEventListener("change", sync);
      sync();
    },
    onSubmit: async (value, root) => {
      if (value !== "save") return true;
      const checked = (name: string) => $<HTMLInputElement>(`[name="${name}"]`, root).checked;
      const minutes = Math.round(Number($<HTMLInputElement>('[name="intervalMinutes"]', root).value) || 30);
      const saved = await guard(
        () =>
          api.updateSettings({
            autoRefresh: checked("autoRefresh"),
            intervalMinutes: Math.min(1440, Math.max(5, minutes)),
            startMinimized: checked("startMinimized"),
            launchAtStartup: checked("launchAtStartup"),
            loginMethod: $<HTMLInputElement>('[name="loginMethod"]:checked', root).value as Settings["loginMethod"],
            launchGame: checked("launchGame"),
            autoUpdate: false,
            uiScale: Number($<HTMLSelectElement>('[name="uiScale"]', root).value),
          }),
        "toast.settingsFailed", root,
      );
      if (!saved.ok) return false;
      state.settings = saved.value;
      const language = $<HTMLSelectElement>('[name="language"]', root).value as Lang;
      if (language !== lang() && !(await changeLanguage(language))) return false;
      const displaySaved = saveDisplay(checked);
      toast(displaySaved ? "success" : "info", t("settings.saved"), displaySaved ? "" : t("settings.temporary"));
      return true;
    },
  });
}

// ---------------------------------------------------------------- add drawer

function openAddDrawer(tab: "single" | "multi" = "single"): void {
  if (state.loadFailed || document.querySelector(".drawer-overlay")) return;
  const regionOptions = state.regions
    .map((region) => `<option${region === lastRegion() ? " selected" : ""}>${esc(region)}</option>`)
    .join("");
  const overlay = fragment(`
    <div class="drawer-overlay">
      <aside class="drawer" role="dialog" aria-modal="true" aria-label="${esc(t("add.title"))}">
        <header class="drawer-head">
          <div>
            <h2>${t("add.title")}</h2>
            <p>${t("add.subtitle")}</p>
          </div>
          <button class="icon-btn" data-close aria-label="${esc(t("common.close"))}">${icon("x")}</button>
        </header>
        <div class="tabs" role="tablist">
          <span class="tab-pill"></span>
          <button role="tab" data-tab="single">${t("add.tabSingle")}</button>
          <button role="tab" data-tab="multi">${t("add.tabMulti")}</button>
        </div>
        <div class="tab-panels">
          <form class="tab-panel" data-panel="single" novalidate>
            <label class="field"><span>${t("add.accountId")}</span>
              <input name="accountId" autocomplete="off" spellcheck="false" placeholder="${esc(t("add.accountIdPh"))}" /></label>
            <label class="field"><span>${t("edit.riotId")} <em>${t("add.optional")}</em></span>
              <input name="name" autocomplete="off" spellcheck="false" placeholder="${esc(t("add.riotIdPh"))}" /></label>
            <div class="field-row">
              <label class="field"><span>${t("add.region")}</span><div class="select-wrap full"><select name="region">${regionOptions}</select></div></label>
            </div>
            <label class="field"><span>${t("add.password")}</span>
              <div class="password">
                <input name="password" type="password" autocomplete="new-password" />
                <button type="button" class="icon-btn" data-reveal aria-label="${esc(t("add.show"))}" data-tooltip="${esc(t("add.show"))}">${icon("eye", 15)}</button>
              </div></label>
            <label class="field"><span>${t("edit.description")} <em>${t("add.optional")}</em></span>
              <input name="description" autocomplete="off" placeholder="${esc(t("edit.descriptionPh"))}" /></label>
            <label class="field"><span>${t("edit.locale")}</span>
              <div class="select-wrap full"><select name="locale">${localeOptionsHtml(lastLocale())}</select></div></label>
            <label class="toggle-row" data-vn-only hidden>
              <span class="toggle-text"><strong>${esc(t("vn.skip"))}</strong><span>${esc(t("vn.skipHint"))}</span></span>
              <input type="checkbox" name="skipProfileUpdate"/>
              <span class="switch"></span>
            </label>
            <button class="btn btn-primary btn-block" type="submit">${icon("plus")} ${t("add.submit")}</button>
          </form>
          <form class="tab-panel" data-panel="multi" novalidate>
            <label class="field"><span>${t("add.multiLabel")}</span>
              <textarea name="text" rows="9" spellcheck="false" placeholder="${esc(t("add.multiPh")).replace(/\n/g, "&#10;")}"></textarea></label>
            <p class="hint">${t("add.multiHint", { format: "<code>AccountID--Name#TAG--password</code>", short: "<code>AccountID--password</code>", dash: "<code>--</code>", one: "<code>-</code>" })} <span class="multi-count"></span></p>
            <label class="field"><span>${t("add.multiRegion")}</span><div class="select-wrap full"><select name="region">${regionOptions}</select></div></label>
            <label class="field"><span>${t("edit.locale")}</span>
              <div class="select-wrap full"><select name="locale">${localeOptionsHtml(lastLocale())}</select></div></label>
            <button class="btn btn-primary btn-block" type="submit">${icon("plus")} ${t("add.multiSubmit")}</button>
          </form>
        </div>
      </aside>
    </div>`);
  $("#drawer-root").append(overlay);
  const drawer = $(".drawer", overlay);

  const setTab = (name: string) => {
    drawer.dataset.tab = name;
    drawer.querySelectorAll<HTMLElement>("[data-tab]").forEach((button) => {
      button.setAttribute("aria-selected", String(button.dataset.tab === name));
    });
    drawer.querySelector<HTMLInputElement>(`[data-panel="${name}"] input, [data-panel="${name}"] textarea`)?.focus();
  };
  setTab(tab);
  drawer.querySelectorAll<HTMLElement>("[data-tab]").forEach((button) => {
    button.addEventListener("click", () => setTab(button.dataset.tab ?? "single"));
  });

  const close = () => {
    document.removeEventListener("keydown", onKey, true);
    void leave(overlay, "drawer-out");
  };
  const onKey = (event: KeyboardEvent) => {
    // A modal opened from the drawer (the zh_CN language prompt) owns Escape
    // while it is up; closing the drawer underneath it would discard the form.
    if (event.key === "Escape" && !document.querySelector("#modal-root .modal")) {
      event.stopPropagation();
      close();
    }
  };
  document.addEventListener("keydown", onKey, true);
  overlay.addEventListener("mousedown", (event) => {
    if (event.target === overlay) close();
  });
  $("[data-close]", overlay).addEventListener("click", close);

  wireReveal(overlay);
  // Both panels carry their own language select; each needs its own listener.
  overlay.querySelectorAll<HTMLSelectElement>('select[name="locale"]').forEach(wireHomeFix);
  wireVnToggle(overlay);

  const textarea = $<HTMLTextAreaElement>("textarea", overlay);
  const counter = $(".multi-count", overlay);
  const updateMultiCount = () => {
    const lines = textarea.value.split("\n").filter((line) => line.trim());
    const valid = lines.filter((line) => parseAccountLine(line));
    counter.textContent = lines.length ? t("add.multiCount", { valid: valid.length, total: lines.length }) : "";
  };
  textarea.addEventListener("input", updateMultiCount);

  const single = $<HTMLFormElement>('[data-panel="single"]', overlay);
  single.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(single);
    const value = (name: string) => String(data.get(name) ?? "");
    const missing = ["accountId", "password"].filter((name) => !value(name).trim());
    single.querySelectorAll("input").forEach((input) => input.classList.toggle("invalid", missing.includes(input.name)));
    if (missing.length) {
      shake(drawer);
      return;
    }
    const button = $<HTMLButtonElement>('button[type="submit"]', single);
    button.disabled = true;
    rememberRegion(value("region"));
    rememberLocale(value("locale"));
    const added = await guard(
      () =>
        api.addAccount({
          accountId: value("accountId"),
          name: value("name"),
          region: value("region"),
          password: value("password"),
          description: value("description"),
          locale: value("locale") || null,
          skipProfileUpdate: single.querySelector<HTMLInputElement>('[name="skipProfileUpdate"]')?.checked ?? false,
        }),
      "toast.addFailed", single,
    );
    button.disabled = false;
    if (!added.ok) return;
    upsert(added.value);
    state.selected = keyId(keyOf(added.value));
      clearFilters();
    single.reset();
    $<HTMLSelectElement>('[name="region"]', single).value = lastRegion();
    $<HTMLInputElement>('[name="accountId"]', single).focus();
    toast("success", t("toast.added"));
  });

  const multi = $<HTMLFormElement>('[data-panel="multi"]', overlay);
  multi.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = $<HTMLButtonElement>('button[type="submit"]', multi);
    if (button.disabled) return;
    const data = new FormData(multi);
    const text = String(data.get("text") ?? "");
    const region = String(data.get("region") ?? "");
    const locale = String(data.get("locale") ?? "");
    if (!text.trim()) {
      shake(drawer);
      return;
    }
    rememberRegion(region);
    const regionSelect = $<HTMLSelectElement>('[name="region"]', multi);
    button.disabled = true;
    textarea.readOnly = true;
    regionSelect.disabled = true;
    try {
      const response = await guard(() => api.multiAdd(text, region, locale || null), "toast.multiFailed", multi);
      if (!response.ok) return;
      const result = response.value;
      const lines = text.split("\n");
      textarea.value = result.skippedLines.map((index) => lines[index]).join("\n");
      updateMultiCount();
      state.accounts = await api.listAccounts();
      sessions.invalidate();
      if(result.added) clearFilters();
      else render();
      const skipped = result.skippedLines.length;
      toast(
        result.added ? "success" : "info",
        t("toast.multiAdded", { count: result.added }),
        skipped ? t("toast.multiSkipped", { count: skipped }) : "",
      );
      if (result.added && !skipped) close();
      else textarea.focus();
    } finally {
      button.disabled = false;
      textarea.readOnly = false;
      regionSelect.disabled = false;
    }
  });
}

function shake(element: HTMLElement): void {
  element.classList.remove("shake");
  void element.offsetWidth;
  element.classList.add("shake");
}

function lastRegion(): string {
  try {
    return localStorage.getItem("leagueaccounts.region") ?? "EUW";
  } catch {
    return "EUW";
  }
}

function rememberRegion(region: string): void {
  try {
    localStorage.setItem("leagueaccounts.region", region);
  } catch {
    // Non-essential.
  }
}

/** Last language picked in the add drawer, so adding several accounts is quick. */
function lastLocale(): string | null {
  try {
    return localStorage.getItem("leagueaccounts.locale") || null;
  } catch {
    return null;
  }
}

function rememberLocale(locale: string): void {
  try {
    if (locale) localStorage.setItem("leagueaccounts.locale", locale);
    else localStorage.removeItem("leagueaccounts.locale");
  } catch {
    // Non-essential.
  }
}

// ---------------------------------------------------------------- side actions

async function exportData(onResult?: (kind: "success" | "error", text: string) => void): Promise<void> {
  const answer = await modal({
    title: t("export.title"),
    body: `<div class="warning">${icon("alert", 18)}<p>${t("export.warning")}</p></div>`,
    actions: [
      // The export still contains private login names. Keep Cancel as the default.
      { label: t("common.cancel"), value: "cancel", kind: "primary" },
      { label: t("export.confirm"), value: "export" },
    ],
  });
  if (answer !== "export") return;
  const path = await guard(() => api.exportData(t("export.dialog")), "toast.exportFailed");
  if (!path.ok) {
    onResult?.("error", t("toast.exportFailed"));
    return;
  }
  if (path.value) {
    toast("success", t("toast.exported"));
    onResult?.("success", t("toast.exported"));
  }
}

async function importData(onResult?: (kind: "success" | "error", text: string) => void): Promise<void> {
  const response = await guard(() => api.importData(t("import.dialog")), "toast.importFailed");
  if (!response.ok) {
    onResult?.("error", t("toast.importFailed"));
    return;
  }
  if (!response.value) return;
  const result = response.value;
  state.accounts = await api.listAccounts();
  sessions.invalidate();
  if(result.added) clearFilters();
  else render();
  const title = t("toast.imported", { count: result.added });
  const detail = result.skipped ? t("toast.importSkipped", { count: result.skipped }) : "";
  toast("success", title, detail);
  onResult?.("success", detail ? `${title} ${detail}` : title);
}

function showShortcuts(): void {
  const rows: [string, string][] = [
    ["P", french("Panorama / Bibliothèque","Panorama / Library")],
    ["Enter", word(3)],
    ["Ctrl + Shift + V", t("sc.login")],
    ["Ctrl + C", t("card.copyId")],
    ["Ctrl + Shift + C", t("card.copyPassword")],
    ["Delete", t("sc.delete")],
    ["↑ ↓ / ← →", t("sc.nav")],
    ["Alt + ↑ / ↓", french("Déplacer un compte (ou glisser son portrait)","Move an account or drag its portrait")],
    ["Ctrl + F / K", t("sc.search")],
    ["Ctrl + N", t("sc.add")],
    ["Ctrl + R / F5", t("sc.refresh")],
    ["Ctrl + Shift + R / Shift + F5", t("sc.forceRefresh")],
    ["Ctrl + 1 / 2", t("sc.mode")],
    ["Ctrl + ,", t("sc.settings")],
    [t("sc.dblclick"), t("sc.dblclickText")],
    [t("sc.rightclick"), t("card.more")],
  ];
  void modal({
    title: t("shortcuts.title"),
    body: `<div class="shortcuts">${rows.map(([keys, label]) => `<kbd>${esc(keys)}</kbd><span>${esc(label)}</span>`).join("")}</div>`,
    actions: [{ label: t("common.ok"), value: "ok", kind: "primary" }],
  });
}

// ---------------------------------------------------------------- language


/** First run: pick the interface language before using the app.
 *
 * The dialog is rendered in the language the OS is set to, so a Chinese player
 * reads Chinese before choosing anything — the app previously greeted everyone
 * in English while only preselecting their language in the dropdown. The
 * English text is repeated under it, because the reader is by definition
 * someone whose language preference is not known yet.
 */
async function welcomeLanguage(): Promise<void> {
  const detected = fromBrowser(navigator.language);
  // Applied without being stored: `needsLanguageChoice` must still see an empty
  // slot until the user answers.
  useLang(detected);
  applyLanguage();
  const options = LANGUAGES.map(
    (language) =>
      `<option value="${language.code}"${language.code === detected ? " selected" : ""}>${esc(language.name)}</option>`,
  ).join("");
  // English is the reference dictionary, so it is the one translation always
  // available. Only the sentence is repeated: the English title is the dialog's
  // own heading, and showing it in the body read as a stray second title.
  const english = detected === "en" ? "" : `
      <p class="hint welcome-english">${esc(en["welcome.text"])}</p>`;
  const answer = await modal({
    title: t("welcome.title"),
    body: `
      <p class="hint">${esc(t("welcome.text"))}</p>${english}
      <label class="field"><span>${esc(t("settings.language"))}</span>
        <div class="select-wrap full"><select name="language">${options}</select></div></label>`,
    actions: [{ label: t("common.ok"), value: "ok", kind: "primary" }],
    onSubmit: async (_value, root) => {
      const language = $<HTMLSelectElement>('[name="language"]', root).value as Lang;
      return changeLanguage(language);
    },
  });
  // Closed without choosing — Escape, the X, or a click outside: keep the
  // language the dialog was already showing rather than asking again on the
  // next launch. Only answering used to store a choice, so a dismissal made
  // the question repeat forever.
  if (answer === null) {
    await changeLanguage(lang());
  }
}

/** Translate static markup and the option lists built in code. */
function applyLanguage(): void {
  applyStatic();
  $("#v-title").textContent=word(0);
  $("#v-all").textContent=word(0);
  if (lang() === "fr") $("#open-add span").textContent = "Ajouter";
  $("#leaveWide").innerHTML=svg("grid")+french("Bibliothèque","Library");
  $("#leaveWide").title=french("Retour à la bibliothèque (Échap)","Library (Esc)");
  $("#filtersBtn span").textContent=french("Filtres","Filters");
  $("#regionText").textContent=french("Serveur","Region");
  $("#rankText").textContent=french("Rang","Rank");
  $("#orderText").textContent=french("Tri","Sort");
  $("#duo-clear").textContent=french("Effacer le duo","Clear duo");
  $("#favText").textContent=french("Favoris en tête","Favorites first");
  $<HTMLInputElement>("#search").placeholder=french("Rechercher un compte","Search accounts");
  $("#v-fav").textContent=word(1);
  $("#v-recent-text").textContent=word(2);
  $("#v-stat").textContent=word(3);
  for(const opt of $<HTMLSelectElement>("#sort").options){
    if (opt.value==="manual") opt.textContent=french("Ordre personnalisé","Custom order");
    else if (opt.value!=="recent") opt.textContent=word(8)+" "+(opt.textContent||"").replace(/[▼▲↓↑]/g,"").trim().toLocaleLowerCase(localeTag());
  }
  const labels:Record<string,string>={
    '[data-do="keys"]': t("side.shortcuts"), '[data-action="settings"]':t("side.settings"),
    '#schedule':french("Actualiser les rangs et les icônes","Refresh ranks and icons")+" (Ctrl + R)", '[data-view="grid"]': t("view.grid"), '[data-view="list"]':t("view.list"),
    '#search':t("toolbar.search"), '#sort':t("toolbar.sort"), '#rank-filter':word(4),
    '#region-filter':t("toolbar.allRegions"),'#duo-button':t("toolbar.friendTitle"),
  };
  for (const [sel,label] of Object.entries(labels)){
    const el=$(sel); el.setAttribute("aria-label",label);el.title=label;
  }
  const friendTier = $<HTMLSelectElement>("#friend-tier");
  const selectedTier = friendTier.value || state.friendTier;
  friendTier.innerHTML =
    `<option value="all">${esc(t("toolbar.all"))}</option>` +
    ["Master", "Diamond", "Emerald", "Platinum", "Gold", "Silver", "Bronze", "Iron"]
      .map((tier) => `<option value="${tier}">${esc(tierName(tier))}</option>`)
      .join("");
  friendTier.value = selectedTier;
}

async function changeLanguage(next: Lang): Promise<boolean> {
  const saved = await guard(() => api.setUiLanguage(next), "toast.settingsFailed");
  if (!saved.ok) return false;
  // Only publish the choice after its durable settings write succeeds.
  setLang(next);
  applyLanguage();
  render();
  return true;
}

// ---------------------------------------------------------------- wiring

function wire(): void {
  if(!IN_TAURI) $(".window-controls").hidden=true;
  const filters=$("#filters"), filterButton=$("#filtersBtn");
  const openFilters=(open:boolean)=>{
    filters.hidden=!open;
    filterButton.setAttribute("aria-expanded",String(open));
  };
  filterButton.addEventListener("click",()=>openFilters(!!filters.hidden));
  $("#done").addEventListener("click",()=>{openFilters(false);filterButton.focus()});
  $("#clear").addEventListener("click",clearFilters);
  $("#pinFav").addEventListener("change",()=>{
    state.sticky=$<HTMLInputElement>("#pinFav").checked;
    savePrefs(); renderAccounts(); keepInView();
  });
  document.addEventListener("pointerdown",e=>{
    if(!filters.hidden && !(e.target as Element).closest(".filterwrap, .dropdown, .select-popup, [role=listbox]"))openFilters(false);
  });
  $("#leaveWide").addEventListener("click",()=>changeView(state.libraryView));
  desktop.addEventListener("change",()=>{renderAccounts();keepInView()});
  $("#accounts").addEventListener("wheel",e=>{
    if(!wide()||e.ctrlKey||Math.abs(e.deltaY)<=Math.abs(e.deltaX))return;
    e.preventDefault();
    $("#accounts").scrollLeft+=e.deltaY*(e.deltaMode===1?28:1);
  },{passive:false});
  window.addEventListener("la-appearance",()=>{render();keepInView()});
  window.addEventListener("la-photo-loaded", queueRefresh);
  window.addEventListener("la-profile",e=>{
    const a=(e as CustomEvent<AccountView>).detail;
    const src = art(a);
    for(const row of profileRows(a)){
      const pic=row.querySelector(".avatar");
      if(pic && (pic.getAttribute("src") || "") !== src) pic.outerHTML=avatar(a);
    }
    const selected=state.selected?byId(state.selected):undefined;
    if(selected?.name===a.name&&selected?.region===a.region)syncPanel();
  });
  $('[data-do="keys"]').addEventListener("click",showShortcuts);
  $("#activeFilters button").addEventListener("click",clearFilters);
  $("#scopes").addEventListener("click",e=>{
    const scope=(e.target as Element).closest<HTMLElement>("[data-scope]")?.dataset.scope;
    if(scope==="all"||scope==="fav"||scope==="recent"){
      state.scope=scope;
      render();
    }
  });
  const rankFilter=$<HTMLSelectElement>("#rank-filter");
  rankFilter.addEventListener("change",()=>{
    state.tierFilter=rankFilter.value||null;
    savePrefs();
    render();
  });
  const duo=$("#duo-button");
  duo.addEventListener("click",()=>{
    const opened=duo.getAttribute("aria-expanded")==="true";
    duo.setAttribute("aria-expanded",String(!opened));
    if(opened) clearDuo();
    render();
  });
  $("#duo-clear").addEventListener("click",()=>{
    clearDuo();
    duo.setAttribute("aria-expanded","false");
    render();
    duo.focus();
  });
  $("#inspector").addEventListener("click",e=>{
    const action=(e.target as Element).closest<HTMLElement>("[data-panel]")?.dataset.panel;
    const a=state.selected ? byId(state.selected) : undefined;
    if(!a || !action)return;
    switch(action){
      case "prev": case "next": {
        const list=visibleAccounts();
        const i=list.findIndex(x=>uid(x)===state.selected);
        if(i<0)break;
        const next=list[(i+(action==="next"?1:list.length-1))%list.length];
        select(uid(next));
        keepInView();
        break;
      }
      case "login": void login(a);break;
      case "dpm": void goDpm(a);break;
      case "opgg": void guard(()=>api.openProfile(keyOf(a),state.mode==="tft"),"toast.openFailed");break;
      case "star": toggleFavorite(a); break;
      case "paint": customize(a); break;
      case "details": void details(a); break;
      case "menu": {
        const rect=(e.target as Element).closest("button")!.getBoundingClientRect();
        openMenu(a,rect.left,rect.bottom+6,(e.target as Element).closest("button")!);
        break;
      }
      case "close": changeView("wide");break;
      case "retry": forget(a);syncPanel();break;
      case "edit": void editAccount(a);break;
    }
  });
  document.querySelectorAll<HTMLButtonElement>(".mode-btn").forEach((button) => {
    button.addEventListener("click", () => setMode(button.dataset.mode as Mode));
  });
  document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((button) => {
    button.addEventListener("click", () => {
      changeView(button.dataset.view as View);
    });
  });

  const search = $<HTMLInputElement>("#search");
  search.addEventListener("input", () => {
    state.search = search.value;
    renderAccounts();
  });

  const regionFilter = $<HTMLSelectElement>("#region-filter");
  regionFilter.addEventListener("change", () => {
    state.regionFilter = regionFilter.value;
    savePrefs();
    render();
  });
  const friendTier = $<HTMLSelectElement>("#friend-tier");
  const friendDivision = $<HTMLSelectElement>("#friend-division");
  friendDivision.innerHTML = ["I", "II", "III", "IV"].map((division) => `<option>${division}</option>`).join("");
  const onFriend = () => {
    state.friendTier = friendTier.value;
    state.friendDivision = friendDivision.value;
    friendDivision.disabled = state.friendTier === "all" || state.friendTier === "Master";
    render();
  };
  friendTier.addEventListener("change", onFriend);
  friendDivision.addEventListener("change", onFriend);
  friendDivision.disabled = true;

  const sort = $<HTMLSelectElement>("#sort");
  sort.addEventListener("change", () => {
    if (sort.value === "manual" && !state.order.length) state.order = visibleAccounts(true).map(prefId);
    state.sort = sort.value as Sort;
    savePrefs();
    renderAccounts();
  });

  $("#schedule").addEventListener("click", () => void refreshAll());
  $("#schedule").addEventListener("focus", renderSchedule);
  $("#schedule").addEventListener("pointerenter", renderSchedule);
  $("#rank-save-error button").addEventListener("click", () => void refreshAll());
  $("#retry-load").addEventListener("click", () => void retryLoad());
  $("#open-add").addEventListener("click", () => openAddDrawer());
  document.querySelectorAll<HTMLButtonElement>("[data-action]").forEach((button) => {
    button.addEventListener("click", () => {
      const action = button.dataset.action;
      if (action === "settings") void openSettings();
    });
  });

  $("#distribution").addEventListener("click", (event) => {
    const row = (event.target as HTMLElement).closest<HTMLElement>("[data-tier]");
    if (!row) return;
    state.tierFilter = state.tierFilter === row.dataset.tier ? null : (row.dataset.tier ?? null);
    render();
  });

  $("#empty").addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>("[data-empty]");
    if (button?.dataset.empty === "add") openAddDrawer();
    if (button?.dataset.empty === "import") void importData();
    if (button?.dataset.empty === "clear") clearFilters();
  });

  const accounts = $("#accounts");
  bindReordering(accounts, moveAccount);
  accounts.addEventListener("click", (event) => {
    const card = (event.target as HTMLElement).closest<HTMLElement>(".card");
    if (!card) return;
    const account = byId(card.dataset.key ?? "");
    if (!account) return;
    select(card.dataset.key ?? null);
    const action = (event.target as HTMLElement).closest<HTMLElement>("[data-act]")?.dataset.act;
    if (action === "star"){
      toggleFavorite(account);
      card.querySelector<HTMLElement>(".star")?.focus({preventScroll:true});
    }
    if (action === "stats") void details(account);
    if (action === "login") void login(account);
    if (action === "copy-riot-id") void copyRiotId(account);
    if (action === "menu") {
      const rect = (event.target as HTMLElement).closest("button")!.getBoundingClientRect();
      openMenu(account, rect.left, rect.bottom + 6, (event.target as Element).closest("button")!);
    }
    if (action === "edit") void editAccount(account);
  });
  accounts.addEventListener("dblclick", (event) => {
    if ((event.target as HTMLElement).closest("button")) return;
    const card = (event.target as HTMLElement).closest<HTMLElement>(".card");
    const account = card && byId(card.dataset.key ?? "");
    if (account) void editAccount(account);
  });
  accounts.addEventListener("contextmenu", (event) => {
    const card = (event.target as HTMLElement).closest<HTMLElement>(".card");
    const account = card && byId(card.dataset.key ?? "");
    if (!account) return;
    event.preventDefault();
    openMenu(account, event.clientX, event.clientY);
  });

  document.addEventListener("contextmenu", (event) => {
    if (!(event.target as HTMLElement).closest("input, textarea")) event.preventDefault();
  });
  document.addEventListener("keydown", onKeyDown);
  window.addEventListener("scroll", event => {
    if (!(event.target instanceof Element && event.target.closest("#menu-root"))) closeMenu();
  }, true);
}

function clearDuo():void {
  state.friendTier="all";
  $<HTMLSelectElement>("#friend-tier").value="all";
  $<HTMLSelectElement>("#friend-division").disabled=true;
}

function clearFilters(): void {
  state.scope="all";
  $("#duo-button").setAttribute("aria-expanded","false");
  state.search = "";
  state.regionFilter = "all";
  state.tierFilter = null;
  state.friendTier = "all";
  $<HTMLInputElement>("#search").value = "";
  $<HTMLSelectElement>("#region-filter").value = "all";
  $<HTMLSelectElement>("#friend-tier").value = "all";
  $<HTMLSelectElement>("#friend-division").disabled = true;
  savePrefs();
  render();
}

function setMode(mode: Mode): void {
  if (state.mode === mode) return;
  state.mode = mode;
  state.tierFilter = null;
  clearDuo();
  $("#duo-button").setAttribute("aria-expanded","false");
  savePrefs();
  const container = $("#accounts");
  container.classList.remove("mode-swap");
  void container.offsetWidth;
  container.classList.add("mode-swap");
  render();
}

function populateRegions(): void {
  const regions = [...new Set(state.accounts.map((account) => account.regionDisplay))];
  const all = state.regions.filter((region) => regions.includes(region));
  const select = $<HTMLSelectElement>("#region-filter");
  select.innerHTML = `<option value="all">${esc(t("toolbar.allRegions"))}</option>` + all.map((region) => `<option>${esc(region)}</option>`).join("");
  if (!all.includes(state.regionFilter)) state.regionFilter = "all";
  select.value = state.regionFilter;
}

function moveSelection(step: number, columns: boolean): void {
  const cards = [...document.querySelectorAll<HTMLElement>("#accounts > .card")];
  if (!cards.length) return;
  let index = cards.findIndex((card) => card.dataset.key === state.selected);
  let delta = step;
  if (columns && layout()==="grid" && cards.length > 1) {
    const top = cards[0].getBoundingClientRect().top;
    const perRow = cards.filter((card) => Math.abs(card.getBoundingClientRect().top - top) < 4).length;
    delta = step * perRow;
  }
  index = index < 0 ? 0 : Math.max(0, Math.min(cards.length - 1, index + delta));
  select(cards[index].dataset.key ?? null, true);
}

function onKeyDown(event: KeyboardEvent): void {
  if(event.defaultPrevented || document.querySelector("#menu-root .menu")) return;
  const target = event.target as HTMLElement;
  const typing = target.matches("input, textarea, select");
  const overlayOpen = Boolean(document.querySelector(".overlay, .drawer-overlay, .login-overlay, dialog[open]"));
  const ctrl = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();

  if ((ctrl && key === "r") || event.key === "F5") {
    event.preventDefault();
    if (!overlayOpen) void refreshAll(event.shiftKey);
    return;
  }
  if (overlayOpen) return;
  if(event.key==="Escape"&&!$("#filters").hidden){
    event.preventDefault();
    $("#filters").hidden=true;
    $("#filtersBtn").setAttribute("aria-expanded","false");
    $("#filtersBtn").focus();
    return;
  }
  if (!typing && !ctrl && !event.altKey && key==="p" && desktop.matches && state.accounts.length) {
    event.preventDefault();
    changeView(wide()?state.libraryView:"wide");
    return;
  }
  if (ctrl && (key === "f" || key === "k")) {
    event.preventDefault();
    $("#search").focus();
    $<HTMLInputElement>("#search").select();
    return;
  }
  if (ctrl && key === ",") {
    event.preventDefault();
    void openSettings();
    return;
  }
  if (ctrl && key === "n") {
    event.preventDefault();
    openAddDrawer();
    return;
  }
  if (ctrl && (key === "1" || key === "2")) {
    event.preventDefault();
    setMode(key === "1" ? "lol" : "tft");
    return;
  }
  const selected = state.selected ? byId(state.selected) : undefined;
  if (target.id==="search" && (key==="arrowdown" || key==="enter")){
    const first=visibleAccounts()[0];
    if(first){
      event.preventDefault();
      select(uid(first),true);
      if(key==="enter")void details(first);
    }
    return;
  }
  if (!typing && !target.closest("button") && key==="enter" && selected) {
    event.preventDefault(); void details(selected); return;
  }
  if (!typing && ctrl && event.shiftKey && key === "v" && selected) {
    event.preventDefault();
    void login(selected);
    return;
  }
  if (typing) {
    if (event.key === "Escape" && target.id === "search") {
      target.blur();
    }
    return;
  }
  // The password has its own chord: a repeated Ctrl+C must never turn into it.
  if (ctrl && key === "c" && selected && !window.getSelection()?.toString()) {
    event.preventDefault();
    void (event.shiftKey ? copyPassword(selected) : copyId(selected));
    return;
  }
  if (event.key === "Delete" && selected) {
    event.preventDefault();
    void deleteAccount(selected);
    return;
  }
  if (event.key === "Escape") {
    if(wide())changeView(state.libraryView);
    return;
  }
  const arrows: Record<string, [number, boolean]> = {
    ArrowDown: [1, true],
    ArrowUp: [-1, true],
    ArrowRight: [1, false],
    ArrowLeft: [-1, false],
  };
  if (event.key in arrows) {
    event.preventDefault();
    const [step, columns] = arrows[event.key];

    if (event.altKey && !ctrl && selected) {
      const list = visibleAccounts();
      const neighbor = list[list.indexOf(selected) + step];
      if (neighbor) moveAccount(uid(selected), uid(neighbor));
      return;
    }
    moveSelection(step, columns);
  }
}

// Backend updates can arrive in a burst. Commit all model changes immediately,
// then render their combined result once per frame. Hidden views catch up on restore.
let refreshFrame = 0;
function queueRefresh() {
  if (document.hidden || refreshFrame) return;
  refreshFrame = requestAnimationFrame(() => {
    refreshFrame = 0;
    renderDistribution();
    renderAccounts();
    renderSchedule();
  });
}

async function wireEvents(): Promise<void> {
  await events.onLoginStep((step) => activeLogin?.step(step));
  await events.onLoginUpdate((progress) => activeLogin?.update(progress));
  await events.onRefreshStarted(({ total }) => {
    state.refreshing = true;
    state.refreshTotal = total;
    state.refreshDone = 0;
    renderSchedule();
  });
  await events.onSchedule((schedule) => {
    state.schedule = schedule;
    renderSchedule();
  });
  await events.onRankPending((keys: Key[]) => {
    keys.forEach((key) => state.pending.add(keyId(key)));
    queueRefresh();
  });
  await events.onRankUpdate((account) => {
    state.pending.delete(keyId(keyOf(account)));
    upsert(account);
    if (state.refreshing) state.refreshDone = Math.min(state.refreshTotal, state.refreshDone + 1);
    queueRefresh();
  });
  await events.onAccountUpdate((account) => {
    upsert(account);
    queueRefresh();
  });
  await events.onRefreshDone(({ error, exclusive }) => {
    // A single-account success must not erase a failed full save.
    if (error || exclusive) $("#rank-save-error").hidden = !error;
    // Only a full refresh ends the progress state; single-account refreshes
    // (after adding or renaming) may finish while it is still running.
    // Success is silent: the cards and the header countdown already show it.
    if (exclusive && state.refreshing) {
      state.refreshing = false;
      state.pending.clear();
    }
    cancelAnimationFrame(refreshFrame);
    refreshFrame = 0;
    if (!document.hidden) render();
  });
}

const IN_TAURI = "__TAURI_INTERNALS__" in window;

/** Dev-only: `?scene=` opens a screen with demo data (used for README screenshots). */
function runDemoScene(): void {
  const scene = new URLSearchParams(location.search).get("scene");
  const byName = (part: string) => state.accounts.find((account) => account.name.includes(part))!;
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  void (async () => {
    await wait(300);
    if (scene === "tft") setMode("tft");
    if (scene === "list") changeView("list");
    if (scene === "settings") void openSettings();
    if (scene === "add") openAddDrawer();
    if (scene === "login") void login(byName("Hextech"));
    // The mock bans Kebab Enjoyer: logging in asks first, with the time left.
    if (scene === "banned") void login(byName("Kebab"));
    if (scene === "menu") {
      const card = document.querySelector<HTMLElement>("#accounts > .card:nth-child(2)")!;
      const rect = card.getBoundingClientRect();
      openMenu(byName("Lux"), rect.left + 180, rect.top + 60);
    }
  })();
}

async function start(): Promise<void> {
  if (!IN_TAURI && import.meta.env.DEV) {
    (await import("./mock")).installMock();
    $("#dev-tools").hidden = false;
    $("#reset-demo").addEventListener("click", () => {
      localStorage.removeItem(PREFS_KEY);
      location.reload();
    });
  }
  loadPrefs();
  useLang(lang());
  applyLanguage();
  hydrateIcons();
  wireTooltips();
  wireControlMotion();
  wire();
  const boot = await api.bootstrap();
  // An explicit one-time launch flag changes only the login preference.
  if (boot.animateLogin) {
    saveDisplay(name => name === "animateLogin" || document.documentElement.classList.contains(name));
  }
  state.accounts = boot.accounts;
  state.loadFailed = Boolean(boot.loadError);
  state.regions = boot.regions;
  state.locales = boot.locales;
  state.settings = boot.settings;
  state.schedule = boot.schedule;
  // The webview cache may have been rebuilt, which would bring the welcome
  // dialog back on a launch that is not the first. The settings file is the
  // record of that decision, so restore from it before deciding to ask.
  const remembered = asLang(boot.settings.uiLanguage);
  if (needsLanguageChoice() && remembered) {
    // The webview cache was rebuilt but the settings file kept the decision.
    setLang(remembered);
    applyLanguage();
  } else if (!needsLanguageChoice() && !remembered) {
    // Chosen before this field existed: copy the cached value into the
    // settings file so the record survives the next cache rebuild.
    void guard(() => api.setUiLanguage(lang()), "toast.settingsFailed");
  }
  appVersion = boot.version;
  render();
  keepInView();
  if (!boot.loggingAvailable) toast("info", t("toast.noLogging"), t("toast.noLoggingText"));
  await Promise.all([wireEvents(), IN_TAURI ? wireWindow() : Promise.resolve()]);
  renderSchedule();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      clearTimeout(scheduleTimer);
      clearTimeout(badgeTimer);
      cancelAnimationFrame(refreshFrame);
      refreshFrame = 0;
      return;
    }
    render();
  });
  await revealApp();
  sessions.start();
  if(IN_TAURI) await invoke("v1_ui_ready");
  // First run: ask the user before anything else, in a language they chose.
  if (needsLanguageChoice()) await welcomeLanguage();
  if (!IN_TAURI && import.meta.env.DEV) runDemoScene();
}

observeSelects();
watchTierNames();
void start().catch(failStartup);
