use laravel::inertia::{self, Page, props};
use orbital_ingest::{CatalogStore, now_unix_ms};

pub async fn show() -> Page {
    let store = CatalogStore::new("storage/app/orbital");
    let meta = store.read_meta().ok().flatten();
    let object_count = meta.as_ref().map(|m| m.object_count).unwrap_or(0);
    let cache_age_sec = meta
        .as_ref()
        .map(|m| ((now_unix_ms() - m.synced_at_unix_ms) / 1_000).max(0))
        .unwrap_or(0);

    inertia::render(
        "Dashboard",
        props! {
            appName => "ORBITAL // MISSION CONTROL",
            initialObjectCount => object_count,
            initialCacheAgeSec => cache_age_sec,
        },
    )
}
