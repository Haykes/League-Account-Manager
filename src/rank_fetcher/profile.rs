//! Optional, read-only OP.GG details. Only a public Riot ID and a region enter
//! this module. No accounts, login identifiers, cookies, tokens or on-disk cache.
use super::{
    meta_description,
    renewal::{now_ms, retry_after},
    RankFetcher,
};
use crate::utils::REGION_MAP;
use regex::Regex;
use reqwest::{blocking::Client, header, redirect, StatusCode};
use scraper::{Html, Selector};
use serde::Serialize;
use std::collections::HashMap;
use std::io::Read;
use std::sync::{Arc, LazyLock, Mutex, OnceLock};
use std::time::{Duration, Instant};

const UNAVAILABLE: &str = "profile_unavailable";
const LIMITED: &str = "profile_rate_limited";
const MISSING: &str = "riot_id_missing";
const CACHE_TTL: Duration = Duration::from_secs(300);
const RETRY_DELAY: Duration = Duration::from_secs(25);
const CACHE_SIZE: usize = 48;
const CONCURRENCY: usize = 3;
const MAX_IMAGES: usize = 96;
const IMAGE_TTL: Duration = Duration::from_secs(3600);
const PORTRAIT_BUDGET: Duration = Duration::from_millis(2500);
const CDN: &str = "https://opgg-static.akamaized.net/meta/images";

#[derive(Clone, Debug, Eq, Hash, PartialEq)]
pub struct PublicId {
    name: String,
    tag: String,
    region: &'static str,
}

impl PublicId {
    pub fn new(riot_id: &str, region: &str) -> Result<Self, &'static str> {
        let region = REGION_MAP
            .iter()
            .find(|(_, key)| region.trim().eq_ignore_ascii_case(key))
            .map(|&(_, key)| key)
            .ok_or("invalid_region")?;
        let (name, tag) = RankFetcher::split_riot_id(riot_id);
        if name.is_empty()
            || tag.is_empty()
            || name.chars().count() > 32
            || tag.chars().count() > 10
            || !tag.chars().all(char::is_alphanumeric)
            || name
                .chars()
                .any(|c| c.is_control() || matches!(c, '#' | '/' | '\\' | '?' | '%' | ':' | '@'))
        {
            return Err(MISSING);
        }
        Ok(Self { name, tag, region })
    }

    fn slug(&self) -> String {
        format!(
            "{}-{}",
            urlencoding::encode(&self.name),
            urlencoding::encode(&self.tag)
        )
    }

    /// The public DPM profile uses Name-Tag, independently of the OP.GG region.
    pub fn dpm_url(&self) -> String {
        format!("https://dpm.lol/{}", self.slug())
    }

    fn opgg_url(&self) -> String {
        format!(
            "https://op.gg/lol/summoners/{}/{}",
            self.region,
            self.slug()
        )
    }

    fn matches(&self, riot_id: &str) -> bool {
        let (name, tag) = RankFetcher::split_riot_id(riot_id);
        name.to_lowercase() == self.name.to_lowercase()
            && tag.to_lowercase() == self.tag.to_lowercase()
    }
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileStats {
    fetched_at: u64,
    icon: Option<String>,
    icon_id: Option<u32>,
    #[serde(skip_serializing_if = "HashMap::is_empty")]
    champion_icons: HashMap<String, String>,
    #[serde(skip)]
    portraits: HashMap<String, ImageKey>,
    wins: Option<u32>,
    losses: Option<u32>,
    flex: Option<Standing>,
    champions: Vec<Champion>,
    matches: Vec<RecentMatch>,
}

#[derive(Clone, Debug, Serialize)]
struct Standing {
    tier: String,
    division: String,
    lp: String,
}

#[derive(Clone, Debug, Serialize)]
struct Champion {
    name: String,
    wins: u32,
    losses: u32,
}

#[derive(Clone, Debug, Serialize)]
struct RecentMatch {
    champion: String,
    win: bool,
    kills: u16,
    deaths: u16,
    assists: u16,
    minutes: u16,
}

type ResultPage = Result<ProfileStats, &'static str>;
type Entry = Arc<OnceLock<(Instant, ResultPage)>>;
type ImageSlot = Arc<OnceLock<(Instant, Option<String>)>>;

#[derive(Clone, Debug, Eq, Hash, PartialEq)]
enum ImageKey {
    Avatar(u32),
    Champion { patch: String, slug: String },
}

impl ImageKey {
    // Only numeric IDs or validated path components enter the URL.
    // Never use a URL supplied by the UI or follow the page's actual links.
    fn url(&self) -> String {
        match self {
            Self::Avatar(n) => {
                format!("{CDN}/profile_icons/profileIcon{n}.jpg?image=q_auto:good,f_png,w_200")
            }
            Self::Champion { patch, slug } => {
                format!("{CDN}/lol/{patch}/champion/{slug}.png?image=q_auto:good,f_png,w_64")
            }
        }
    }
}

#[derive(Default)]
struct Cache {
    entries: HashMap<PublicId, Entry>,
    retry_at: Option<Instant>,
    // Raw image data is shared across profiles. Per-profile links are
    // removed by clear_cache when an account is deleted or renamed.
    images: HashMap<ImageKey, ImageSlot>,
    last_icons: HashMap<PublicId, u32>,
    cdn_retry_at: Option<Instant>,
}

static CACHE: LazyLock<Mutex<Cache>> = LazyLock::new(Mutex::default);

impl Cache {
    /// A slot, not the global lock, is shared by simultaneous calls for one
    /// profile. Removing a pending slot prevents late replies refilling it.
    fn reserve(&mut self, id: &PublicId, refresh: bool) -> Result<Entry, &'static str> {
        self.entries.retain(|_, slot| {
            slot.get().is_none_or(|(t, result)| {
                t.elapsed()
                    < if result.is_ok() {
                        CACHE_TTL
                    } else {
                        RETRY_DELAY
                    }
            })
        });
        let limited = self.retry_at.is_some_and(|until| until > Instant::now());
        if let Some(slot) = self.entries.get(id) {
            // Explicit refresh bypasses the normal five-minute window, but not
            // an active request, Retry-After or an error cooldown.
            if !refresh || limited || !matches!(slot.get(), Some((_, Ok(_)))) {
                return Ok(Arc::clone(slot));
            }
        }
        if limited {
            return Err(LIMITED);
        }
        if self.entries.values().filter(|v| v.get().is_none()).count() >= CONCURRENCY {
            return Err("profile_busy");
        }
        self.entries.remove(id);
        if self.entries.len() >= CACHE_SIZE {
            if let Some(old) = self
                .entries
                .iter()
                .filter_map(|(k, slot)| slot.get().map(|(time, _)| (k, time)))
                .min_by_key(|(_, time)| *time)
                .map(|(k, _)| k.clone())
            {
                self.entries.remove(&old);
            }
        }
        Ok(Arc::clone(self.entries.entry(id.clone()).or_default()))
    }

    fn image_slot(&mut self, key: &ImageKey) -> Option<ImageSlot> {
        self.images.retain(|_, slot| {
            slot.get().is_none_or(|(time, image)| {
                time.elapsed()
                    < if image.is_some() {
                        IMAGE_TTL
                    } else {
                        RETRY_DELAY
                    }
            })
        });
        if let Some(slot) = self.images.get(key) {
            return Some(Arc::clone(slot));
        }
        // Leave capacity for summoner icons even when several users rapidly
        // toggle details, which may request up to five extra portraits each.
        let avatar = matches!(key, ImageKey::Avatar(_));
        let pending = self
            .images
            .iter()
            .filter(|(k, slot)| slot.get().is_none() && avatar == matches!(k, ImageKey::Avatar(_)))
            .count();
        if self.cdn_retry_at.is_some_and(|t| t > Instant::now())
            || pending >= if avatar { CONCURRENCY } else { 2 }
        {
            return None;
        }
        if self.images.len() >= MAX_IMAGES {
            let oldest = self
                .images
                .iter()
                .filter_map(|(key, slot)| slot.get().map(|(time, _)| (key, time)))
                .min_by_key(|(_, time)| *time)?
                .0
                .clone();
            self.images.remove(&oldest);
        }
        Some(Arc::clone(self.images.entry(key.clone()).or_default()))
    }

    fn apply_avatar(&mut self, id: &PublicId, profile: &mut ProfileStats) {
        if let (Some(icon_id), Some(_)) = (profile.icon_id, &profile.icon) {
            if self.last_icons.len() >= CACHE_SIZE {
                self.last_icons.retain(|k, _| self.entries.contains_key(k));
            }
            self.last_icons.insert(id.clone(), icon_id);
        } else if let Some(&previous) = self.last_icons.get(id) {
            if let Some((_, Some(image))) = self
                .images
                .get(&ImageKey::Avatar(previous))
                .and_then(|s| s.get())
            {
                profile.icon_id = Some(previous);
                profile.icon = Some(image.clone());
            }
        }
    }
}

pub fn clear_cache() {
    if let Ok(mut cache) = CACHE.lock() {
        cache.entries.clear();
        cache.last_icons.clear();
    }
}

pub fn read(id: &PublicId) -> ResultPage {
    read_with_options(id, false, false)
}

pub fn read_with_options(id: &PublicId, refresh: bool, portraits: bool) -> ResultPage {
    let entry = CACHE
        .lock()
        .map_err(|_| UNAVAILABLE)?
        .reserve(id, refresh)?;
    let (_, reply) = entry.get_or_init(|| {
        let reply = download(id);
        (Instant::now(), reply)
    });
    let mut profile = reply.clone()?;
    if let Some(n) = profile.icon_id {
        profile.icon = image(&ImageKey::Avatar(n), Duration::from_secs(3));
    }
    if portraits {
        let until = Instant::now() + PORTRAIT_BUDGET;
        for (name, key) in &profile.portraits {
            let Some(timeout) = until.checked_duration_since(Instant::now()) else {
                break;
            };
            if let Some(pic) = image(key, timeout) {
                profile.champion_icons.insert(name.clone(), pic);
            }
        }
    }
    let mut cache = CACHE.lock().map_err(|_| UNAVAILABLE)?;
    if !cache
        .entries
        .get(id)
        .is_some_and(|slot| Arc::ptr_eq(&entry, slot))
    {
        return Err(UNAVAILABLE);
    }
    cache.apply_avatar(id, &mut profile);
    Ok(profile)
}

fn limited_body(response: reqwest::blocking::Response, limit: u64) -> Option<Vec<u8>> {
    if response.status() != StatusCode::OK || response.content_length().is_some_and(|n| n > limit) {
        return None;
    }
    let mut bytes = Vec::new();
    response.take(limit + 1).read_to_end(&mut bytes).ok()?;
    (bytes.len() as u64 <= limit).then_some(bytes)
}

static CLIENT: LazyLock<Option<Client>> = LazyLock::new(|| {
    Client::builder()
        .https_only(true)
        .redirect(redirect::Policy::none())
        .user_agent("LeagueAccounts/1.1 (Windows; profile viewer)")
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(9))
        .build()
        .ok()
});

fn download(id: &PublicId) -> ResultPage {
    let response = CLIENT
        .as_ref()
        .ok_or(UNAVAILABLE)?
        .get(id.opgg_url())
        .header(header::ACCEPT_LANGUAGE, "en-US,en;q=0.9")
        .send()
        .map_err(|_| UNAVAILABLE)?;
    if response.status() == StatusCode::TOO_MANY_REQUESTS {
        let seconds = response
            .headers()
            .get(header::RETRY_AFTER)
            .and_then(|v| v.to_str().ok())
            .and_then(retry_after)
            .unwrap_or(60)
            .clamp(1, 900);
        if let Ok(mut cache) = CACHE.lock() {
            let until = Instant::now() + Duration::from_secs(seconds);
            cache.retry_at = Some(cache.retry_at.map_or(until, |existing| existing.max(until)));
        }
        return Err(LIMITED);
    }
    let bytes = limited_body(response, 8 * 1024 * 1024).ok_or(UNAVAILABLE)?;
    parse(id, std::str::from_utf8(&bytes).map_err(|_| UNAVAILABLE)?)
}

fn image(key: &ImageKey, timeout: Duration) -> Option<String> {
    let slot = CACHE.lock().ok()?.image_slot(key)?;
    let (_, value) = slot.get_or_init(|| {
        let value = download_image(key, timeout);
        (Instant::now(), value)
    });
    value.clone()
}

fn download_image(key: &ImageKey, timeout: Duration) -> Option<String> {
    let r = CLIENT
        .as_ref()?
        .get(key.url())
        .timeout(timeout)
        .send()
        .ok()?;
    if r.status() == StatusCode::TOO_MANY_REQUESTS {
        let seconds = r
            .headers()
            .get(header::RETRY_AFTER)
            .and_then(|v| v.to_str().ok())
            .and_then(retry_after)
            .unwrap_or(60)
            .clamp(1, 900);
        let mut cache = CACHE.lock().ok()?;
        let until = Instant::now() + Duration::from_secs(seconds);
        cache.cdn_retry_at = Some(
            cache
                .cdn_retry_at
                .map_or(until, |existing| existing.max(until)),
        );
        return None;
    }
    let limit = match key {
        ImageKey::Avatar(_) => 160 * 1024,
        ImageKey::Champion { .. } => 48 * 1024,
    };
    image_uri(&limited_body(r, limit)?)
}

fn image_uri(bytes: &[u8]) -> Option<String> {
    let mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "png"
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        "jpeg"
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        "webp"
    } else {
        return None;
    };
    Some(format!(
        "data:image/{mime},{}",
        urlencoding::encode_binary(bytes)
    ))
}

fn number(input: &str) -> Option<u32> {
    input.replace(',', "").parse().ok()
}

fn record(input: &str) -> Option<(u32, u32)> {
    static RECORD: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?i)^\s*([0-9][0-9,]*)\s*W(?:ins?)?\s+([0-9][0-9,]*)\s*L(?:ose|oss|osses)?\b")
            .unwrap()
    });
    let row = RECORD.captures(input)?;
    Some((number(&row[1])?, number(&row[2])?))
}

fn safe_name(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 72
        && value
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, ' ' | '\'' | '.' | '&' | '-' | '’'))
}

/// Parse only the queried player's public header. The champion counts in the
/// description are aggregates, never match results or a substitute for Flex.
fn parse(id: &PublicId, body: &str) -> ResultPage {
    let soup = Html::parse_document(body);
    let summary = meta_description(&soup).ok_or(UNAVAILABLE)?;
    let mut fields = summary.split('/').map(str::trim);
    if !fields.next().is_some_and(|name| id.matches(name)) {
        return Err(UNAVAILABLE);
    }
    let mut stats = ProfileStats {
        fetched_at: now_ms(),
        ..Default::default()
    };
    let _standing = fields.next();
    if let Some((wins, losses)) = fields.next().and_then(record) {
        stats.wins = Some(wins);
        stats.losses = Some(losses);
    }
    if let Some(champions) = fields.next() {
        stats.champions = champions
            .split(", ")
            .filter_map(|row| {
                let (name, counts) = row.split_once(" - ")?;
                let (wins, losses) = record(counts)?;
                safe_name(name).then(|| Champion {
                    name: name.to_owned(),
                    wins,
                    losses,
                })
            })
            .take(5)
            .collect();
    }
    let (page, icon, mut portraits) = visible_profile(&soup, id);
    stats.icon_id = icon;
    let (ranks, history) = page.split_once("Recent games").unwrap_or((&page, ""));
    if let Some((_, section)) = ranks.split_once("Ranked Solo/Duo") {
        static SOLO: LazyLock<Regex> = LazyLock::new(|| {
            Regex::new(concat!(
                r"(?i)^\s*(?:challenger|grandmaster|master|diamond|emerald|platinum|gold|silver|bronze|iron)",
                r"\s*(?:IV|III|II|I|[1-4])?\s+[0-9,]+\s*LP\s+(.{1,40})"
            )).unwrap()
        });
        if stats.wins.is_none() {
            if let Some((w, l)) = ranks
                .split("Ranked Solo/Duo")
                .skip(1)
                .find_map(|s| SOLO.captures(s).and_then(|c| record(&c[1])))
            {
                stats.wins = Some(w);
                stats.losses = Some(l);
            }
        }
        // The global navigation repeats both queue names before the real
        // standings. Ignore labels that are not followed by a rank.
        stats.flex = section
            .split("Ranked Flex")
            .skip(1)
            .find_map(|s| flex_rank(s.trim()));
    }
    stats.matches = games(history);
    // Keep references only for what the details view shows, not for each
    // participant or every champion in the site's navigation.
    portraits.retain(|name, _| {
        if stats.matches.is_empty() {
            stats.champions.iter().any(|c| &c.name == name)
        } else {
            stats.matches.iter().any(|m| &m.champion == name)
        }
    });
    stats.portraits = portraits;
    Ok(stats)
}

fn flex_rank(input: &str) -> Option<Standing> {
    static RANK: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(concat!(
            r"(?i)^(challenger|grandmaster|master|diamond|emerald|platinum|gold|silver|bronze|iron)",
            r"\s*(IV|III|II|I|[1-4])?\s+([0-9,]+)\s*LP\b"
        )).unwrap()
    });
    if input.starts_with("Unranked ") || input == "Unranked" {
        return Some(Standing {
            tier: "Unranked".into(),
            division: String::new(),
            lp: String::new(),
        });
    }
    let r = RANK.captures(input)?;
    let tier = crate::utils::TIER_ORDER
        .iter()
        .find(|t| t.eq_ignore_ascii_case(&r[1]))?
        .to_string();
    let division = match r.get(2).map(|d| d.as_str().to_ascii_uppercase()).as_deref() {
        Some("I" | "1") => "I",
        Some("II" | "2") => "II",
        Some("III" | "3") => "III",
        Some("IV" | "4") => "IV",
        _ => "",
    };
    Some(Standing {
        tier,
        division: division.to_string(),
        lp: number(&r[3])?.to_string(),
    })
}

/// Visible text only, not script payloads (they can include ten participants,
/// stale seasons, and unrelated account summaries). Image markers are inserted
/// only for champion portraits with a constrained path and name.
fn visible_profile(soup: &Html, id: &PublicId) -> (String, Option<u32>, HashMap<String, ImageKey>) {
    let body_selector = Selector::parse("body").expect("constant CSS selector");
    static ICON: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^/profile_icons/profileIcon([0-9]{1,7})\.(?:jpg|jpeg|png|webp)$").unwrap()
    });
    static PORTRAIT: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^(?:/lol/([0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}))?/champion/([a-zA-Z0-9]{2,28})\.(?:png|webp|jpg)$").unwrap()
    });
    let mut page = String::new();
    let mut icon = None;
    let mut unlabelled = None;
    let mut portraits = HashMap::new();
    let Some(body) = soup.select(&body_selector).next() else {
        return (page, None, portraits);
    };
    for node in body.descendants().take(100_000) {
        if page.len() > 200_000 {
            break;
        }
        if let Some(text) = node.value().as_text() {
            if node
                .parent()
                .and_then(|n| n.value().as_element())
                .is_some_and(|e| {
                    matches!(
                        e.name(),
                        "script" | "style" | "noscript" | "template" | "svg" | "title"
                    )
                })
                || text.len() > 4096
            {
                continue;
            }
            for word in text.split_whitespace() {
                if !word.contains(['\x1e', '\x1f']) {
                    page.push_str(word);
                    page.push(' ');
                }
            }
        } else if let Some(img) = node.value().as_element().filter(|e| e.name() == "img") {
            let src = img
                .attr("src")
                .or_else(|| img.attr("data-src"))
                .unwrap_or_default();
            if src.len() > 2048 || src.contains('#') {
                continue;
            }
            let path = src.split('?').next().unwrap_or_default();
            let path = path
                .strip_prefix(CDN)
                .or_else(|| path.strip_prefix("/meta/images"))
                .unwrap_or(path);
            if let Some(number) = ICON.captures(path).and_then(|caps| caps[1].parse().ok()) {
                let alt = img.attr("alt").unwrap_or_default().trim();
                if id.matches(alt) && icon.is_none() {
                    icon = Some(number);
                } else if alt.is_empty() && unlabelled.is_none() {
                    unlabelled = Some(number);
                }
            }
            if let Some(c) = PORTRAIT.captures(path) {
                let name = img.attr("alt").filter(|s| safe_name(s)).unwrap_or(&c[2]);
                if let Some(patch) = c.get(1).filter(|_| portraits.len() < 200) {
                    portraits
                        .entry(name.to_owned())
                        .or_insert_with(|| ImageKey::Champion {
                            patch: patch.as_str().to_owned(),
                            slug: c[2].to_owned(),
                        });
                }
                page.push('\x1e');
                page.push_str(name);
                page.push_str("\x1f ");
            }
        }
    }
    (page, icon.or(unlabelled), portraits)
}

fn games(history: &str) -> Vec<RecentMatch> {
    static ROW: LazyLock<Regex> = LazyLock::new(|| {
        // Only a timestamp may separate the queue from the result. A broken
        // Solo row must never pick up the first Flex or ARAM result below it.
        Regex::new(concat!(
            r"(?i)^\s*(?:(?:[0-9]+|a|an)\s*(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)\s+ago\s+|yesterday\s+|just now\s+)?",
            r"(Victory|Defeat)\s+([0-9]{1,3})m\s*[0-9]{1,2}s\s+[^\x1e/]{0,80}",
            r"\x1e([^\x1f]{1,72})\x1f[^\x1e/]{0,200}?\b",
            r"([0-9]{1,3})\s*/\s*([0-9]{1,3})\s*/\s*([0-9]{1,3})\s+(?:[0-9.]+\s*:\s*1|Perfect)\s+KDA\b"
        )).unwrap()
    });
    history
        .split("Ranked Solo/Duo")
        .skip(1)
        .take(100)
        .filter_map(|s| {
            let c = ROW.captures(s)?;
            Some(RecentMatch {
                champion: c[3].to_owned(),
                win: c[1].eq_ignore_ascii_case("Victory"),
                minutes: c[2].parse().ok()?,
                kills: c[4].parse().ok()?,
                deaths: c[5].parse().ok()?,
                assists: c[6].parse().ok()?,
            })
        })
        .take(5)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn example() -> PublicId {
        PublicId::new("Marée Bleue#TEST", "EUW").unwrap()
    }

    #[test]
    fn public_links_keep_tags_separate_and_only_use_allowed_hosts() {
        assert_eq!(
            example().dpm_url(),
            "https://dpm.lol/Mar%C3%A9e%20Bleue-TEST"
        );
        assert_eq!(
            example().opgg_url(),
            "https://op.gg/lol/summoners/euw/Mar%C3%A9e%20Bleue-TEST"
        );
        assert!(PublicId::new("Solo#TEST", "euw/other").is_err());
        for id in [
            "NoTag",
            "#TEST",
            "Un#",
            "A#B#C",
            "A/B#TEST",
            "A#x&y",
            "A#..\nX",
            "Bad?Name#tag",
        ] {
            assert!(PublicId::new(id, "euw").is_err(), "{id:?}");
        }
    }

    #[test]
    fn navigation_labels_do_not_mask_current_standings() {
        let body = r#"<meta name="description" content="Marée Bleue#TEST / Gold II">
            <nav>Ranked Solo/Duo Ranked Flex Ranked 5s</nav>
            <h2>Ranked Solo/Duo</h2>Gold II 53 LP 10W 8L
            <h2>Ranked Flex</h2>Unranked
            <h2>Recent games</h2>"#;
        let stats = parse(&example(), body).unwrap();
        assert_eq!((stats.wins, stats.losses), (Some(10), Some(8)));
        assert_eq!(stats.flex.unwrap().tier, "Unranked");
        assert!(stats.matches.is_empty());
    }

    #[test]
    fn only_a_matching_public_profile_can_supply_statistics() {
        let body = r#"<meta name="description" content="Marée Bleue#TEST / Emerald 2 61 LP / 58Win 42Lose Win rate 58% / Vi - 21Win 10Lose Win rate 68%, Jax - 3Win 5Lose Win rate 38%">
            <img src="/profile_icons/profileIcon588.jpg?size=128">
            <h2>Ranked Solo/Duo</h2>emerald 2 61 LP 58W 42L
            <h2>Ranked Flex</h2>platinum 1 29 LP 12W 30L
            <h2>Recent games</h2>
            <span>Ranked Solo/Duo</span> 4 days ago Victory 23m 07s
            <img src="/champion/Vi.png"> 12 <span>7</span>/<span>2</span>/<span>6</span> 6.50:1 KDA
            Ranked Flex 3 days ago Defeat 30m 08s <img src="/champion/Ashe.png"> 0/1/1 1.0:1 KDA
            Ranked Solo/Duo 5 days ago Defeat 21m 13s <img src="/champion/Jax.png"> 2/5/8 2.0:1 KDA"#;
        let stats = parse(&example(), body).unwrap();
        assert_eq!(stats.icon_id, Some(588));
        assert_eq!((stats.wins, stats.losses), (Some(58), Some(42)));
        assert_eq!(stats.champions.len(), 2);
        assert_eq!(stats.champions[0].name, "Vi");
        assert_eq!(stats.champions[0].wins, 21);
        let flex = stats.flex.unwrap();
        assert_eq!(
            (flex.tier.as_str(), flex.division.as_str(), flex.lp.as_str()),
            ("Platinum", "I", "29")
        );
        assert_eq!(stats.matches.len(), 2);
        assert_eq!(stats.matches[0].champion, "Vi");
        assert_eq!(stats.matches[0].assists, 6);
        assert!(stats.matches[0].win);
        assert!(!stats.matches[1].win);
        assert!(parse(&PublicId::new("Marée Bleue#NA2", "na").unwrap(), body).is_err());
    }

    #[test]
    fn missing_history_or_rank_is_not_zero_or_a_match() {
        let body = r#"<meta name="description" content="Marée Bleue#TEST / Lv. 89">
            <script>Ranked Solo/Duo 19W 20L Ranked Flex Bronze 3 12 LP</script>
            <h2>Recent games</h2>Ranked Solo/Duo Defeat 34m 10s 2/3/7"#;
        let stats = parse(&example(), body).unwrap();
        assert_eq!(stats.icon_id, None);
        assert!(stats.flex.is_none() && stats.matches.is_empty());
        assert_eq!((stats.wins, stats.losses), (None, None));
        assert!(stats.champions.is_empty());
        assert!(parse(&example(), "<html></html>").is_err());
    }

    #[test]
    fn first_five_readable_solo_games_only() {
        let entry = "Ranked Solo/Duo Victory 27m 22s \x1eVi\x1f 7 / 0 / 3 Perfect KDA ";
        assert_eq!(games(&entry.repeat(12)).len(), 5);
        assert!(games("Ranked Flex Victory 27m 22s \x1eVi\x1f 7/0/3 Perfect KDA").is_empty());
        assert!(
            games("Ranked Solo/Duo Ranked Flex Victory 27m 22s \x1eVi\x1f 7/0/3 Perfect KDA")
                .is_empty()
        );
        assert_eq!(record("1,234W 554L Win rate 69%"), Some((1234, 554)));
    }

    #[test]
    fn a_labelled_summoner_icon_wins_over_other_players_and_navigation() {
        let body = r#"<meta name="description" content="Marée Bleue#TEST / Lv. 89">
            <img src="/profile_icons/profileIcon77.jpg">
            <img alt="Rival#TEST" src="/profile_icons/profileIcon98.jpg">
            <img alt="Marée Bleue#TEST" src="https://opgg-static.akamaized.net.invalid/meta/images/profile_icons/profileIcon123.jpg">
            <img alt="Marée Bleue#TEST" src="https://opgg-static.akamaized.net/meta/images/profile_icons/profileIcon6.jpg?image=q_auto:good,f_png,w_200&amp;v=123456">
            <img alt="Marée Bleue#TEST" src="/profile_icons/profileIcon12.jpg">"#;
        let stats = parse(&example(), body).unwrap();
        assert_eq!(stats.icon_id, Some(6));
        let json = serde_json::to_value(stats).unwrap();
        assert_eq!(json["iconId"], 6);
        assert!(json.get("portraits").is_none());
        assert!(json.get("championIcons").is_none());
    }

    #[test]
    fn rejected_image_sources_cannot_provide_a_portrait() {
        let body = r#"<meta name="description" content="Marée Bleue#TEST / Gold II / 8W 4L / Vi - 4W 2L">
            <img alt="Other#TEST" src="/profile_icons/profileIcon17.jpg">
            <img src="https://wrong.test/meta/images/profile_icons/profileIcon123.jpg">
            <img src="//wrong.test/profile_icons/profileIcon4.png">
            <img src="/profile_icons/profileIcon12345678.jpg">
            <img src="/profile_icons/profileIcon5.jpg.exe">
            <img alt="Vi" src="https://wrong.test/meta/images/lol/16.24.1/champion/Vi.png">
            <img alt="Vi" src="/meta/images/lol/../champion/Vi.png">
            <img alt="Vi" src="/meta/images/lol/16.24.1/champion/Vi%2Ftest.png">"#;
        let stats = parse(&example(), body).unwrap();
        assert!(stats.icon_id.is_none());
        assert!(stats.portraits.is_empty());
        assert!(image_uri(b"<svg></svg>").is_none());
        assert!(image_uri(b"<html>not an image</html>").is_none());
    }

    #[test]
    fn portraits_use_the_patch_and_asset_slug_but_keys_match_the_visible_name() {
        let body = r#"<meta name="description" content="Marée Bleue#TEST / Gold II / 8W 4L / Vi - 4W 2L">
            <img alt="Vi" src="/meta/images/lol/16.24.1/champion/Vi.png">
            <img alt="Azir" src="/meta/images/lol/16.24.1/champion/Azir.png">
            <h2>Recent games</h2>Ranked Solo/Duo Victory 27m 22s
            <img alt="LeBlanc" src="https://opgg-static.akamaized.net/meta/images/lol/16.24.1/champion/Leblanc.png?image=w_160">
            7 / 0 / 3 Perfect KDA"#;
        let stats = parse(&example(), body).unwrap();
        assert_eq!(stats.matches[0].champion, "LeBlanc");
        assert_eq!(stats.portraits.len(), 1);
        assert_eq!(stats.portraits["LeBlanc"].url(),
            "https://opgg-static.akamaized.net/meta/images/lol/16.24.1/champion/Leblanc.png?image=q_auto:good,f_png,w_64");
        let fallback = parse(&example(), body.split("<h2>").next().unwrap()).unwrap();
        assert_eq!(fallback.portraits.len(), 1);
        assert!(fallback.portraits.contains_key("Vi"));
    }

    #[test]
    fn explicit_refresh_reuses_in_flight_requests_and_respects_cooldowns() {
        let mut cache = Cache::default();
        let first = cache.reserve(&example(), false).unwrap();
        first
            .set((Instant::now(), Ok(ProfileStats::default())))
            .unwrap();
        assert!(Arc::ptr_eq(
            &first,
            &cache.reserve(&example(), false).unwrap()
        ));
        cache.retry_at = Some(Instant::now() + RETRY_DELAY);
        assert!(Arc::ptr_eq(
            &first,
            &cache.reserve(&example(), true).unwrap()
        ));
        cache.retry_at = None;
        let refreshed = cache.reserve(&example(), true).unwrap();
        assert!(!Arc::ptr_eq(&first, &refreshed));
        assert!(Arc::ptr_eq(
            &refreshed,
            &cache.reserve(&example(), true).unwrap()
        ));
        refreshed.set((Instant::now(), Err(UNAVAILABLE))).unwrap();
        assert!(Arc::ptr_eq(
            &refreshed,
            &cache.reserve(&example(), true).unwrap()
        ));
    }

    #[test]
    fn portrait_quota_does_not_block_avatars_and_fallback_stays_per_profile() {
        let mut cache = Cache::default();
        let hero = |slug: &str| ImageKey::Champion {
            patch: "16.24.1".into(),
            slug: slug.into(),
        };
        assert!(cache.image_slot(&hero("Vi")).is_some());
        assert!(cache.image_slot(&hero("Azir")).is_some());
        assert!(cache.image_slot(&hero("Gwen")).is_none());
        let key = ImageKey::Avatar(7);
        let avatar = cache.image_slot(&key).unwrap();
        assert!(Arc::ptr_eq(&avatar, &cache.image_slot(&key).unwrap()));
        avatar
            .set((Instant::now(), Some("stored".to_owned())))
            .unwrap();
        let mut profile = ProfileStats {
            icon_id: Some(7),
            icon: Some("stored".to_owned()),
            ..Default::default()
        };
        cache.apply_avatar(&example(), &mut profile);
        cache.cdn_retry_at = Some(Instant::now() + RETRY_DELAY);
        assert!(cache.image_slot(&ImageKey::Avatar(9)).is_none());
        assert!(Arc::ptr_eq(&avatar, &cache.image_slot(&key).unwrap()));
        let mut missing = ProfileStats {
            icon_id: Some(9),
            ..Default::default()
        };
        cache.apply_avatar(
            &PublicId::new("Marée Bleue#TEST", "na").unwrap(),
            &mut missing,
        );
        assert!(missing.icon.is_none());
        cache.apply_avatar(&example(), &mut missing);
        assert_eq!(missing.icon_id, Some(7));
        assert_eq!(missing.icon.as_deref(), Some("stored"));
    }

    #[test]
    fn image_cache_evicts_old_and_expired_entries_without_losing_pending_slots() {
        let mut cache = Cache::default();
        let key = ImageKey::Avatar(0);
        let expired = cache.image_slot(&key).unwrap();
        expired.set((Instant::now() - RETRY_DELAY, None)).unwrap();
        let pending = cache.image_slot(&key).unwrap();
        assert!(!Arc::ptr_eq(&pending, &expired));
        for i in 1..=MAX_IMAGES as u32 {
            cache
                .image_slot(&ImageKey::Avatar(i))
                .unwrap()
                .set((Instant::now(), Some(String::new())))
                .unwrap();
        }
        assert_eq!(cache.images.len(), MAX_IMAGES);
        assert!(Arc::ptr_eq(&pending, &cache.image_slot(&key).unwrap()));
    }

    #[test]
    fn cache_deduplicates_and_rejects_late_replies() {
        let mut cache = Cache::default();
        let first = cache.reserve(&example(), false).unwrap();
        assert!(Arc::ptr_eq(
            &first,
            &cache.reserve(&example(), true).unwrap()
        ));
        for region in ["na", "kr"] {
            cache
                .reserve(&PublicId::new("Marée Bleue#TEST", region).unwrap(), false)
                .unwrap();
        }
        assert_eq!(
            cache
                .reserve(&PublicId::new("Other#TEST", "euw").unwrap(), false)
                .unwrap_err(),
            "profile_busy"
        );
        cache.entries.clear();
        first
            .set((Instant::now(), Ok(ProfileStats::default())))
            .unwrap();
        let second = cache.reserve(&example(), false).unwrap();
        assert!(!Arc::ptr_eq(&first, &second));
        second
            .set((Instant::now() - CACHE_TTL, Ok(ProfileStats::default())))
            .unwrap();
        cache.retry_at = Some(Instant::now() + Duration::from_secs(30));
        assert_eq!(cache.reserve(&example(), true).unwrap_err(), LIMITED);
    }
}
