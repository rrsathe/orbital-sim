use core::fmt;
use hifitime::Epoch;
use sgp4::{Constants, Elements, MinutesSinceEpoch};

use crate::frames::unix_ms_to_jd;
use crate::omm::{OmmRecord, OrbitRegime};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct StateVector {
    pub pos_teme_km: [f64; 3],
    pub vel_teme_kms: [f64; 3],
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PropagationError {
    InvalidElements,
    DecayedOrDiverged,
    TleParseError,
}

impl fmt::Display for PropagationError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidElements => write!(f, "invalid orbital elements for SGP4 initialization"),
            Self::DecayedOrDiverged => write!(f, "satellite decayed or SGP4 diverged"),
            Self::TleParseError => write!(f, "failed to parse TLE lines"),
        }
    }
}

/// Pre-initialized SGP4/SDP4 propagator state so per-frame propagation allocates zero heap memory.
#[derive(Debug, Clone)]
pub struct PreparedSatellite {
    pub norad_id: u32,
    pub epoch_unix_ms: f64,
    pub regime: OrbitRegime,
    pub constants: Constants,
}

impl PreparedSatellite {
    pub fn from_record(record: &OmmRecord) -> Result<Self, PropagationError> {
        let elements = record
            .to_sgp4_elements()
            .ok_or(PropagationError::InvalidElements)?;
        let constants =
            Constants::from_elements(&elements).map_err(|_| PropagationError::InvalidElements)?;
        Ok(Self {
            norad_id: record.norad_id,
            epoch_unix_ms: record.epoch_unix_ms,
            regime: record.regime,
            constants,
        })
    }

    pub fn propagate_minutes(&self, minutes: f64) -> Result<StateVector, PropagationError> {
        let pred = self
            .constants
            .propagate(MinutesSinceEpoch(minutes))
            .map_err(|_| PropagationError::DecayedOrDiverged)?;
        Ok(StateVector {
            pos_teme_km: pred.position,
            vel_teme_kms: pred.velocity,
        })
    }

    pub fn propagate_unix_ms(&self, target_unix_ms: f64) -> Result<StateVector, PropagationError> {
        let minutes = (target_unix_ms - self.epoch_unix_ms) / 60_000.0;
        self.propagate_minutes(minutes)
    }
}

/// Propagates a 2-line TLE using AFSPC compatibility mode (matching Vallado `tcppver.out`).
pub fn propagate_tle_afspc(
    line1: &str,
    line2: &str,
    minutes: f64,
) -> Result<StateVector, PropagationError> {
    let elements = Elements::from_tle(None, line1.as_bytes(), line2.as_bytes())
        .map_err(|_| PropagationError::TleParseError)?;
    let constants = Constants::from_elements_afspc_compatibility_mode(&elements)
        .map_err(|_| PropagationError::InvalidElements)?;
    let pred = constants
        .propagate_afspc_compatibility_mode(MinutesSinceEpoch(minutes))
        .map_err(|_| PropagationError::DecayedOrDiverged)?;
    Ok(StateVector {
        pos_teme_km: pred.position,
        vel_teme_kms: pred.velocity,
    })
}

/// Convert Unix milliseconds to `hifitime::Epoch` (leap-second aware).
pub fn unix_ms_to_epoch(unix_ms: f64) -> Epoch {
    Epoch::from_unix_milliseconds(unix_ms)
}

/// Convert a `hifitime::Epoch` to UTC Julian Date.
pub fn epoch_to_jd_utc(epoch: Epoch) -> f64 {
    unix_ms_to_jd(epoch.to_unix_milliseconds())
}
