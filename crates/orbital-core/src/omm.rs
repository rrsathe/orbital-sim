use alloc::string::String;
use alloc::vec::Vec;
use serde::{Deserialize, Serialize};

use crate::frames::{EARTH_MU_KM3_S2, WGS84_A_KM, unix_ms_to_jd};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum OrbitRegime {
    Leo = 0,
    Meo = 1,
    Geo = 2,
    Heo = 3,
}

impl OrbitRegime {
    /// Deterministic orbit regime classification from mean motion (rev/day),
    /// eccentricity, and inclination (degrees).
    pub fn classify(mean_motion_rev_per_day: f64, eccentricity: f64, inclination_deg: f64) -> Self {
        if eccentricity >= 0.25 {
            return Self::Heo;
        }
        let n_rad_s = mean_motion_rev_per_day * core::f64::consts::TAU / 86_400.0;
        if n_rad_s <= 0.0 {
            return Self::Leo;
        }
        let a_km = libm::cbrt(EARTH_MU_KM3_S2 / (n_rad_s * n_rad_s));
        let hp_km = a_km * (1.0 - eccentricity) - WGS84_A_KM;
        let ha_km = a_km * (1.0 + eccentricity) - WGS84_A_KM;

        if ha_km < 2_000.0 {
            Self::Leo
        } else if (35_000.0..=36_500.0).contains(&hp_km)
            && (35_000.0..=36_500.0).contains(&ha_km)
            && eccentricity < 0.05
            && libm::fabs(inclination_deg) < 15.0
        {
            Self::Geo
        } else {
            Self::Meo
        }
    }

    pub fn as_u8(self) -> u8 {
        self as u8
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Leo => "LEO",
            Self::Meo => "MEO",
            Self::Geo => "GEO",
            Self::Heo => "HEO",
        }
    }
}

/// Compact, postcard-serializable orbital mean-element record wrapping `sgp4::Elements`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OmmRecord {
    pub norad_id: u32,
    pub name: String,
    pub object_id: String,
    pub epoch_jd: f64,
    pub epoch_unix_ms: f64,
    pub regime: OrbitRegime,
    pub elements: sgp4::Elements,
}

impl OmmRecord {
    pub fn from_sgp4_elements(elements: sgp4::Elements) -> Self {
        let norad_id = elements.norad_id as u32;
        let name = elements
            .object_name
            .clone()
            .unwrap_or_else(|| alloc::format!("NORAD-{norad_id}"));
        let object_id = elements.international_designator.clone().unwrap_or_default();

        // `sgp4::Elements::datetime` is a `chrono::NaiveDateTime` in UTC.
        let epoch_unix_ms = elements.datetime.and_utc().timestamp_millis() as f64;
        let epoch_jd = unix_ms_to_jd(epoch_unix_ms);
        let regime = OrbitRegime::classify(
            elements.mean_motion,
            elements.eccentricity,
            elements.inclination,
        );

        Self {
            norad_id,
            name,
            object_id,
            epoch_jd,
            epoch_unix_ms,
            regime,
            elements,
        }
    }

    pub fn period_minutes(&self) -> f64 {
        if self.elements.mean_motion > 0.0 {
            1_440.0 / self.elements.mean_motion
        } else {
            0.0
        }
    }
}

/// Versioned catalog snapshot serialized via `postcard` + `zstd`/`gzip`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CatalogSnapshot {
    pub schema_version: u16,
    pub generated_unix_ms: i64,
    pub source: String,
    pub records: Vec<OmmRecord>,
}
