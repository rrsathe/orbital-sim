use laravel::console::{Console, command};
use orbital_ingest::{CatalogStore, seed_demo_catalog, sync_catalog};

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

/// Seed a ~2,500-object multi-regime synthetic catalog when CelesTrak is unreachable or in cooldown.
#[command("orbital:seed")]
async fn orbital_seed(console: &mut Console) {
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
