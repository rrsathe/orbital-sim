use orbital_core::{
    CatalogSnapshot, OmmRecord, PreparedSatellite, ecef_km_to_scene_f32, ecef_to_geodetic_wgs84,
    gmst_rad_from_jd, is_in_earth_shadow, propagate_batch, subsolar_geodetic, subsolar_scene_dir,
    subsolar_unit_ecef, teme_to_ecef, teme_vel_to_ecef, unix_ms_to_jd,
};
use serde::Serialize;
use wasm_bindgen::prelude::*;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SatelliteTelemetry {
    pub index: u32,
    pub norad_id: u32,
    pub name: String,
    pub object_id: String,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub alt_km: f64,
    pub speed_kms: f64,
    pub inclination_deg: f64,
    pub period_min: f64,
    pub eccentricity: f64,
    pub raan_deg: f64,
    pub arg_pericenter_deg: f64,
    pub mean_anomaly_deg: f64,
    pub mean_motion: f64,
    pub bstar: f64,
    pub epoch_unix_ms: f64,
    pub is_eclipsed: bool,
    pub scene_pos: [f32; 3],
    pub regime: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub index: u32,
    pub norad_id: u32,
    pub name: String,
    pub object_id: String,
    pub regime: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchWindowResponse {
    pub total: u32,
    pub hits: Vec<SearchHit>,
}

fn matches_constellation(rec: &OmmRecord, constellation: &str) -> bool {
    let c = constellation.trim().to_ascii_uppercase();
    if c.is_empty() || c == "ALL" {
        return true;
    }
    let name = rec.name.to_ascii_uppercase();
    match c.as_str() {
        "STATIONS" => {
            name.contains("ISS")
                || name.contains("ZARYA")
                || name.contains("TIANHE")
                || name.contains("CSS")
                || name.contains("HST")
                || name.contains("HUBBLE")
        }
        "STARLINK" => name.contains("STARLINK"),
        "GNSS" => {
            name.contains("GPS")
                || name.contains("GALILEO")
                || name.contains("GLONASS")
                || name.contains("BEIDOU")
                || rec.regime.as_str() == "MEO"
        }
        "WEATHER" => {
            name.contains("NOAA")
                || name.contains("GOES")
                || name.contains("METEOR")
                || name.contains("METOP")
                || name.contains("HIMAWARI")
        }
        "DEBRIS" => name.contains("DEB") || name.contains("R/B") || name.contains("COSMOS-2251") || name.contains("FENGYUN"),
        _ => name.contains(&c),
    }
}

#[wasm_bindgen]
pub struct OrbitalEngine {
    records: Vec<OmmRecord>,
    prepared: Vec<PreparedSatellite>,
    generated_unix_ms: f64,
}

#[wasm_bindgen]
impl OrbitalEngine {
    #[wasm_bindgen(constructor)]
    pub fn from_snapshot_bytes(bytes: &[u8]) -> Result<OrbitalEngine, JsValue> {
        let snapshot: CatalogSnapshot = postcard::from_bytes(bytes)
            .map_err(|e| JsValue::from_str(&format!("Failed to decode postcard snapshot: {e}")))?;

        let mut records = Vec::with_capacity(snapshot.records.len());
        let mut prepared = Vec::with_capacity(snapshot.records.len());

        for rec in snapshot.records {
            if let Ok(sat) = PreparedSatellite::from_record(&rec) {
                prepared.push(sat);
                records.push(rec);
            }
        }

        Ok(OrbitalEngine {
            records,
            prepared,
            generated_unix_ms: snapshot.generated_unix_ms as f64,
        })
    }

    pub fn count(&self) -> u32 {
        self.prepared.len() as u32
    }

    pub fn generated_unix_ms(&self) -> f64 {
        self.generated_unix_ms
    }

    pub fn propagate_into(
        &self,
        unix_ms: f64,
        out_positions: &mut [f32],
        out_flags: &mut [u8],
    ) -> u32 {
        propagate_batch(&self.prepared, unix_ms, out_positions, out_flags)
    }

    pub fn subsolar_scene_dir(&self, unix_ms: f64) -> Vec<f32> {
        let jd = unix_ms_to_jd(unix_ms);
        subsolar_scene_dir(jd).to_vec()
    }

    pub fn subsolar_geodetic(&self, unix_ms: f64) -> Vec<f32> {
        let jd = unix_ms_to_jd(unix_ms);
        let (lat, lon) = subsolar_geodetic(jd);
        vec![lat as f32, lon as f32]
    }

    pub fn satellite_telemetry(&self, index: u32, unix_ms: f64) -> Result<JsValue, JsValue> {
        let idx = index as usize;
        let rec = self
            .records
            .get(idx)
            .ok_or_else(|| JsValue::from_str("Satellite index out of bounds"))?;
        let sat = &self.prepared[idx];

        let sv = sat
            .propagate_unix_ms(unix_ms)
            .map_err(|e| JsValue::from_str(&format!("{e}")))?;

        let jd = unix_ms_to_jd(unix_ms);
        let gmst = gmst_rad_from_jd(jd);
        let ecef_pos = teme_to_ecef(sv.pos_teme_km, gmst);
        let ecef_vel = teme_vel_to_ecef(sv.pos_teme_km, sv.vel_teme_kms, gmst);
        let geo = ecef_to_geodetic_wgs84(ecef_pos);
        let sun_ecef = subsolar_unit_ecef(jd);
        let is_eclipsed = is_in_earth_shadow(ecef_pos, sun_ecef);
        let scene_pos = ecef_km_to_scene_f32(ecef_pos);
        let speed_kms = (ecef_vel[0] * ecef_vel[0]
            + ecef_vel[1] * ecef_vel[1]
            + ecef_vel[2] * ecef_vel[2])
            .sqrt();

        let telemetry = SatelliteTelemetry {
            index,
            norad_id: rec.norad_id,
            name: rec.name.clone(),
            object_id: rec.object_id.clone(),
            lat_deg: geo.lat_deg,
            lon_deg: geo.lon_deg,
            alt_km: geo.alt_km,
            speed_kms,
            inclination_deg: rec.inclination_deg,
            period_min: rec.period_minutes(),
            eccentricity: rec.eccentricity,
            raan_deg: rec.raan_deg,
            arg_pericenter_deg: rec.arg_pericenter_deg,
            mean_anomaly_deg: rec.mean_anomaly_deg,
            mean_motion: rec.mean_motion,
            bstar: rec.bstar,
            epoch_unix_ms: rec.epoch_unix_ms,
            is_eclipsed,
            scene_pos,
            regime: rec.regime.as_str().to_string(),
        };

        serde_wasm_bindgen::to_value(&telemetry)
            .map_err(|e| JsValue::from_str(&format!("Serialization error: {e}")))
    }

    pub fn predict_orbit_path(&self, index: u32, unix_ms: f64, samples: u32) -> Vec<f32> {
        self.predict_orbit_arc(index, unix_ms, 0.0, 1.0, samples)
    }

    /// Compute orbital arc from `unix_ms + start_fraction * T` to `unix_ms + end_fraction * T`
    /// in Earth-fixed normalized Three.js Y-up coordinates.
    pub fn predict_orbit_arc(
        &self,
        index: u32,
        unix_ms: f64,
        start_fraction: f64,
        end_fraction: f64,
        samples: u32,
    ) -> Vec<f32> {
        let idx = index as usize;
        let Some(rec) = self.records.get(idx) else {
            return Vec::new();
        };
        let sat = &self.prepared[idx];
        let period_ms = rec.period_minutes().clamp(30.0, 2_000.0) * 60_000.0;
        let steps = samples.max(16) as usize;
        let mut out = Vec::with_capacity((steps + 1) * 3);

        for s in 0..=steps {
            let frac = start_fraction + (s as f64 / steps as f64) * (end_fraction - start_fraction);
            let t_ms = unix_ms + frac * period_ms;
            if let Ok(sv) = sat.propagate_unix_ms(t_ms) {
                let jd = unix_ms_to_jd(t_ms);
                let gmst = gmst_rad_from_jd(jd);
                let ecef = teme_to_ecef(sv.pos_teme_km, gmst);
                let scene = ecef_km_to_scene_f32(ecef);
                if scene[0].is_finite() && scene[1].is_finite() && scene[2].is_finite() {
                    out.extend_from_slice(&scene);
                }
            }
        }
        out
    }

    /// Compute flat `[lat0, lon0, lat1, lon1, ...]` geodetic ground track over 1 orbital period.
    pub fn predict_ground_track(&self, index: u32, unix_ms: f64, samples: u32) -> Vec<f32> {
        let idx = index as usize;
        let Some(rec) = self.records.get(idx) else {
            return Vec::new();
        };
        let sat = &self.prepared[idx];
        let period_ms = rec.period_minutes().clamp(30.0, 2_000.0) * 60_000.0;
        let steps = samples.max(16) as usize;
        let mut out = Vec::with_capacity((steps + 1) * 2);

        for s in 0..=steps {
            let t_ms = unix_ms + (s as f64 / steps as f64) * period_ms;
            if let Ok(sv) = sat.propagate_unix_ms(t_ms) {
                let jd = unix_ms_to_jd(t_ms);
                let gmst = gmst_rad_from_jd(jd);
                let ecef = teme_to_ecef(sv.pos_teme_km, gmst);
                let geo = ecef_to_geodetic_wgs84(ecef);
                if geo.lat_deg.is_finite() && geo.lon_deg.is_finite() {
                    out.push(geo.lat_deg as f32);
                    out.push(geo.lon_deg as f32);
                }
            }
        }
        out
    }

    pub fn search_catalog(
        &self,
        query: &str,
        regime_mask: u8,
        limit: u32,
    ) -> Result<JsValue, JsValue> {
        let res = self.search_catalog_window_inner(query, regime_mask, "ALL", 0, limit);
        serde_wasm_bindgen::to_value(&res.hits)
            .map_err(|e| JsValue::from_str(&format!("Search serialization error: {e}")))
    }

    pub fn search_catalog_window(
        &self,
        query: &str,
        regime_mask: u8,
        constellation: &str,
        offset: u32,
        limit: u32,
    ) -> Result<JsValue, JsValue> {
        let res = self.search_catalog_window_inner(query, regime_mask, constellation, offset, limit);
        serde_wasm_bindgen::to_value(&res)
            .map_err(|e| JsValue::from_str(&format!("Search window error: {e}")))
    }

    fn search_catalog_window_inner(
        &self,
        query: &str,
        regime_mask: u8,
        constellation: &str,
        offset: u32,
        limit: u32,
    ) -> SearchWindowResponse {
        let q = query.trim().to_ascii_uppercase();
        let max_hits = limit.clamp(1, 200) as usize;
        let skip = offset as usize;
        let mut total = 0usize;
        let mut hits = Vec::with_capacity(max_hits);

        for (idx, rec) in self.records.iter().enumerate() {
            let bit = 1u8 << rec.regime.as_u8();
            if (regime_mask & bit) == 0 {
                continue;
            }
            if !matches_constellation(rec, constellation) {
                continue;
            }
            let matches = if q.is_empty() {
                true
            } else {
                rec.name.to_ascii_uppercase().contains(&q)
                    || rec.norad_id.to_string().contains(&q)
                    || rec.object_id.to_ascii_uppercase().contains(&q)
            };

            if matches {
                if total >= skip && hits.len() < max_hits {
                    hits.push(SearchHit {
                        index: idx as u32,
                        norad_id: rec.norad_id,
                        name: rec.name.clone(),
                        object_id: rec.object_id.clone(),
                        regime: rec.regime.as_str().to_string(),
                    });
                }
                total += 1;
            }
        }

        SearchWindowResponse {
            total: total as u32,
            hits,
        }
    }

    /// Returns up to 4 notable targets spanning different orbital regimes for quick jump-in.
    pub fn featured_targets(&self) -> Result<JsValue, JsValue> {
        let mut picked: Vec<SearchHit> = Vec::with_capacity(4);
        let mut seen_regimes = 0u8;

        // Prefer ISS (25544) first if present
        if let Some((idx, rec)) = self.records.iter().enumerate().find(|(_, r)| r.norad_id == 25544) {
            seen_regimes |= 1 << rec.regime.as_u8();
            picked.push(SearchHit {
                index: idx as u32,
                norad_id: rec.norad_id,
                name: rec.name.clone(),
                object_id: rec.object_id.clone(),
                regime: rec.regime.as_str().to_string(),
            });
        }

        for (idx, rec) in self.records.iter().enumerate() {
            let bit = 1u8 << rec.regime.as_u8();
            if (seen_regimes & bit) == 0 {
                seen_regimes |= bit;
                picked.push(SearchHit {
                    index: idx as u32,
                    norad_id: rec.norad_id,
                    name: rec.name.clone(),
                    object_id: rec.object_id.clone(),
                    regime: rec.regime.as_str().to_string(),
                });
                if picked.len() >= 4 {
                    break;
                }
            }
        }

        serde_wasm_bindgen::to_value(&picked)
            .map_err(|e| JsValue::from_str(&format!("Featured targets error: {e}")))
    }

    #[allow(clippy::too_many_arguments)]
    pub fn pick_nearest(
        &self,
        ox: f32,
        oy: f32,
        oz: f32,
        dx: f32,
        dy: f32,
        dz: f32,
        unix_ms: f64,
        regime_mask: u8,
        max_angle_rad: f32,
    ) -> i32 {
        let n = self.prepared.len();
        let mut positions = vec![0.0_f32; n * 3];
        let mut flags = vec![0_u8; n];
        propagate_batch(&self.prepared, unix_ms, &mut positions, &mut flags);

        let ray_len = (dx * dx + dy * dy + dz * dz).sqrt().max(1e-6);
        let rdx = dx / ray_len;
        let rdy = dy / ray_len;
        let rdz = dz / ray_len;

        let mut best_idx: i32 = -1;
        let mut best_score = max_angle_rad;

        for i in 0..n {
            let f = flags[i];
            if (f & orbital_core::FLAG_VALID) == 0 {
                continue;
            }
            let regime = (f & orbital_core::FLAG_REGIME_MASK) >> orbital_core::FLAG_REGIME_SHIFT;
            if (regime_mask & (1 << regime)) == 0 {
                continue;
            }

            let base = i * 3;
            let vx = positions[base] - ox;
            let vy = positions[base + 1] - oy;
            let vz = positions[base + 2] - oz;
            let dist = (vx * vx + vy * vy + vz * vz).sqrt();
            if dist < 1e-4 {
                continue;
            }
            let dot = (vx * rdx + vy * rdy + vz * rdz) / dist;
            if dot <= 0.0 {
                continue;
            }
            let angle = dot.clamp(-1.0, 1.0).acos();
            if angle < best_score {
                best_score = angle;
                best_idx = i as i32;
            }
        }

        best_idx
    }
}
