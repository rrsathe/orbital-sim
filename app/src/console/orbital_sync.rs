use std::path::PathBuf;

use laravel::console::{Console, command};
use orbital_ingest::{CatalogStore, import_catalog_from_file, seed_demo_catalog, sync_catalog};

/// Sync CelesTrak GP catalog into local postcard+zstd/gzip cache (respects 2-hour TTL).
#[command("orbital:sync")]
async fn orbital_sync(console: &mut Console) {
    let store = CatalogStore::new("storage/app/orbital");
    match sync_catalog(&store, "active", false).await {
        Ok(outcome) => {
            let m = &outcome.meta;
            console.line(format!(
                "Orbital catalog synced (fetched_upstream={}): {} objects [LEO={}, MEO={}, GEO={}, HEO={}] etag={}",
                outcome.fetched_upstream,
                m.object_count,
                m.regime_counts.leo,
                m.regime_counts.meo,
                m.regime_counts.geo,
                m.regime_counts.heo,
                m.etag,
            ));
        }
        Err(err) => {
            console.error(format!("Orbital catalog sync failed: {err}"));
        }
    }
}

/// Seed a ~2,520-object multi-regime synthetic catalog when CelesTrak is unreachable or in cooldown.
#[command("orbital:seed-demo")]
async fn orbital_seed_demo(console: &mut Console) {
    let store = CatalogStore::new("storage/app/orbital");
    match seed_demo_catalog(&store) {
        Ok(m) => {
            console.line(format!(
                "Seeded synthetic orbital catalog: {} objects [LEO={}, MEO={}, GEO={}, HEO={}] etag={}",
                m.object_count,
                m.regime_counts.leo,
                m.regime_counts.meo,
                m.regime_counts.geo,
                m.regime_counts.heo,
                m.etag,
            ));
        }
        Err(err) => {
            console.error(format!("Orbital catalog seed failed: {err}"));
        }
    }
}

/// Alias for `orbital:seed-demo`.
#[command("orbital:seed")]
async fn orbital_seed(console: &mut Console) {
    orbital_seed_demo(console).await;
}

/// Import a manually downloaded CelesTrak GP JSON file into the local cache.
#[command("orbital:import")]
async fn orbital_import(console: &mut Console, path: String) {
    let store = CatalogStore::new("storage/app/orbital");
    match import_catalog_from_file(&store, &PathBuf::from(&path)) {
        Ok(m) => {
            console.line(format!(
                "Imported {} objects from {} [LEO={}, MEO={}, GEO={}, HEO={}]",
                m.object_count,
                path,
                m.regime_counts.leo,
                m.regime_counts.meo,
                m.regime_counts.geo,
                m.regime_counts.heo,
            ));
        }
        Err(err) => {
            console.error(format!("Import failed: {err}"));
        }
    }
}
