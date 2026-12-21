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

/// Compact, postcard-serializable orbital mean-element record.
/// Uses explicit typed fields (no `deserialize_any`) for zero-overhead `postcard` binary encoding.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OmmRecord {
    pub norad_id: u32,
    pub name: String,
    pub object_id: String,
    pub epoch_jd: f64,
    pub epoch_unix_ms: f64,
    pub mean_motion: f64,
    pub eccentricity: f64,
    pub inclination_deg: f64,
    pub raan_deg: f64,
    pub arg_pericenter_deg: f64,
    pub mean_anomaly_deg: f64,
    pub bstar: f64,
    pub mean_motion_dot: f64,
    pub mean_motion_ddot: f64,
    pub rev_at_epoch: u64,
    pub element_set_no: u64,
    pub regime: OrbitRegime,
}

impl OmmRecord {
    pub fn from_sgp4_elements(elements: sgp4::Elements) -> Self {
        let norad_id = elements.norad_id as u32;
        let name = elements
            .object_name
            .clone()
            .unwrap_or_else(|| alloc::format!("NORAD-{norad_id}"));
        let object_id = elements.international_designator.clone().unwrap_or_default();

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
            mean_motion: elements.mean_motion,
            eccentricity: elements.eccentricity,
            inclination_deg: elements.inclination,
            raan_deg: elements.right_ascension,
            arg_pericenter_deg: elements.argument_of_perigee,
            mean_anomaly_deg: elements.mean_anomaly,
            bstar: elements.drag_term,
            mean_motion_dot: elements.mean_motion_dot,
            mean_motion_ddot: elements.mean_motion_ddot,
            rev_at_epoch: elements.revolution_number,
            element_set_no: elements.element_set_number,
            regime,
        }
    }

    pub fn to_sgp4_elements(&self) -> Option<sgp4::Elements> {
        let millis = self.epoch_unix_ms as i64;
        let secs = millis.div_euclid(1_000);
        let nsecs = (millis.rem_euclid(1_000) as u32) * 1_000_000;
        let datetime = sgp4::chrono::DateTime::from_timestamp(secs, nsecs)?.naive_utc();

        Some(sgp4::Elements {
            object_name: Some(self.name.clone()),
            international_designator: if self.object_id.is_empty() {
                None
            } else {
                Some(self.object_id.clone())
            },
            norad_id: self.norad_id as u64,
            classification: sgp4::Classification::Unclassified,
            datetime,
            mean_motion_dot: self.mean_motion_dot,
            mean_motion_ddot: self.mean_motion_ddot,
            drag_term: self.bstar,
            element_set_number: self.element_set_no,
            inclination: self.inclination_deg,
            right_ascension: self.raan_deg,
            eccentricity: self.eccentricity,
            argument_of_perigee: self.arg_pericenter_deg,
            mean_anomaly: self.mean_anomaly_deg,
            mean_motion: self.mean_motion,
            revolution_number: self.rev_at_epoch,
            ephemeris_type: 0,
        })
    }

    pub fn period_minutes(&self) -> f64 {
        if self.mean_motion > 0.0 {
            1_440.0 / self.mean_motion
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
