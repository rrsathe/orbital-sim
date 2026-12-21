#![cfg_attr(not(feature = "std"), no_std)]

extern crate alloc;

pub mod batch;
pub mod frames;
pub mod omm;
pub mod propagator;

pub use batch::{FLAG_REGIME_MASK, FLAG_REGIME_SHIFT, FLAG_VALID, propagate_batch};
pub use frames::{
    EARTH_MU_KM3_S2, EARTH_OMEGA_RAD_S, GeodeticCoords, WGS84_A_KM, WGS84_E2, WGS84_F,
    ecef_km_to_scene_f32, ecef_to_geodetic_wgs84, geodetic_wgs84_to_ecef, gmst_rad_from_jd,
    is_in_earth_shadow, subsolar_geodetic, subsolar_scene_dir, subsolar_unit_ecef, teme_to_ecef,
    teme_vel_to_ecef, unix_ms_to_jd,
};
pub use omm::{CatalogSnapshot, OmmRecord, OrbitRegime};
pub use propagator::{PreparedSatellite, PropagationError, StateVector, propagate_tle_afspc};
