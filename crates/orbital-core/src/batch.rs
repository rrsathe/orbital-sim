use crate::frames::{ecef_km_to_scene_f32, gmst_rad_from_jd, teme_to_ecef, unix_ms_to_jd};
use crate::propagator::PreparedSatellite;

pub const FLAG_VALID: u8 = 0x01;
pub const FLAG_REGIME_SHIFT: u8 = 1;
pub const FLAG_REGIME_MASK: u8 = 0x06;

/// Propagate a slice of pre-initialized satellites to `target_unix_ms` and write
/// normalized Three.js Y-up `f32` coordinates and status/regime bitflags.
///
/// Returns the count of valid (non-decayed) satellites.
pub fn propagate_batch(
    sats: &[PreparedSatellite],
    target_unix_ms: f64,
    out_positions_f32: &mut [f32],
    out_flags_u8: &mut [u8],
) -> u32 {
    let count = sats
        .len()
        .min(out_positions_f32.len() / 3)
        .min(out_flags_u8.len());

    let jd = unix_ms_to_jd(target_unix_ms);
    let gmst = gmst_rad_from_jd(jd);
    let mut valid_count = 0u32;

    for i in 0..count {
        let sat = &sats[i];
        let base = i * 3;
        match sat.propagate_unix_ms(target_unix_ms) {
            Ok(sv) => {
                let ecef = teme_to_ecef(sv.pos_teme_km, gmst);
                let scene = ecef_km_to_scene_f32(ecef);
                if scene[0].is_finite() && scene[1].is_finite() && scene[2].is_finite() {
                    out_positions_f32[base] = scene[0];
                    out_positions_f32[base + 1] = scene[1];
                    out_positions_f32[base + 2] = scene[2];
                    out_flags_u8[i] = FLAG_VALID | ((sat.regime.as_u8() << FLAG_REGIME_SHIFT) & FLAG_REGIME_MASK);
                    valid_count += 1;
                    continue;
                }
            }
            Err(_) => {}
        }

        out_positions_f32[base] = 0.0;
        out_positions_f32[base + 1] = 0.0;
        out_positions_f32[base + 2] = 0.0;
        out_flags_u8[i] = 0;
    }

    valid_count
}
