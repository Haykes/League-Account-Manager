//! Optional network check. Only the supplied public Riot ID and region go to OP.GG.
use leagueaccounts::rank_fetcher::profile::{read, read_with_options, PublicId};

fn main() -> Result<(), &'static str> {
    const USAGE: &str = "Usage: public_profile <region> \"<name>#<tag>\" [--json]";
    let args: Vec<_> = std::env::args().skip(1).collect();
    let (region, riot_id, json) = match args.as_slice() {
        [region, riot_id] => (region, riot_id, false),
        [region, riot_id, flag] if flag == "--json" => (region, riot_id, true),
        _ => return Err(USAGE),
    };
    let id = PublicId::new(riot_id, region)?;
    let summary = serde_json::to_value(read(&id)?).map_err(|_| "serialization")?;
    let value =
        serde_json::to_value(read_with_options(&id, false, true)?).map_err(|_| "serialization")?;
    assert_eq!(summary["fetchedAt"], value["fetchedAt"]);
    assert!(summary.get("championIcons").is_none());
    if !value["iconId"].is_number()
        || !value["icon"]
            .as_str()
            .is_some_and(|s| s.starts_with("data:image/"))
    {
        return Err("profile_icon_missing");
    }
    // Let local renderer checks validate the same serialized bytes as the app.
    if json {
        println!("{value}");
        return Ok(());
    }
    println!(
        "OP.GG public profile OK. Record = {}, avatar = {}, flex = {}, matches = {}, champions = {}, portraits = {}",
        value["wins"].is_number() && value["losses"].is_number(),
        value["icon"].is_string(),
        value["flex"].is_object(),
        value["matches"].as_array().map_or(0, Vec::len),
        value["champions"].as_array().map_or(0, Vec::len),
        value["championIcons"].as_object().map_or(0, |icons| icons.len())
    );
    Ok(())
}
