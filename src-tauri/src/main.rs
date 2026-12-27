#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! Tauri shell: exposes the account manager to the web interface.
//!
//! Passwords never cross into the web view. The UI only receives account
//! metadata; copy/login commands read the password on the Rust side.

mod decay;
mod login_control;
mod profile;
mod refresh;
mod scale;
mod views;

use leagueaccounts::account_manager::KEYRING_SERVICE;
use leagueaccounts::autotype::auto_type_credentials;
use leagueaccounts::credentials;
use leagueaccounts::logging::{self, Event, Reason};
use leagueaccounts::models::{Account, AccountKey, Ban};
use leagueaccounts::rank_fetcher::{RankFetcher, RankProvider};
use leagueaccounts::locales;
use leagueaccounts::riot_client::{self, Game, LoginError, LoginOutcome, LoginStep};
use leagueaccounts::utils::{app_data_dir, parse_account_line, region_from_display, settings_file, REGION_MAP};
use leagueaccounts::AccountManager;
use login_control::LoginControl;
use refresh::{
    schedule, spawn_scheduler, start_refresh, LoginMethod, RefreshKind, Schedule, Settings, Shared, MAX_INTERVAL_MINUTES,
    MIN_INTERVAL_MINUTES,
};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use views::{account_view, fail, fail_with, AccountView, AppError, CommandResult, Key};

/// Copied passwords are wiped from the clipboard after this delay.
const PASSWORD_CLIPBOARD_TTL: Duration = Duration::from_secs(30);
/// Command-line flag the autostart entry passes to the app.
const AUTOSTART_FLAG: &str = "--autostart";

type AppState<'a> = State<'a, Arc<Shared>>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SettingsView {
    auto_refresh: bool,
    interval_minutes: u32,
    start_minimized: bool,
    launch_at_startup: bool,
    login_method: LoginMethod,
    launch_game: bool,
    auto_update: bool,
    ui_scale: u32,
    /// Empty until the welcome dialog has been answered once.
    ui_language: String,
    riot_client_found: bool,
    tft_installed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SettingsInput {
    auto_refresh: bool,
    interval_minutes: u32,
    start_minimized: bool,
    launch_at_startup: bool,
    login_method: LoginMethod,
    launch_game: bool,
    ui_scale: u32,
}

/// Fields the edit dialog can change. `password: None` keeps the stored
/// credential; an empty value is a no-op so an untouched field cannot wipe it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateAccount {
    name: String,
    description: String,
    locale: Option<String>,
    password: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocaleOption {
    code: &'static str,
    name: &'static str,
    /// False for locales whose client home page does not render, so the UI
    /// can warn before the user picks one.
    home_page_works: bool,
    /// False when the Riot Client substitutes another locale at launch, so the
    /// UI does not promise a language the game will not load.
    launchable: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Bootstrap {
    accounts: Vec<AccountView>,
    regions: Vec<String>,
    /// Every game locale the client can install, with display names.
    locales: Vec<LocaleOption>,
    version: &'static str,
    animate_login: bool,
    logging_available: bool,
    load_error: Option<AppError>,
    settings: SettingsView,
    schedule: Schedule,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewAccount {
    account_id: String,
    #[serde(default)]
    name: String,
    region: String,
    password: String,
    description: String,
    /// Product locale the game should start in; omitted means Riot's choice.
    #[serde(default)]
    locale: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BatchResult {
    added: usize,
    skipped: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BulkAddResult {
    added: usize,
    skipped_lines: Vec<usize>,
}

/// Validate a locale coming from the web view. An empty value clears the
/// override; an unknown one is rejected instead of silently becoming `en_US`.
fn normalize_locale(value: Option<&str>) -> CommandResult<Option<String>> {
    if value.is_some_and(|value| value.chars().any(char::is_control)) {
        return Err(fail("invalid_locale"));
    }
    match value.map(str::trim).filter(|value| !value.is_empty()) {
        None => Ok(None),
        Some(value) => locales::normalize(value)
            .map(|locale| Some(locale.to_owned()))
            .ok_or_else(|| fail("invalid_locale")),
    }
}

fn manager(state: &Shared) -> CommandResult<MutexGuard<'_, AccountManager>> {
    state.manager.lock().map_err(|_| fail("storage_locked"))
}

fn views(state: &Shared) -> CommandResult<Vec<AccountView>> {
    let manager = manager(state)?;
    Ok(manager
        .accounts
        .iter()
        .map(account_view)
        .collect())
}

fn password_for(account: &Account) -> String {
    if !account.password.is_empty() {
        return account.password.clone();
    }
    credentials::get_password(
        KEYRING_SERVICE,
        &format!("{}:{}", account.region, account.account_id),
    )
    .ok()
    .flatten()
    .unwrap_or_default()
}

fn find_account(state: &Shared, key: Key) -> CommandResult<Account> {
    manager(state)?
        .account(&AccountKey::from(key))
        .cloned()
        .ok_or_else(|| fail("not_found"))
}

fn settings_view(app: &AppHandle, state: &Shared) -> SettingsView {
    let settings = state.settings.lock().map(|s| s.clone()).unwrap_or_default();
    SettingsView {
        auto_refresh: settings.auto_refresh,
        interval_minutes: settings.interval_minutes,
        start_minimized: settings.start_minimized,
        launch_at_startup: app.autolaunch().is_enabled().unwrap_or(false),
        login_method: settings.login_method,
        launch_game: settings.launch_game,
        auto_update: false,
        ui_scale: settings.ui_scale,
        ui_language: settings.ui_language.clone(),
        riot_client_found: riot_client::client_path().is_some(),
        tft_installed: riot_client::game_installed(Game::Tft),
    }
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> CommandResult<T> + Send + 'static) -> CommandResult<T> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|_| fail("operation_failed"))?
}

#[tauri::command]
async fn bootstrap(app: AppHandle, state: AppState<'_>) -> CommandResult<Bootstrap> {
    let state = Arc::clone(&state);
    blocking(move || {
    let (accounts, load_error) = {
        let manager = manager(&state)?;
        let accounts = manager.accounts.iter().map(account_view).collect();
        (accounts, manager.load_failed().then(|| fail("load_failed")))
    };
    Ok(Bootstrap {
        accounts,
        regions: REGION_MAP
            .iter()
            .map(|(label, _)| (*label).to_owned())
            .collect(),
        locales: locales::GAME_LOCALES
            .iter()
            .map(|code| LocaleOption {
                code,
                name: locales::locale_name(code),
                home_page_works: locales::home_page_works(code),
                launchable: locales::is_launchable(code),
            })
            .collect(),
        version: env!("CARGO_PKG_VERSION"),
        animate_login: std::env::args_os().any(|arg| arg == "--animate-login"),
        logging_available: logging::is_available(),
        load_error,
        settings: settings_view(&app, &state),
        schedule: schedule(&state),
    })
    }).await
}

/// Retry a failed startup read, never reload a healthy in-memory collection.
/// Checking the gate and reading under one lock also serializes double clicks.
#[tauri::command]
async fn retry_load_accounts(state: AppState<'_>) -> CommandResult<Vec<AccountView>> {
    let state = Arc::clone(&state);
    blocking(move || {
        let mut manager = manager(&state)?;
        if manager.load_failed() {
            manager.load_accounts().map_err(|_| fail("load_failed"))?;
        }
        Ok(manager.accounts.iter().map(account_view).collect())
    }).await
}

#[tauri::command]
async fn list_accounts(state: AppState<'_>) -> CommandResult<Vec<AccountView>> {
    let state = Arc::clone(&state);
    blocking(move || views(&state)).await
}

#[tauri::command]
async fn add_account(app: AppHandle, state: AppState<'_>, input: NewAccount) -> CommandResult<AccountView> {
    let state = Arc::clone(&state);
    blocking(move || {
    let account_id = input.account_id.trim().to_owned();
    let name = input.name.trim().to_owned();
    let password = input.password.trim().to_owned();
    if account_id.is_empty() || password.is_empty() {
        return Err(fail("required_fields"));
    }
    let region_label = input.region.trim().to_owned();
    let region = region_from_display(&region_label).ok_or_else(|| fail("invalid_region"))?;
    let locale = normalize_locale(input.locale.as_deref())?;
    let account = {
        let mut manager = manager(&state)?;
        if manager.accounts.iter().any(|account| {
            account.account_id.eq_ignore_ascii_case(&account_id) && account.region == region
        }) {
            return Err(fail("duplicate"));
        }
        let account = Account {
            account_id,
            name,
            region: region.to_owned(),
            region_display: region_label,
            password,
            description: input.description.trim().to_owned(),
            locale,
            skip_profile_update: false,
            tier: "Unranked".to_owned(),
            reached_last_season: "N/A".to_owned(),
            finished_last_season: "N/A".to_owned(),
            ..Account::default()
        };
        let result = manager
            .add_accounts(vec![account])
            .map_err(|error| fail_with("save_failed", error))?;
        result.added.into_iter().next().ok_or_else(|| fail("password_save"))?
    };
    let view = account_view(&account);
    start_refresh(app, Arc::clone(&state), vec![account], RefreshKind::Partial);
    Ok(view)
    }).await
}

#[tauri::command]
async fn multi_add(
    app: AppHandle,
    state: AppState<'_>,
    text: String,
    region: String,
    locale: Option<String>,
) -> CommandResult<BulkAddResult> {
    let state = Arc::clone(&state);
    blocking(move || {
    let region_label = region.trim().to_owned();
    let region = region_from_display(&region_label).ok_or_else(|| fail("invalid_region"))?;
    let locale = normalize_locale(locale.as_deref())?;
    let mut candidates = Vec::new();
    let mut source_lines = Vec::new();
    let mut skipped_lines = Vec::new();
    for (index, line) in text.lines().enumerate() {
        if line.trim().is_empty() {
            continue;
        }
        let Some((account_id, name, password)) = parse_account_line(line) else {
            skipped_lines.push(index);
            continue;
        };
        source_lines.push(index);
        candidates.push(Account {
            account_id: account_id.to_owned(),
            name: name.to_owned(),
            region: region.to_owned(),
            region_display: region_label.clone(),
            password: password.to_owned(),
            description: String::new(),
            locale: locale.clone(),
            tier: "Unranked".to_owned(),
            reached_last_season: "N/A".to_owned(),
            finished_last_season: "N/A".to_owned(),
            ..Account::default()
        });
    }
    let result = manager(&state)?
        .add_accounts(candidates)
        .map_err(|error| fail_with("save_failed", error))?;
    skipped_lines.extend(result.skipped_indices.iter().map(|&index| source_lines[index]));
    skipped_lines.sort_unstable();
    let added = result.added.len();
    start_refresh(app, Arc::clone(&state), result.added, RefreshKind::Partial);
    Ok(BulkAddResult { added, skipped_lines })
    }).await
}

#[tauri::command]
async fn update_account(
    app: AppHandle,
    state: AppState<'_>,
    key: Key,
    input: UpdateAccount,
) -> CommandResult<AccountView> {
    let state = Arc::clone(&state);
    blocking(move || {
    let key = AccountKey::from(key);
    let changes = leagueaccounts::account_manager::AccountChanges {
        name: input.name.trim().to_owned(),
        description: input.description.trim().to_owned(),
        locale: normalize_locale(input.locale.as_deref())?,
        skip_profile_update: false,
        password: input.password.map(|password| password.trim().to_owned()).filter(|password| !password.is_empty()),
    };
    let (updated, renamed) = manager(&state)?.update_account(&key, changes)
        .map_err(|error| fail_with("save_failed", error))?;
    let view = account_view(&updated);
    if renamed {
        profile::clear_cache();
        start_refresh(app, Arc::clone(&state), vec![updated], RefreshKind::Partial);
    }
    Ok(view)
    }).await
}

#[tauri::command]
async fn delete_account(state: AppState<'_>, key: Key) -> CommandResult<()> {
    let state = Arc::clone(&state);
    blocking(move || {
    manager(&state)?
        .delete_account(&key.account_id, &key.region)
        .map_err(|error| fail_with("delete_failed", error))?;
    profile::clear_cache();
    Ok(())
    }).await
}

#[tauri::command]
async fn refresh_ranks(app: AppHandle, state: AppState<'_>, force: Option<bool>) -> CommandResult<usize> {
    let state = Arc::clone(&state);
    blocking(move || {
    let accounts = manager(&state)?.accounts.clone();
    if accounts.is_empty() {
        return Err(fail("no_accounts"));
    }
    let count = accounts.len();
    let kind = if force.unwrap_or(false) { RefreshKind::Force } else { RefreshKind::Manual };
    if !start_refresh(app, Arc::clone(&state), accounts, kind) {
        return Err(fail("refresh_running"));
    }
    Ok(count)
    }).await
}

#[tauri::command]
async fn get_settings(app: AppHandle, state: AppState<'_>) -> CommandResult<SettingsView> {
    let state = Arc::clone(&state);
    blocking(move || Ok(settings_view(&app, &state))).await
}

/// Record the interface language the user picked.
///
/// The webview's localStorage already holds it, but that storage is a cache: a
/// rebuilt WebView2 profile loses it, and the welcome dialog then reappeared on
/// launches that were not the first. This is the durable copy.
#[tauri::command]
async fn set_ui_language(state: AppState<'_>, language: String) -> CommandResult<()> {
    let state = Arc::clone(&state);
    blocking(move || {
    // A short ASCII code; the webview rejects anything it has no dictionary for.
    if language.len() > 8 || !language.bytes().all(|byte| byte.is_ascii_alphanumeric()) {
        return Err(fail("invalid_language"));
    }
    let mut settings = state.settings.lock().map_err(|_| fail("storage_locked"))?;
    if settings.ui_language == language {
        return Ok(());
    }
    let mut candidate = settings.clone();
    candidate.ui_language = language;
    candidate.save(state.settings_path.as_ref()).map_err(|error| fail_with("save_failed", error))?;
    *settings = candidate;
    Ok(())
    }).await
}

#[tauri::command]
async fn update_settings(app: AppHandle, state: AppState<'_>, input: SettingsInput) -> CommandResult<SettingsView> {
    let state = Arc::clone(&state);
    blocking(move || {
    let ui_scale = input.ui_scale.clamp(scale::MIN_UI_SCALE, scale::MAX_UI_SCALE);
    let autolaunch = app.autolaunch();
    let previous_autostart = autolaunch.is_enabled().map_err(|error| fail_with("autostart_failed", error))?;
    let mut settings = state.settings.lock().map_err(|_| fail("storage_locked"))?;
    let mut candidate = settings.clone();
    candidate.auto_refresh = input.auto_refresh;
    candidate.interval_minutes = input.interval_minutes.clamp(MIN_INTERVAL_MINUTES, MAX_INTERVAL_MINUTES);
    candidate.start_minimized = input.start_minimized;
    candidate.login_method = input.login_method;
    candidate.launch_game = input.launch_game;
    candidate.ui_scale = ui_scale;
    if previous_autostart != input.launch_at_startup {
        let result = if input.launch_at_startup { autolaunch.enable() } else { autolaunch.disable() };
        result.map_err(|error| fail_with("autostart_failed", error))?;
    }
    if let Err(error) = candidate.save(state.settings_path.as_ref()) {
        if previous_autostart != input.launch_at_startup {
            let rollback = if previous_autostart { autolaunch.enable() } else { autolaunch.disable() };
            rollback.map_err(|rollback| fail_with("autostart_failed", rollback))?;
        }
        return Err(fail_with("save_failed", error));
    }
    let previous_scale = settings.ui_scale;
    *settings = candidate;
    drop(settings);
    if previous_scale != ui_scale {
        if let Some(window) = app.get_webview_window("main") {
            scale::apply(&window, previous_scale, ui_scale);
        }
    }
    let _ = app.emit("schedule", schedule(&state));
    Ok(settings_view(&app, &state))
    }).await
}

fn set_clipboard(text: &str) -> CommandResult<()> {
    arboard::Clipboard::new()
        .and_then(|mut clipboard| leagueaccounts::clipboard::set_private_text(&mut clipboard, text))
        .map_err(|_| {
            logging::record(Event::ClipboardFailed, Reason::Other);
            fail("clipboard")
        })
}

#[tauri::command]
async fn copy_account_id(state: AppState<'_>, key: Key) -> CommandResult<()> {
    let state = Arc::clone(&state);
    blocking(move || {
    let account = find_account(&state, key)?;
    set_clipboard(&account.account_id)?;
    state.clipboard_generation.fetch_add(1, Ordering::SeqCst);
    Ok(())
    }).await
}

#[tauri::command]
async fn copy_password(state: AppState<'_>, key: Key) -> CommandResult<u64> {
    let state = Arc::clone(&state);
    blocking(move || {
    let account = find_account(&state, key)?;
    let password = password_for(&account);
    if password.is_empty() {
        return Err(fail("no_password"));
    }
    set_clipboard(&password)?;
    // Wipe the password later, unless something else was copied meanwhile.
    let generation = state.clipboard_generation.fetch_add(1, Ordering::SeqCst) + 1;
    let shared = Arc::clone(&state);
    thread::spawn(move || {
        thread::sleep(PASSWORD_CLIPBOARD_TTL);
        if shared.clipboard_generation.load(Ordering::SeqCst) != generation {
            return;
        }
        if let Ok(mut clipboard) = arboard::Clipboard::new() {
            if clipboard.get_text().is_ok_and(|text| text == password) {
                let _ = clipboard.clear();
            }
        }
    });
    Ok(PASSWORD_CLIPBOARD_TTL.as_secs())
    }).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
enum LoginResult {
    /// Signed in and confirmed by the Riot Client (game launched if enabled).
    SignedIn,
    /// Credentials typed in explicit previous-window mode.
    Typed,
    /// This account was already signed in (game launched if enabled).
    AlreadySignedIn,
}

/// Sign in with the account. With the Riot method the client is opened (and
/// the game launched when enabled). A different signed-in account is signed out
/// automatically before connecting the selected account. A League ban stops
/// the login before the game launches, unless `launch_banned` is set.
#[tauri::command]
async fn login(
    app: AppHandle,
    state: AppState<'_>,
    key: Key,
    tft: bool,
    close_running: bool,
    launch_banned: bool,
) -> CommandResult<LoginResult> {
    let account = find_account(&state, key)?;
    let guard = state.login.try_start().ok_or_else(|| fail("login_busy"))?;
    let settings = state.settings.lock().map(|s| s.clone()).unwrap_or_default();
    let shared = Arc::clone(&state);
    let account_key = account.key();
    let result = tauri::async_runtime::spawn_blocking(move || {
        // Acquired before queueing; released only after native renderer cleanup.
        let _guard = guard;
        if shared.login.cancel.load(Ordering::SeqCst) {
            return Err(LoginError::Cancelled);
        }
        let password = password_for(&account);
        logging::record(
            Event::LoginStarted,
            if settings.login_method == LoginMethod::Previous {
                Reason::PreviousWindow
            } else {
                Reason::RiotClient
            },
        );
        let mut progress = |step: LoginStep| {
            step.record();
            let _ = app.emit("login-step", step.code());
        };
        let mut on_update = |progress: Option<riot_client::UpdateProgress>| {
            let _ = app.emit("login-update", progress);
        };
        let mut on_ban = |ban: Option<Ban>| {
            remember_ban(&app, &shared, &account_key, ban);
            launch_banned
        };
        if settings.login_method == LoginMethod::Previous {
            progress(LoginStep::Focus);
            progress(LoginStep::Type);
            return if auto_type_credentials(&account.account_id, &password) {
                progress(LoginStep::Done);
                Ok(LoginOutcome::Typed)
            } else {
                Err(LoginError::TypingFailed)
            };
        }
        let game = settings.launch_game.then(|| {
            if tft && riot_client::game_installed(Game::Tft) {
                Game::Tft
            } else {
                Game::League
            }
        });
        let outcome = riot_client::login(
            &account.account_id,
            &password,
            riot_client::LaunchOptions {
                game,
                locale: account.locale.as_deref(),
                close_running,
                // Never modify the system hosts file, including for imported profiles.
                skip_profile_update: false,
            },
            &mut progress,
            &mut on_update,
            &mut on_ban,
            &shared.login.cancel,
        );
        // Bulk-imported accounts usually have no Riot ID. The client now knows
        // it, so record it instead of making the user look it up. Done on its
        // own thread: the lookup can wait up to a minute, and the login (its
        // guard, the overlay) has already succeeded and must not wait on it.
        if outcome.is_ok() && needs_riot_id(&shared, &account_key) {
            let (app, shared, key) = (app.clone(), Arc::clone(&shared), account_key.clone());
            let wait_for_client = game.is_some();
            thread::spawn(move || adopt_riot_id(&app, &shared, &key, wait_for_client));
        }
        outcome
    })
    .await
    .unwrap_or(Err(LoginError::WorkerPanicked));
    riot_client::record_login_result(&result);
    result
        .map(|outcome| match outcome {
            LoginOutcome::SignedIn => LoginResult::SignedIn,
            LoginOutcome::Typed => LoginResult::Typed,
            LoginOutcome::AlreadySignedIn => LoginResult::AlreadySignedIn,
        })
        .map_err(|error| match error {
            // The detail carries the end time (Unix ms), empty when permanent.
            LoginError::Banned(ban) => fail_with(
                error.code(),
                ban.until.map(|until| until.to_string()).unwrap_or_default(),
            ),
            _ => fail(error.code()),
        })
}

/// Keep the suspension Riot reported at sign-in, or clear it when Riot reports
/// none. Typed logins never reach Riot's account information.
fn remember_ban(app: &AppHandle, state: &Shared, key: &AccountKey, ban: Option<Ban>) {
    let Ok(mut manager) = manager(state) else { return };
    let Some(stored) = manager.account_mut(key) else { return };
    if stored.ban == ban {
        return;
    }
    stored.ban = ban;
    let view = account_view(stored);
    // A failed save is logged by the manager; the next save retries it.
    let _ = manager.save_accounts();
    drop(manager);
    let _ = app.emit("account-update", view);
}

/// Wait for the League client's session, record the Riot ID it reports, then
/// refresh that account's rank.
///
/// The client is still starting when the Riot sign-in finishes: it needs a few
/// more seconds before `/lol-summoner/v1/current-summoner` answers. A single
/// immediate read therefore usually found nothing and the account stayed
/// nameless, so this polls for a bounded time.
///
/// Only an empty name is filled: a name the user typed is never replaced, and
/// giving up (no client, unnamed account) leaves the account untouched. The
/// rank refresh rides on that same condition — it only runs when this call
/// actually supplied the ID, because a rank lookup needs a Riot ID and the
/// account that already had one has been refreshable all along.
fn adopt_riot_id(app: &AppHandle, shared: &Arc<Shared>, key: &AccountKey, wait_for_client: bool) {
    if !needs_riot_id(shared, key) {
        return;
    }
    let Some(riot_id) = wait_for_riot_id(
        &shared.login.cancel,
        wait_for_client,
        riot_client::game_client_running,
        || riot_client::signed_in_riot_id_for(&key.account_id),
    ) else { return };
    if shared.login.cancel.load(Ordering::SeqCst) { return; }
    let Ok(mut manager) = manager(shared) else { return };
    if shared.login.cancel.load(Ordering::SeqCst) {
        return;
    }
    let Some(stored) = manager.account_mut(key) else { return };
    // Re-checked against the stored value: an edit may have landed meanwhile.
    if !stored.name.trim().is_empty() {
        return;
    }
    let changes = leagueaccounts::account_manager::AccountChanges {
        name: riot_id,
        description: stored.description.clone(),
        locale: stored.locale.clone(),
        skip_profile_update: false,
        password: None,
    };
    let Ok((account, _)) = manager.update_account(key, changes) else { return };
    let view = account_view(&account);
    drop(manager);
    let _ = app.emit("account-update", view);
    start_refresh(app.clone(), Arc::clone(shared), vec![account], RefreshKind::Partial);
}

fn wait_for_riot_id(
    cancel: &AtomicBool,
    wait_for_client: bool,
    mut client_running: impl FnMut() -> bool,
    mut lookup: impl FnMut() -> Option<String>,
) -> Option<String> {
    let deadline = std::time::Instant::now() + Duration::from_secs(60);
    while std::time::Instant::now() < deadline {
        if cancel.load(Ordering::SeqCst) || (!wait_for_client && !client_running()) { return None; }
        let found = lookup();
        if cancel.load(Ordering::SeqCst) { return None; }
        if found.is_some() { return found; }
        if !wait_for_client { return None; }
        // Each lookup snapshots every process and queries the client's API.
        thread::sleep(Duration::from_millis(500));
    }
    None
}

/// Whether the account still has no Riot ID to fill in.
fn needs_riot_id(state: &Shared, key: &AccountKey) -> bool {
    manager(state)
        .ok()
        .and_then(|manager| {
            manager
                .account(key)
                .map(|account| account.name.trim().is_empty())
        })
        .unwrap_or(false)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GameStatusView {
    client_open: bool,
    in_game: bool,
    /// Whether Riot and any running game client both confirm this account.
    same_account: bool,
}

/// What is open right now, so the UI can warn before switching accounts.
#[tauri::command]
async fn game_status(state: AppState<'_>, key: Key) -> CommandResult<GameStatusView> {
    let account = find_account(&state, key)?;
    let status = tauri::async_runtime::spawn_blocking(riot_client::status)
        .await
        .unwrap_or_default();
    Ok(GameStatusView {
        client_open: status.client_open,
        in_game: status.in_game,
        same_account: status.signed_in_as(&account.account_id),
    })
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct ActiveSession {
    preference_id: Option<String>,
    in_game: bool,
}

/// A username alone cannot distinguish profiles stored under different regions.
/// Never return a username or attach game activity to an unconfirmed profile.
fn active_session_for(status: &riot_client::GameStatus, accounts: &[Account]) -> ActiveSession {
    let mut matches = accounts.iter().filter(|account| status.signed_in_as(&account.account_id));
    let Some(account) = matches.next() else { return ActiveSession::default() };
    if matches.next().is_some() || account.account_id.trim().is_empty() {
        return ActiveSession::default();
    }
    ActiveSession {
        preference_id: Some(leagueaccounts::utils::preference_key(&account.region, &account.account_id)),
        in_game: status.in_game,
    }
}

/// Read the same local status as the switch warning, just once for all profiles.
#[tauri::command]
async fn active_session(state: AppState<'_>) -> CommandResult<ActiveSession> {
    let state = Arc::clone(&state);
    blocking(move || {
        if checking_ui() || state.login.is_exiting() || manager(&state)?.accounts.is_empty() {
            return Ok(ActiveSession::default());
        }
        // Do not hold the account lock during local client I/O.
        let status = riot_client::status();
        let manager = manager(&state)?;
        if manager.load_failed() {
            return Ok(ActiveSession::default());
        }
        Ok(active_session_for(&status, &manager.accounts))
    }).await
}

#[tauri::command]
fn cancel_login(state: AppState<'_>) {
    state.login.request_cancel();
}

/// An explicit JSON transfer is separate from the live database in either
/// installation. Resolve links from the path chosen by the user only.
fn check_transfer_path(path: &std::path::Path) -> std::io::Result<()> {
    let resolved = match path.canonicalize() {
        Ok(existing) => existing,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            let parent = path.parent().ok_or_else(|| std::io::Error::other("missing parent"))?;
            let name = path.file_name().ok_or_else(|| std::io::Error::other("missing file name"))?;
            parent.canonicalize()?.join(name)
        }
        Err(error) => return Err(error),
    };
    let live_folder = resolved.parent().and_then(std::path::Path::file_name)
        .and_then(|s| s.to_str())
        .is_some_and(|s| s.eq_ignore_ascii_case("LeagueAccounts")
            || s.eq_ignore_ascii_case(leagueaccounts::utils::PRIVATE_NAMESPACE));
    let live_name = resolved.file_name().and_then(|s| s.to_str())
        .is_some_and(|s| s.eq_ignore_ascii_case("league_accounts.json") || s.eq_ignore_ascii_case("settings.json"));
    if live_folder && live_name {
        return Err(std::io::Error::new(std::io::ErrorKind::PermissionDenied, "live data file"));
    }
    Ok(())
}

fn write_export(path: &std::path::Path, json: &str) -> std::io::Result<()> {
    use std::io::Write;
    check_transfer_path(path)?;
    let parent = path.parent().ok_or_else(|| std::io::Error::other("missing parent"))?;
    let mut temp = tempfile::NamedTempFile::new_in(parent)?;
    temp.write_all(json.as_bytes())?;
    temp.as_file().sync_all()?;
    temp.persist(path).map_err(|error| error.error)?;
    Ok(())
}

#[tauri::command]
async fn export_data(state: AppState<'_>, title: String) -> CommandResult<Option<String>> {
    let Some(path) = tauri::async_runtime::spawn_blocking(move || {
        rfd::FileDialog::new()
            .set_title(title)
            .set_file_name("LeagueAccounts-V1-profils.json")
            .add_filter("JSON", &["json"])
            .save_file()
    })
    .await
    .map_err(|_| fail("dialog_failed"))?
    else {
        return Ok(None);
    };
    let state = Arc::clone(&state);
    blocking(move || {
    let json = manager(&state)?.export_accounts().map_err(|error| {
        logging::record(Event::ExportFailed, Reason::from_error(error.as_ref()));
        fail_with("export_failed", error)
    })?;
    write_export(&path, &json).map_err(|error| {
        logging::record(Event::ExportFailed, Reason::from_error(&error));
        fail_with("file_write", error)
    })?;
    Ok(Some(path.display().to_string()))
    }).await
}

#[tauri::command]
async fn import_data(state: AppState<'_>, title: String) -> CommandResult<Option<BatchResult>> {
    let Some(path) = tauri::async_runtime::spawn_blocking(move || {
        rfd::FileDialog::new()
            .set_title(title)
            .add_filter("JSON", &["json"])
            .pick_file()
    })
    .await
    .map_err(|_| fail("dialog_failed"))?
    else {
        return Ok(None);
    };
    let state = Arc::clone(&state);
    blocking(move || {
    let json = check_transfer_path(&path).and_then(|()| std::fs::read_to_string(&path)).map_err(|error| {
        logging::record(Event::ImportFailed, Reason::from_error(&error));
        fail_with("file_read", error)
    })?;
    let (added, skipped) = manager(&state)?.import_accounts(&json).map_err(|error| {
        logging::record(Event::ImportFailed, Reason::from_error(error.as_ref()));
        fail_with("import_failed", error)
    })?;
    Ok(Some(BatchResult { added, skipped }))
    }).await
}

/// Open the account's OP.GG page (LoL or TFT) in the default browser.
#[tauri::command]
async fn open_profile(state: AppState<'_>, key: Key, tft: bool) -> CommandResult<()> {
    let state = Arc::clone(&state);
    blocking(move || {
    let account = find_account(&state, key)?;
    if account.name.is_empty() {
        return Err(fail("riot_id_missing"));
    }
    let fetcher = RankFetcher::default();
    let url = if tft {
        fetcher.build_opgg_tft_url(&account.region, &account.name)
    } else {
        fetcher.build_opgg_url(&account.region, &account.name)
    };
    std::process::Command::new("explorer.exe")
        .arg(url)
        .spawn()
        .map(|_| ())
        .map_err(|_| fail("browser"))
    }).await
}

/// Compatibility with the upstream startup view. Panorama has no
/// update worker, release URL handler, installation or restart commands.
#[tauri::command]
fn update_status() -> serde_json::Value {
    serde_json::json!({
        "phase": "idle", "current": env!("CARGO_PKG_VERSION"), "release": null,
        "received": 0, "total": 0, "installable": false, "seq": 0
    })
}

/// Open ABC's Bilibili page, where the zh-cn-home-locale Pengu plugin is
/// published. The URL is fixed here rather than passed in from the UI so the
/// command cannot be repurposed to open an arbitrary link.
#[tauri::command]
async fn open_home_fix_author() -> CommandResult<()> {
    blocking(move || {
    std::process::Command::new("explorer.exe")
        .arg("https://space.bilibili.com/230327779")
        .spawn()
        .map(|_| ())
        .map_err(|_| fail("browser"))
    }).await
}

/// Open Pengu Loader's site, which the zh-cn-home-locale plugin needs. Fixed
/// here for the same reason as the author link above.
#[tauri::command]
async fn open_pengu_loader() -> CommandResult<()> {
    blocking(move || {
    std::process::Command::new("explorer.exe")
        .arg("https://pengu.lol")
        .spawn()
        .map(|_| ())
        .map_err(|_| fail("browser"))
    }).await
}

#[tauri::command]
async fn open_logs_folder() -> CommandResult<()> {
    blocking(move || {
    // Fall back to the default location when file logging failed to start,
    // and recreate the folder if it was deleted while the app was running.
    let directory = logging::directory()
        .or_else(|| app_data_dir().ok().map(|directory| directory.join("logs")))
        .ok_or_else(|| fail("logs_unavailable"))?;
    std::fs::create_dir_all(&directory).map_err(|error| fail_with("logs_unavailable", error))?;
    std::process::Command::new("explorer.exe")
        .arg(directory)
        .spawn()
        .map(|_| ())
        .map_err(|error| {
            logging::record(Event::LogFolderOpenFailed, Reason::from_error(&error));
            fail("logs_folder")
        })
    }).await
}

/// Windows 11 rounds undecorated windows that keep a shadow; the League client's
/// frame is square, so opt out of DWM corner rounding. Earlier Windows ignore it.
fn square_corners(window: &tauri::WebviewWindow) {
    use windows_sys::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND};
    let Ok(hwnd) = window.hwnd() else { return };
    let preference = DWMWCP_DONOTROUND;
    // SAFETY: `hwnd` is this process's live window and the attribute value is a
    // DWM_WINDOW_CORNER_PREFERENCE that outlives the call.
    unsafe {
        DwmSetWindowAttribute(
            hwnd.0,
            DWMWA_WINDOW_CORNER_PREFERENCE as u32,
            (&preference as *const i32).cast(),
            size_of::<i32>() as u32,
        );
    }
}

#[tauri::command]
fn app_ready() -> bool {
    // Nothing to acknowledge in the upstream update journal.
    false
}

/// Windows may minimize the host without hiding its WebView. Propagate that
/// transition, including taskbar minimization, without suspending logins or IPC.
#[cfg(windows)]
fn sync_webview_visibility(window: &tauri::WebviewWindow, minimized: &mut bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;

    let Ok(hidden) = window.is_minimized() else { return };
    if *minimized == hidden { return; }
    let result = window.with_webview(move |webview| {
        // SAFETY: the controller and COM interfaces stay on their owning UI thread.
        unsafe {
            let controller = webview.controller();
            let _ = controller.SetIsVisible(!hidden);
            // Older WebView2 runtimes still benefit from visibility changes.
            let Ok(core) = controller.CoreWebView2() else { return };
            let Ok(memory) = core.cast::<ICoreWebView2_19>() else { return };
            let target = if hidden {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
            } else {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
            };
            let _ = memory.SetMemoryUsageTargetLevel(target);
        }
    });
    if result.is_ok() { *minimized = hidden; }
}

// Local smoke test for the packaged WebView: no accounts, scheduler, UI or Riot.
fn checking_ui() -> bool {
    std::env::args().any(|arg| arg == "--check-ui")
}

#[tauri::command]
fn v1_ui_ready(app: AppHandle) {
    if checking_ui() {
        app.exit(0);
    }
}

fn main() {

    let result = tauri::Builder::default()
        // Must come first. A second launch (shortcut, Start menu, autostart while the
        // app is already open) exits and brings this window back instead of opening
        // another one. Tauri uses our distinct application identifier for the lock.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if args.iter().any(|arg| arg == AUTOSTART_FLAG || arg == "--check-ui") {
                return;
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .app_name(leagueaccounts::utils::PRIVATE_NAMESPACE)
                .args([AUTOSTART_FLAG])
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            bootstrap,
            app_ready,
            v1_ui_ready,
            profile::profile_stats,
            profile::open_dpm,
            list_accounts,
            retry_load_accounts,
            add_account,
            multi_add,
            update_account,
            delete_account,
            refresh_ranks,
            get_settings,
            update_settings,
            set_ui_language,
            copy_account_id,
            copy_password,
            login,
            cancel_login,
            game_status,
            active_session,
            export_data,
            import_data,
            open_profile,
            update_status,
            open_logs_folder,
            open_home_fix_author,
            open_pengu_loader,
        ])
        .setup(move |app| {
    logging::install_panic_hook();
    // A logging failure must not prevent users from opening their accounts.
    let _ = logging::init();

    let login = Arc::new(LoginControl::default());
    let provider: Arc<dyn RankProvider> = Arc::new(RankFetcher::with_shutdown(Arc::clone(&login.shutdown)));
    let mut manager = match AccountManager::new(provider) {
        Ok(manager) => manager,
        Err(_) => {
            logging::record(Event::AppRunFailed, Reason::Storage);
            std::process::exit(1);
        }
    };
    // The manager records failed reads and blocks writes until recovery.
    if !checking_ui() {
        let _ = manager.load_accounts();
    }
    let settings_path = settings_file().ok();
    let settings = Settings::load(settings_path.as_ref());
    let ui_scale = settings.ui_scale;
    let start_minimized = settings.start_minimized && std::env::args().any(|arg| arg == AUTOSTART_FLAG);

    let shared = Arc::new(Shared {
        manager: Mutex::new(manager),
        settings: Mutex::new(settings),
        settings_path,
        clipboard_generation: AtomicU64::new(0),
        login,
    });
            app.manage(Arc::clone(&shared));
            if checking_ui() {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(30));
                    handle.exit(2);
                });
                return Ok(());
            }
            app.handle().plugin(login_control::plugin(Arc::clone(&shared.login)))?;
            if let Some(window) = app.get_webview_window("main") {
                square_corners(&window);
                // The window opens at its configured size, which is 100%.
                scale::apply(&window, 100, ui_scale);
                let _ = window.show();
                if start_minimized {
                    let _ = window.minimize();
                } else {
                    let _ = window.set_focus();
                }
            }
            spawn_scheduler(app.handle().clone(), Arc::clone(&shared));
            decay::spawn_watcher(app.handle().clone(), Arc::clone(&shared));
            Ok(())
        })
        .build(tauri::generate_context!());
    let Ok(app) = result else {
        logging::record(Event::AppRunFailed, Reason::Other);
        // Do not return the raw error to Rust's stderr termination handler.
        std::process::exit(1);
    };
    // The event loop ends the process itself, so code after `run` never executes:
    // the last event is the only place to mark the end of the session.
    #[cfg(windows)]
    let mut minimized = false;
    app.run(move |app, event| {
        #[cfg(windows)]
        if let tauri::RunEvent::WindowEvent {
            label, event: tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Focused(true), ..
        } = &event {
            if label == "main" {
                if let Some(window) = app.get_webview_window(label) {
                    sync_webview_visibility(&window, &mut minimized);
                }
            }
        }
        if let tauri::RunEvent::Exit = event {
            logging::record(Event::SessionEnded, Reason::None);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn active_session_only_returns_the_matching_preference_key_and_game_state() {
        let profiles = [
            Account { account_id: "other".into(), region: "na".into(), ..Account::default() },
            Account { account_id: "example".into(), region: "euw".into(), ..Account::default() },
        ];
        let mut status = riot_client::GameStatus {
            signed_in_user: Some("EXAMPLE".into()),
            ..Default::default()
        };
        let key = leagueaccounts::utils::preference_key("euw", "example");
        assert_eq!(
            serde_json::to_value(active_session_for(&status, &profiles)).unwrap(),
            serde_json::json!({ "preferenceId": key, "inGame": false })
        );
        status.in_game = true;
        status.game_user = Some("Example".into());
        assert_eq!(
            serde_json::to_value(active_session_for(&status, &profiles)).unwrap(),
            serde_json::json!({ "preferenceId": key, "inGame": true })
        );
    }

    #[test]
    fn active_session_rejects_missing_conflicting_or_ambiguous_evidence() {
        let profiles = [
            Account { account_id: "example".into(), region: "euw".into(), ..Account::default() },
            Account { account_id: "EXAMPLE".into(), region: "na".into(), ..Account::default() },
        ];
        let unknown = |status: &riot_client::GameStatus, profiles: &[Account]| {
            assert_eq!(
                serde_json::to_value(active_session_for(status, profiles)).unwrap(),
                serde_json::json!({ "preferenceId": null, "inGame": false })
            );
        };
        let mut status = riot_client::GameStatus::default();
        unknown(&status, &profiles[..1]);
        status.signed_in_user = Some("unknown".into());
        unknown(&status, &profiles[..1]);
        status.signed_in_user = Some("example".into());
        unknown(&status, &profiles);
        status.client_open = true;
        unknown(&status, &profiles[..1]);
        status.in_game = true;
        status.game_user = Some("other".into());
        unknown(&status, &profiles[..1]);
        status.game_user = Some("example".into());
        unknown(&status, &profiles);
    }

    #[test]
    fn private_build_never_offers_an_upstream_binary() {
        let status = update_status();
        assert_eq!(status["phase"], "idle");
        assert_eq!(status["installable"], false);
        assert!(status["release"].is_null());
        assert!(!app_ready());
    }

    #[test]
    fn profile_transfer_never_overwrites_or_imports_live_storage() {
        let dir = tempfile::tempdir().unwrap();
        for folder in ["LeagueAccounts", leagueaccounts::utils::PRIVATE_NAMESPACE] {
            let base = dir.path().join(folder);
            std::fs::create_dir(&base).unwrap();
            for name in ["league_accounts.json", "Settings.JSON"] {
                let path = base.join(name);
                assert!(check_transfer_path(&path).is_err());
                std::fs::write(&path, b"preserve").unwrap();
                assert!(check_transfer_path(&path).is_err());
                assert!(write_export(&path, "[]").is_err());
                assert_eq!(std::fs::read(&path).unwrap(), b"preserve");
            }
            let transfer = base.join("LeagueAccounts-V1-profils.json");
            write_export(&transfer, "[]").unwrap();
            assert_eq!(std::fs::read(&transfer).unwrap(), b"[]");
        }
    }

    #[test]
    fn profile_completion_does_not_wait_without_a_requested_game_or_client() {
        let cancel = AtomicBool::new(false);
        assert_eq!(wait_for_riot_id(&cancel, false, || false, || panic!("no API exists")), None);
    }

    #[test]
    fn profile_completion_rejects_results_after_cancellation() {
        let cancel = AtomicBool::new(false);
        assert_eq!(wait_for_riot_id(&cancel, true, || true, || {
            cancel.store(true, Ordering::SeqCst);
            Some("Player#TAG".into())
        }), None);
        assert_eq!(wait_for_riot_id(&cancel, true, || true, || panic!("cancelled")), None);
    }
}
