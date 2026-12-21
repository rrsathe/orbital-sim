use core::f64::consts::{PI, TAU};

pub const WGS84_A_KM: f64 = 6378.137;
pub const WGS84_F: f64 = 1.0 / 298.257223563;
pub const WGS84_E2: f64 = 2.0 * WGS84_F - WGS84_F * WGS84_F;
pub const EARTH_MU_KM3_S2: f64 = 398_600.4418;
pub const EARTH_OMEGA_RAD_S: f64 = 7.292_115e-5;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GeodeticCoords {
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub alt_km: f64,
}

/// Convert Unix epoch milliseconds to Julian Date.
#[inline]
pub fn unix_ms_to_jd(unix_ms: f64) -> f64 {
    unix_ms / 86_400_000.0 + 2_440_587.5
}

/// IAU-1982 Greenwich Mean Sidereal Time in radians in `[0, 2*PI)`.
#[inline]
pub fn gmst_rad_from_jd(jd_ut1: f64) -> f64 {
    let t = (jd_ut1 - 2_451_545.0) / 36_525.0;
    let gmst_sec = 67_310.548_41
        + (876_600.0 * 3_600.0 + 8_640_184.812_866) * t
        + 0.093_104 * t * t
        - 6.2e-6 * t * t * t;
    let rem = gmst_sec.rem_euclid(86_400.0);
    (rem / 86_400.0) * TAU
}

/// Rotate TEME position (km) to Earth-fixed ECEF/PEF (km) via $R_z(\theta_{\text{GMST}})$.
#[inline]
pub fn teme_to_ecef(pos_teme_km: [f64; 3], gmst_rad: f64) -> [f64; 3] {
    let (s, c) = libm::sincos(gmst_rad);
    [
        c * pos_teme_km[0] + s * pos_teme_km[1],
        -s * pos_teme_km[0] + c * pos_teme_km[1],
        pos_teme_km[2],
    ]
}

/// Rotate TEME velocity (km/s) to Earth-fixed ECEF (km/s), accounting for Earth rotation $\omega_\oplus \times \mathbf{r}$.
#[inline]
pub fn teme_vel_to_ecef(
    pos_teme_km: [f64; 3],
    vel_teme_kms: [f64; 3],
    gmst_rad: f64,
) -> [f64; 3] {
    let r_ecef = teme_to_ecef(pos_teme_km, gmst_rad);
    let (s, c) = libm::sincos(gmst_rad);
    let v_rot = [
        c * vel_teme_kms[0] + s * vel_teme_kms[1],
        -s * vel_teme_kms[0] + c * vel_teme_kms[1],
        vel_teme_kms[2],
    ];
    [
        v_rot[0] + EARTH_OMEGA_RAD_S * r_ecef[1],
        v_rot[1] - EARTH_OMEGA_RAD_S * r_ecef[0],
        v_rot[2],
    ]
}

/// Convert ECEF (km) to WGS84 Geodetic (lat deg, lon deg, alt km) using Bowring's iterative method.
pub fn ecef_to_geodetic_wgs84(ecef_km: [f64; 3]) -> GeodeticCoords {
    let [x, y, z] = ecef_km;
    let p = libm::hypot(x, y);
    let lon_rad = libm::atan2(y, x);

    if p < 1e-9 {
        let b_km = WGS84_A_KM * (1.0 - WGS84_F);
        let lat_deg = if z >= 0.0 { 90.0 } else { -90.0 };
        let alt_km = libm::fabs(z) - b_km;
        return GeodeticCoords {
            lat_deg,
            lon_deg: 0.0,
            alt_km,
        };
    }

    let mut lat_rad = libm::atan2(z, p * (1.0 - WGS84_E2));
    let mut alt_km = 0.0;
    for _ in 0..6 {
        let (sin_lat, cos_lat) = libm::sincos(lat_rad);
        let sq = libm::sqrt(1.0 - WGS84_E2 * sin_lat * sin_lat);
        let n = WGS84_A_KM / sq;
        alt_km = p * cos_lat + z * sin_lat - WGS84_A_KM * sq;
        lat_rad = libm::atan2(z, p * (1.0 - WGS84_E2 * (n / (n + alt_km))));
    }

    GeodeticCoords {
        lat_deg: lat_rad * (180.0 / PI),
        lon_deg: lon_rad * (180.0 / PI),
        alt_km,
    }
}

/// Convert WGS84 Geodetic (lat deg, lon deg, alt km) to ECEF (km).
pub fn geodetic_wgs84_to_ecef(coords: GeodeticCoords) -> [f64; 3] {
    let lat_rad = coords.lat_deg * (PI / 180.0);
    let lon_rad = coords.lon_deg * (PI / 180.0);
    let (sin_lat, cos_lat) = libm::sincos(lat_rad);
    let (sin_lon, cos_lon) = libm::sincos(lon_rad);
    let n = WGS84_A_KM / libm::sqrt(1.0 - WGS84_E2 * sin_lat * sin_lat);
    [
        (n + coords.alt_km) * cos_lat * cos_lon,
        (n + coords.alt_km) * cos_lat * sin_lon,
        (n * (1.0 - WGS84_E2) + coords.alt_km) * sin_lat,
    ]
}

/// Normalize ECEF (km) to Three.js Y-up scene coordinates in Earth radii (`1.0 = 6378.137 km`).
///
/// Right-handed axis mapping:
/// - `+X_scene` = `+X_ecef` (0°N, 0°E prime meridian)
/// - `+Y_scene` = `+Z_ecef` (North Pole)
/// - `-Z_scene` = `+Y_ecef` (0°N, 90°E)
#[inline]
pub fn ecef_km_to_scene_f32(ecef_km: [f64; 3]) -> [f32; 3] {
    [
        (ecef_km[0] / WGS84_A_KM) as f32,
        (ecef_km[2] / WGS84_A_KM) as f32,
        (-ecef_km[1] / WGS84_A_KM) as f32,
    ]
}

/// Low-precision (~0.01 deg) Sun unit direction in ECEF.
pub fn subsolar_unit_ecef(jd: f64) -> [f64; 3] {
    let n = jd - 2_451_545.0;
    let l_deg = (280.460 + 0.985_647_4 * n).rem_euclid(360.0);
    let g_rad = (357.528 + 0.985_600_3 * n).rem_euclid(360.0) * (PI / 180.0);
    let lambda_rad =
        (l_deg + 1.915 * libm::sin(g_rad) + 0.020 * libm::sin(2.0 * g_rad)) * (PI / 180.0);
    let eps_rad = (23.439 - 0.000_000_4 * n) * (PI / 180.0);

    let (sin_l, cos_l) = libm::sincos(lambda_rad);
    let (sin_e, cos_e) = libm::sincos(eps_rad);

    let sun_eci = [cos_l, cos_e * sin_l, sin_e * sin_l];
    let gmst = gmst_rad_from_jd(jd);
    teme_to_ecef(sun_eci, gmst)
}

/// Low-precision (~0.01 deg) Sun unit direction in Three.js Y-up ECEF scene coordinates
/// for driving the day/night terminator shader.
pub fn subsolar_scene_dir(jd: f64) -> [f32; 3] {
    let sun_ecef = subsolar_unit_ecef(jd);
    [sun_ecef[0] as f32, sun_ecef[2] as f32, (-sun_ecef[1]) as f32]
}

/// Subsolar geodetic `(lat_deg, lon_deg)` on Earth.
pub fn subsolar_geodetic(jd: f64) -> (f64, f64) {
    let s = subsolar_unit_ecef(jd);
    let lat_deg = libm::asin(s[2].clamp(-1.0, 1.0)) * (180.0 / PI);
    let lon_deg = libm::atan2(s[1], s[0]) * (180.0 / PI);
    (lat_deg, lon_deg)
}

/// Cylindrical Earth umbra eclipse check in ECEF (km) given a unit Sun vector `sun_dir_ecef`.
#[inline]
pub fn is_in_earth_shadow(pos_ecef_km: [f64; 3], sun_dir_ecef: [f64; 3]) -> bool {
    let s_par = pos_ecef_km[0] * sun_dir_ecef[0]
        + pos_ecef_km[1] * sun_dir_ecef[1]
        + pos_ecef_km[2] * sun_dir_ecef[2];
    if s_par >= 0.0 {
        return false;
    }
    let dx = pos_ecef_km[0] - s_par * sun_dir_ecef[0];
    let dy = pos_ecef_km[1] - s_par * sun_dir_ecef[1];
    let dz = pos_ecef_km[2] - s_par * sun_dir_ecef[2];
    (dx * dx + dy * dy + dz * dz) < (WGS84_A_KM * WGS84_A_KM)
}
