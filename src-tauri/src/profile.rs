//! Public profile actions only. No account-manager, credential or login state.
use crate::views::{fail, CommandResult};
use leagueaccounts::rank_fetcher::profile::{self, ProfileStats, PublicId};

pub fn clear_cache() {
    profile::clear_cache();
}

#[tauri::command]
pub async fn profile_stats(
    riot_id: String,
    region: String,
    refresh: Option<bool>,
    portraits: Option<bool>,
) -> CommandResult<ProfileStats> {
    let id = PublicId::new(&riot_id, &region).map_err(fail)?;
    crate::blocking(move || {
        profile::read_with_options(&id, refresh.unwrap_or(false), portraits.unwrap_or(false))
            .map_err(fail)
    })
    .await
}

#[tauri::command]
pub async fn open_dpm(riot_id: String, region: String) -> CommandResult<()> {
    let url = PublicId::new(&riot_id, &region).map_err(fail)?.dpm_url();
    crate::blocking(move || {
        std::process::Command::new("explorer.exe")
            .arg(url)
            .spawn()
            .map(|_| ())
            .map_err(|_| fail("browser"))
    })
    .await
}
