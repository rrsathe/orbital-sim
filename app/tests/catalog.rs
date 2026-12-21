use laravel::testing::prelude::*;
use orbital_core::CatalogSnapshot;
use orbital_ingest::{CatalogStore, decode_gzip_snapshot, parse_omm_json};

#[laravel::test]
async fn catalog_endpoints_and_dashboard_smoke(app: Application) {
    app.get("/up").await.assert_ok();

    let records = parse_omm_json(
        r#"[{
            "OBJECT_NAME": "ISS (ZARYA)",
            "OBJECT_ID": "1998-067A",
            "EPOCH": "2026-12-21T00:00:00.000000",
            "MEAN_MOTION": 15.49507896,
            "ECCENTRICITY": 0.0005141,
            "INCLINATION": 51.6416,
            "RA_OF_ASC_NODE": 221.2784,
            "ARG_OF_PERICENTER": 89.1723,
            "MEAN_ANOMALY": 280.4612,
            "EPHEMERIS_TYPE": 0,
            "CLASSIFICATION_TYPE": "U",
            "NORAD_CAT_ID": 25544,
            "ELEMENT_SET_NO": 999,
            "REV_AT_EPOCH": 48000,
            "BSTAR": 0.00012,
            "MEAN_MOTION_DOT": 0.00002,
            "MEAN_MOTION_DDOT": 0.0
        }]"#,
    )
    .expect("valid OMM JSON");

    let snapshot = CatalogSnapshot {
        schema_version: 1,
        generated_unix_ms: 1_797_811_200_000,
        source: "test:fixture".to_string(),
        records,
    };

    let store = CatalogStore::new("storage/app/orbital");
    let existing = store.read_meta().ok().flatten();
    if existing.as_ref().map(|m| m.object_count).unwrap_or(0) <= 1 || !store.gzip_path().exists() {
        let _meta = store
            .write_snapshot_and_meta(&snapshot, "active", 200)
            .expect("write snapshot");
    }

    app.get("/").await.assert_ok();

    let meta_resp = app.get("/api/catalog/meta").await;
    meta_resp.assert_ok();
    let meta_json: serde_json::Value = meta_resp.json();
    assert!(meta_json["object_count"].as_u64().unwrap_or(0) >= 1);

    let snap_resp = app.get("/api/catalog/snapshot").await;
    snap_resp.assert_ok();
    let decoded = decode_gzip_snapshot(&snap_resp.bytes()).expect("decode gzip+postcard");
    assert!(!decoded.records.is_empty());
}
