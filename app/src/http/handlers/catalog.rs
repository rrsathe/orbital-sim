use laravel::http::StatusCode;
use laravel::prelude::*;
use orbital_ingest::{CatalogMeta, CatalogStore, now_unix_ms, seed_demo_catalog, sync_catalog};
use serde::Serialize;

const STORE_DIR: &str = "storage/app/orbital";

#[derive(Serialize)]
pub struct CatalogMetaResponse {
    #[serde(flatten)]
    pub meta: CatalogMeta,
    pub cache_age_sec: i64,
}

async fn ensure_catalog(store: &CatalogStore) -> Result<CatalogMeta, (StatusCode, String)> {
    if let Ok(Some(meta)) = store.read_meta() {
        if store.gzip_path().exists() && meta.object_count > 0 {
            return Ok(meta);
        }
    }

    match sync_catalog(store, "active", false).await {
        Ok(outcome) => Ok(outcome.meta),
        Err(err) => {
            tracing::warn!(error = %err, "Live CelesTrak sync unavailable; falling back to demo catalog");
            seed_demo_catalog(store).map_err(|seed_err| {
                (
                    StatusCode::SERVICE_UNAVAILABLE,
                    format!("Orbital catalog unavailable: {seed_err}"),
                )
            })
        }
    }
}

pub async fn meta() -> Result<Json<CatalogMetaResponse>, (StatusCode, String)> {
    let store = CatalogStore::new(STORE_DIR);
    let meta = ensure_catalog(&store).await?;
    let age_sec = ((now_unix_ms() - meta.synced_at_unix_ms) / 1_000).max(0);
    Ok(Json(CatalogMetaResponse {
        meta,
        cache_age_sec: age_sec,
    }))
}

pub async fn snapshot() -> Result<Response, (StatusCode, String)> {
    let store = CatalogStore::new(STORE_DIR);
    let meta = ensure_catalog(&store).await?;
    let gz_bytes = store
        .read_gzip_bytes()
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
        .ok_or_else(|| {
            (
                StatusCode::SERVICE_UNAVAILABLE,
                "Snapshot cache file missing".to_string(),
            )
        })?;

    let mut resp = Response::new(gz_bytes);
    let headers = resp.headers_mut();
    headers.insert("content-type", "application/octet-stream".parse().unwrap());
    headers.insert("content-encoding", "gzip".parse().unwrap());
    if let Ok(etag_val) = meta.etag.parse() {
        headers.insert("etag", etag_val);
    }
    if let Ok(epoch_val) = meta.synced_at_unix_ms.to_string().parse() {
        headers.insert("x-catalog-epoch", epoch_val);
    }
    headers.insert(
        "cache-control",
        "public, max-age=300".parse().unwrap(),
    );
    Ok(resp)
}
