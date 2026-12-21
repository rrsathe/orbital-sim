use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use flate2::Compression;
use flate2::write::GzEncoder;
use orbital_core::{CatalogSnapshot, OmmRecord, OrbitRegime};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use thiserror::Error;

pub const CELESTRAK_GP_BASE_URL: &str = "https://celestrak.org/NORAD/elements/gp.php";
pub const MIN_SYNC_INTERVAL_MS: i64 = 2 * 60 * 60 * 1_000; // 2 hours
pub const CIRCUIT_BREAKER_COOLDOWN_MS: i64 = 2 * 60 * 60 * 1_000 + 5 * 60 * 1_000; // 2h 05m

#[derive(Debug, Error)]
pub enum IngestError {
    #[error("HTTP error from CelesTrak (status {0}) — circuit breaker tripped")]
    UpstreamCircuitTripped(u16),
    #[error("circuit breaker is open until unix_ms={0}")]
    CircuitOpen(i64),
    #[error("network/transport error: {0}")]
    Transport(#[from] reqwest::Error),
    #[error("JSON parse error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("serialization error: {0}")]
    Postcard(#[from] postcard::Error),
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("invalid CelesTrak URL host (must be celestrak.org)")]
    InvalidHost,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct RegimeCounts {
    pub leo: usize,
    pub meo: usize,
    pub geo: usize,
    pub heo: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CatalogMeta {
    pub object_count: usize,
    pub synced_at_unix_ms: i64,
    pub etag: String,
    pub source: String,
    pub group: String,
    pub regime_counts: RegimeCounts,
    pub circuit_open_until_unix_ms: Option<i64>,
    pub last_http_status: Option<u16>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncOutcome {
    pub meta: CatalogMeta,
    pub fetched_upstream: bool,
}

pub struct CatalogStore {
    dir: PathBuf,
}

impl CatalogStore {
    pub fn new(dir: impl AsRef<Path>) -> Self {
        Self {
            dir: dir.as_ref().to_path_buf(),
        }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn meta_path(&self) -> PathBuf {
        self.dir.join("catalog.meta.json")
    }

    pub fn zst_path(&self) -> PathBuf {
        self.dir.join("catalog.zst")
    }

    pub fn gzip_path(&self) -> PathBuf {
        self.dir.join("catalog.postcard.gz")
    }

    pub fn read_meta(&self) -> Result<Option<CatalogMeta>, IngestError> {
        let path = self.meta_path();
        if !path.exists() {
            return Ok(None);
        }
        let raw = fs::read_to_string(path)?;
        let meta: CatalogMeta = serde_json::from_str(&raw)?;
        Ok(Some(meta))
    }

    pub fn read_gzip_bytes(&self) -> Result<Option<Vec<u8>>, IngestError> {
        let path = self.gzip_path();
        if !path.exists() {
            return Ok(None);
        }
        Ok(Some(fs::read(path)?))
    }

    pub fn write_meta(&self, meta: &CatalogMeta) -> Result<(), IngestError> {
        fs::create_dir_all(&self.dir)?;
        let tmp = self.dir.join("catalog.meta.json.tmp");
        let json = serde_json::to_string_pretty(meta)?;
        fs::write(&tmp, json)?;
        fs::rename(tmp, self.meta_path())?;
        Ok(())
    }

    pub fn write_snapshot_and_meta(
        &self,
        snapshot: &CatalogSnapshot,
        group: &str,
        http_status: u16,
    ) -> Result<CatalogMeta, IngestError> {
        fs::create_dir_all(&self.dir)?;
        let postcard_bytes = postcard::to_stdvec(snapshot)?;

        let mut hasher = Sha256::new();
        hasher.update(&postcard_bytes);
        let etag = format!("\"{}\"", hex::encode(&hasher.finalize()[..16]));

        // 1. Write zstd-compressed archival snapshot
        let zst_bytes = zstd::encode_all(postcard_bytes.as_slice(), 3)?;
        let zst_tmp = self.dir.join("catalog.zst.tmp");
        fs::write(&zst_tmp, &zst_bytes)?;
        fs::rename(zst_tmp, self.zst_path())?;

        // 2. Write gzip-compressed snapshot for browser Content-Encoding: gzip
        let mut gz = GzEncoder::new(Vec::new(), Compression::new(6));
        gz.write_all(&postcard_bytes)?;
        let gz_bytes = gz.finish()?;
        let gz_tmp = self.dir.join("catalog.postcard.gz.tmp");
        fs::write(&gz_tmp, &gz_bytes)?;
        fs::rename(gz_tmp, self.gzip_path())?;

        let mut counts = RegimeCounts::default();
        for rec in &snapshot.records {
            match rec.regime {
                OrbitRegime::Leo => counts.leo += 1,
                OrbitRegime::Meo => counts.meo += 1,
                OrbitRegime::Geo => counts.geo += 1,
                OrbitRegime::Heo => counts.heo += 1,
            }
        }

        let meta = CatalogMeta {
            object_count: snapshot.records.len(),
            synced_at_unix_ms: snapshot.generated_unix_ms,
            etag,
            source: snapshot.source.clone(),
            group: group.to_string(),
            regime_counts: counts,
            circuit_open_until_unix_ms: None,
            last_http_status: Some(http_status),
        };
        self.write_meta(&meta)?;
        Ok(meta)
    }
}

pub fn parse_omm_json(json: &str) -> Result<Vec<OmmRecord>, IngestError> {
    let elements: Vec<sgp4::Elements> = serde_json::from_str(json)?;
    Ok(deduplicate_elements(elements))
}

pub fn decode_gzip_snapshot(gz_bytes: &[u8]) -> Result<CatalogSnapshot, IngestError> {
    use std::io::Read;
    let mut decoder = flate2::read::GzDecoder::new(gz_bytes);
    let mut postcard_bytes = Vec::new();
    decoder.read_to_end(&mut postcard_bytes)?;
    Ok(postcard::from_bytes(&postcard_bytes)?)
}

pub fn now_unix_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Deduplicates `sgp4::Elements` by `norad_id`, keeping the latest epoch `datetime`.
pub fn deduplicate_elements(elements: Vec<sgp4::Elements>) -> Vec<OmmRecord> {
    let mut best: HashMap<u64, sgp4::Elements> = HashMap::with_capacity(elements.len());
    for el in elements {
        best.entry(el.norad_id)
            .and_modify(|existing| {
                if el.datetime > existing.datetime {
                    *existing = el.clone();
                }
            })
            .or_insert(el);
    }

    let mut records: Vec<OmmRecord> = best.into_values().map(OmmRecord::from_sgp4_elements).collect();
    records.sort_unstable_by_key(|r| r.norad_id);
    records
}

pub fn build_celestrak_url(group: &str) -> Result<String, IngestError> {
    let clean_group: String = group
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    let url = format!("{CELESTRAK_GP_BASE_URL}?GROUP={clean_group}&FORMAT=json");
    if !url.starts_with("https://celestrak.org/") {
        return Err(IngestError::InvalidHost);
    }
    Ok(url)
}

/// Determines whether an upstream fetch is permitted given the current time,
/// existing metadata, 2-hour minimum TTL, and circuit-breaker state.
pub fn should_fetch_upstream(
    now_ms: i64,
    existing: Option<&CatalogMeta>,
    force: bool,
) -> Result<bool, IngestError> {
    let Some(meta) = existing else {
        return Ok(true);
    };

    if let Some(open_until) = meta.circuit_open_until_unix_ms {
        if now_ms < open_until {
            return Err(IngestError::CircuitOpen(open_until));
        }
    }

    if !force && (now_ms - meta.synced_at_unix_ms) < MIN_SYNC_INTERVAL_MS {
        return Ok(false);
    }

    Ok(true)
}

/// Synchronizes CelesTrak GP JSON into `store` while enforcing:
/// - Strict `celestrak.org` host (never `.com`)
/// - 2-hour minimum cache TTL
/// - Zero-retry circuit breaker on HTTP `403`, `429`, or `301`
pub async fn sync_catalog(
    store: &CatalogStore,
    group: &str,
    force: bool,
) -> Result<SyncOutcome, IngestError> {
    let now_ms = now_unix_ms();
    let existing = store.read_meta()?;

    match should_fetch_upstream(now_ms, existing.as_ref(), force) {
        Ok(false) => {
            return Ok(SyncOutcome {
                meta: existing.expect("existing meta present when should_fetch=false"),
                fetched_upstream: false,
            });
        }
        Err(IngestError::CircuitOpen(until)) => {
            tracing::warn!(until_unix_ms = until, "CelesTrak circuit breaker is open; serving cache");
            if let Some(meta) = existing {
                if store.gzip_path().exists() {
                    return Ok(SyncOutcome {
                        meta,
                        fetched_upstream: false,
                    });
                }
            }
            return Err(IngestError::CircuitOpen(until));
        }
        Err(e) => return Err(e),
        Ok(true) => {}
    }

    let url = build_celestrak_url(group)?;
    let client = reqwest::Client::builder()
        .local_address(std::net::IpAddr::V4(std::net::Ipv4Addr::UNSPECIFIED))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("OrbitalSim/0.1")
        .timeout(std::time::Duration::from_secs(60))
        .build()?;

    let resp = client
        .get(&url)
        .header(reqwest::header::ACCEPT, "application/json")
        .send()
        .await?;
    let status = resp.status().as_u16();

    // Zero-retry circuit breaker on 403, 429, 301, or any non-200 response
    if status != 200 {
        let open_until = now_ms + CIRCUIT_BREAKER_COOLDOWN_MS;
        let mut updated_meta = existing.unwrap_or(CatalogMeta {
            object_count: 0,
            synced_at_unix_ms: 0,
            etag: String::new(),
            source: "celestrak".to_string(),
            group: group.to_string(),
            regime_counts: RegimeCounts::default(),
            circuit_open_until_unix_ms: Some(open_until),
            last_http_status: Some(status),
        });
        updated_meta.circuit_open_until_unix_ms = Some(open_until);
        updated_meta.last_http_status = Some(status);
        let _ = store.write_meta(&updated_meta);

        tracing::warn!(status, open_until, "CelesTrak returned non-200; circuit breaker tripped");
        if store.gzip_path().exists() && updated_meta.object_count > 0 {
            return Ok(SyncOutcome {
                meta: updated_meta,
                fetched_upstream: false,
            });
        }
        return Err(IngestError::UpstreamCircuitTripped(status));
    }

    let elements: Vec<sgp4::Elements> = resp.json().await?;
    let records = deduplicate_elements(elements);
    let snapshot = CatalogSnapshot {
        schema_version: 1,
        generated_unix_ms: now_ms,
        source: format!("celestrak:{group}"),
        records,
    };

    let meta = store.write_snapshot_and_meta(&snapshot, group, status)?;
    Ok(SyncOutcome {
        meta,
        fetched_upstream: true,
    })
}

/// Generates a physically valid ~2,500-object multi-regime catalog (LEO, MEO, GEO, HEO)
/// for local visualization and 60 FPS testing when upstream CelesTrak is unreachable or in cooldown.
pub fn seed_demo_catalog(store: &CatalogStore) -> Result<CatalogMeta, IngestError> {
    use orbital_core::unix_ms_to_jd;

    let now_ms = now_unix_ms();
    let epoch_jd = unix_ms_to_jd(now_ms as f64);
    let mut records = Vec::with_capacity(2_520);
    let mut next_id = 90_001_u32;

    let mut push_sat = |norad_id: u32,
                        name: String,
                        object_id: String,
                        mean_motion: f64,
                        eccentricity: f64,
                        inclination_deg: f64,
                        raan_deg: f64,
                        arg_pericenter_deg: f64,
                        mean_anomaly_deg: f64,
                        bstar: f64| {
        let regime = OrbitRegime::classify(mean_motion, eccentricity, inclination_deg);
        records.push(OmmRecord {
            norad_id,
            name,
            object_id,
            epoch_jd,
            epoch_unix_ms: now_ms as f64,
            mean_motion,
            eccentricity,
            inclination_deg,
            raan_deg,
            arg_pericenter_deg,
            mean_anomaly_deg,
            bstar,
            mean_motion_dot: 1.0e-5,
            mean_motion_ddot: 0.0,
            rev_at_epoch: 1000,
            element_set_no: 1,
            regime,
        });
    };

    // Flagship LEO Stations
    push_sat(25544, "ISS (ZARYA)".into(), "1998-067A".into(), 15.495, 0.0005, 51.64, 42.0, 88.0, 12.0, 0.00012);
    push_sat(48274, "CSS (TIANHE)".into(), "2021-035A".into(), 15.612, 0.0004, 41.47, 130.0, 210.0, 45.0, 0.00014);
    push_sat(20580, "HST (HUBBLE)".into(), "1990-037B".into(), 15.145, 0.0003, 28.47, 215.0, 15.0, 90.0, 0.00008);

    // 1,800 LEO Constellation, Weather & Debris Shells (72 planes x 25 sats)
    for plane in 0..72 {
        let raan = (plane as f64) * 5.0;
        let inc = if plane % 3 == 0 { 97.6 } else { 53.0 };
        let mm = if plane % 3 == 0 { 14.85 } else { 15.12 };
        for slot in 0..25 {
            let ma = ((slot as f64) * 14.4 + (plane as f64) * 2.5).rem_euclid(360.0);
            let name = if plane % 12 == 0 && slot < 4 {
                format!("NOAA-{} WEATHER", 15 + (plane / 12) * 2 + slot)
            } else if plane % 6 == 1 && slot < 5 {
                format!("COSMOS-2251 DEB-{plane:02}{slot:02}")
            } else if plane % 9 == 2 && slot < 3 {
                format!("FENGYUN-1C DEB-{plane:02}{slot:02}")
            } else {
                format!("STARLINK-{next_id}")
            };
            push_sat(
                next_id,
                name,
                format!("2026-{:03}A", (plane % 99) + 1),
                mm,
                0.0008,
                inc,
                raan,
                (slot as f64) * 7.0,
                ma,
                0.0001,
            );
            next_id += 1;
        }
    }

    // 300 MEO GNSS / Navigation Shells (6 planes x 50 sats)
    for plane in 0..6 {
        let raan = (plane as f64) * 60.0;
        for slot in 0..50 {
            let ma = ((slot as f64) * 7.2 + (plane as f64) * 15.0).rem_euclid(360.0);
            let name = if plane % 2 == 0 {
                format!("GPS BIIR-{:02} (PRN-{:02})", plane * 50 + slot + 1, (slot % 32) + 1)
            } else {
                format!("GALILEO-{:02}", plane * 50 + slot + 1)
            };
            push_sat(
                next_id,
                name,
                format!("2025-{:03}B", plane + 10),
                2.0056,
                0.004,
                55.0,
                raan,
                30.0,
                ma,
                0.0,
            );
            next_id += 1;
        }
    }

    // 300 GEO Belt Satellites (Commercial + GOES Weather)
    for slot in 0..300 {
        let raan = (slot as f64) * 1.2;
        let name = if slot % 20 == 0 {
            format!("GOES-{} WEATHER", 16 + (slot / 20))
        } else if slot % 2 == 0 {
            format!("INTELSAT-{slot:03}")
        } else {
            format!("SES-{slot:03}")
        };
        push_sat(
            next_id,
            name,
            format!("2024-{:03}C", (slot % 50) + 1),
            1.0027,
            0.0003,
            0.08 + ((slot % 5) as f64) * 0.4,
            raan,
            0.0,
            (slot as f64 * 3.7).rem_euclid(360.0),
            0.0,
        );
        next_id += 1;
    }

    // 117 HEO / Molniya & GTO Orbits
    for slot in 0..117 {
        let raan = (slot as f64 * 3.07).rem_euclid(360.0);
        let inc = if slot % 2 == 0 { 63.4 } else { 26.5 };
        push_sat(
            next_id,
            format!("MOLNIYA-3-{slot:03}"),
            format!("2023-{:03}D", (slot % 40) + 1),
            2.006,
            0.68,
            inc,
            raan,
            270.0,
            (slot as f64 * 11.3).rem_euclid(360.0),
            0.00005,
        );
        next_id += 1;
    }

    let snapshot = CatalogSnapshot {
        schema_version: 1,
        generated_unix_ms: now_ms,
        source: "demo:synthetic".to_string(),
        records,
    };

    store.write_snapshot_and_meta(&snapshot, "demo", 200)
}

/// Imports a manually downloaded CelesTrak GP JSON file into `store`.
pub fn import_catalog_from_file(store: &CatalogStore, path: &Path) -> Result<CatalogMeta, IngestError> {
    let raw = fs::read_to_string(path)?;
    let records = parse_omm_json(&raw)?;
    let snapshot = CatalogSnapshot {
        schema_version: 1,
        generated_unix_ms: now_unix_ms(),
        source: "celestrak:imported".to_string(),
        records,
    };
    store.write_snapshot_and_meta(&snapshot, "imported", 200)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_elements(norad_id: u64, epoch_str: &str) -> sgp4::Elements {
        let json = format!(
            r#"{{
                "OBJECT_NAME": "SAT-{norad_id}",
                "OBJECT_ID": "2024-001A",
                "EPOCH": "{epoch_str}",
                "MEAN_MOTION": 15.49,
                "ECCENTRICITY": 0.0005,
                "INCLINATION": 51.64,
                "RA_OF_ASC_NODE": 120.0,
                "ARG_OF_PERICENTER": 45.0,
                "MEAN_ANOMALY": 10.0,
                "EPHEMERIS_TYPE": 0,
                "CLASSIFICATION_TYPE": "U",
                "NORAD_CAT_ID": {norad_id},
                "ELEMENT_SET_NO": 1,
                "REV_AT_EPOCH": 100,
                "BSTAR": 0.0001,
                "MEAN_MOTION_DOT": 0.0,
                "MEAN_MOTION_DDOT": 0.0
            }}"#
        );
        serde_json::from_str(&json).expect("valid OMM JSON")
    }

    #[test]
    fn deduplicate_keeps_latest_epoch() {
        let older = sample_elements(25544, "2026-12-20T00:00:00.000000");
        let newer = sample_elements(25544, "2026-12-21T06:00:00.000000");
        let other = sample_elements(48274, "2026-12-21T01:00:00.000000");

        let deduped = deduplicate_elements(vec![older, newer, other]);
        assert_eq!(deduped.len(), 2);
        assert_eq!(deduped[0].norad_id, 25544);
        let expected_ms = sgp4::chrono::NaiveDate::from_ymd_opt(2026, 12, 21)
            .unwrap()
            .and_hms_opt(6, 0, 0)
            .unwrap()
            .and_utc()
            .timestamp_millis() as f64;
        assert_eq!(deduped[0].epoch_unix_ms, expected_ms);
    }

    #[test]
    fn ttl_and_circuit_breaker_guards() {
        let meta = CatalogMeta {
            object_count: 100,
            synced_at_unix_ms: 1_000_000,
            etag: "\"abc\"".into(),
            source: "celestrak:active".into(),
            group: "active".into(),
            regime_counts: RegimeCounts::default(),
            circuit_open_until_unix_ms: None,
            last_http_status: Some(200),
        };

        // Within 2h TTL -> skip upstream
        assert!(!should_fetch_upstream(1_000_000 + 60_000, Some(&meta), false).unwrap());
        // Force bypasses TTL when circuit is closed
        assert!(should_fetch_upstream(1_000_000 + 60_000, Some(&meta), true).unwrap());
        // Past 2h TTL -> fetch
        assert!(should_fetch_upstream(1_000_000 + MIN_SYNC_INTERVAL_MS + 1, Some(&meta), false).unwrap());

        // Open circuit blocks even force=true
        let mut tripped = meta.clone();
        tripped.circuit_open_until_unix_ms = Some(5_000_000);
        assert!(matches!(
            should_fetch_upstream(4_000_000, Some(&tripped), true),
            Err(IngestError::CircuitOpen(5_000_000))
        ));
    }

    #[test]
    fn demo_catalog_propagates_all_regimes_valid() {
        let dir = std::env::temp_dir().join("orbital_sim_demo_test");
        let _ = fs::remove_dir_all(&dir);
        let store = CatalogStore::new(&dir);
        let meta = seed_demo_catalog(&store).expect("seed demo catalog");
        assert_eq!(meta.object_count, 2520);

        let gz_bytes = store.read_gzip_bytes().unwrap().unwrap();
        let snapshot = decode_gzip_snapshot(&gz_bytes).expect("decode demo snapshot");
        let prepared: Vec<orbital_core::PreparedSatellite> = snapshot
            .records
            .iter()
            .map(|r| orbital_core::PreparedSatellite::from_record(r).expect("valid SGP4 constants"))
            .collect();

        let mut positions = vec![0.0_f32; prepared.len() * 3];
        let mut flags = vec![0_u8; prepared.len()];
        let valid = orbital_core::propagate_batch(
            &prepared,
            now_unix_ms() as f64,
            &mut positions,
            &mut flags,
        );
        assert_eq!(valid, 2520);
        for i in 0..prepared.len() {
            let x = positions[i * 3];
            let y = positions[i * 3 + 1];
            let z = positions[i * 3 + 2];
            let r = (x * x + y * y + z * z).sqrt();
            assert!(r > 1.01, "sat {i} radius {r} <= 1.01 Earth radii");
            assert_ne!(flags[i] & orbital_core::FLAG_VALID, 0);
        }
        let _ = fs::remove_dir_all(&dir);
    }
}
