use orbital_core::{
    GeodeticCoords, WGS84_A_KM, ecef_km_to_scene_f32, ecef_to_geodetic_wgs84,
    geodetic_wgs84_to_ecef, is_in_earth_shadow, propagate_tle_afspc,
};

struct TestCase {
    name: &'static str,
    l1: &'static str,
    l2: &'static str,
    steps: &'static [(f64, [f64; 3], [f64; 3])],
}

const CASES: &[TestCase] = &[
    TestCase {
        name: "00005 Vanguard 1 (Near-Earth Eccentric)",
        l1: "1 00005U 58002B   00179.78495062  .00000023  00000-0  28098-4 0  4753",
        l2: "2 00005  34.2682 348.7242 1859667 331.7664  19.3264 10.82419157413667",
        steps: &[
            (0.0, [7022.46529266, -1400.08296755, 0.03995155], [1.893841015, 6.405893759, 4.534807250]),
            (360.0, [-7154.03120202, -3783.17682504, -3536.19412294], [4.741887409, -4.151817765, -2.093935425]),
            (1440.0, [-938.55923943, -6268.18748831, -4294.02924751], [7.536105209, -0.427127707, 0.989878080]),
        ],
    },
    TestCase {
        name: "06251 DELTA 1 DEB (Moderate Drag)",
        l1: "1 06251U 62025E   06176.82412014  .00008885  00000-0  12808-3 0  3985",
        l2: "2 06251  58.0579  54.0425 0030035 139.1568 221.1854 15.56387291  6774",
        steps: &[
            (0.0, [3988.31022699, 5498.96657235, 0.90055879], [-3.290032738, 2.357652820, 6.496623475]),
            (120.0, [-3935.69800083, 409.10980837, 5471.33577327], [-3.374784183, -6.635211043, -1.942056221]),
            (600.0, [-4329.10008198, -5176.70287935, 409.65313857], [2.858408303, -2.933091792, -6.509690397]),
        ],
    },
    TestCase {
        name: "28057 SSO Near-Earth",
        l1: "1 28057U 03049A   06177.78615833  .00000060  00000-0  35940-4 0  1836",
        l2: "2 28057  98.4283 247.6961 0000884  88.1964 271.9322 14.35478080140550",
        steps: &[
            (0.0, [-2715.28237486, -6619.26436889, -0.01341443], [-1.008587273, 0.422782003, 7.385272942]),
            (120.0, [-1816.87920942, -1835.78762132, 6661.07926465], [2.325140071, 6.655669329, 2.463394512]),
            (600.0, [-2506.52558454, -6628.98655094, -988.07784497], [-1.390577189, -0.556164143, 7.312736468]),
        ],
    },
    TestCase {
        name: "04632 SDP4 Deep-Space (T ~ 1198 min)",
        l1: "1 04632U 70093B   04031.91070959 -.00000084  00000-0  10000-3 0  9955",
        l2: "2 04632  11.4628 273.1101 1450506 207.6000 143.9350  1.20231981 44145",
        steps: &[
            (0.0, [2334.11450085, -41920.44035349, -0.03867437], [2.826321032, -0.065091664, 0.570936053]),
            (-5184.0, [-29020.02587128, 13819.84419063, -5713.33679183], [-1.768068390, -3.235371192, -0.395206135]),
            (-4896.0, [-15129.94694545, -36907.74526221, -3487.56256701], [2.581167187, -1.524204737, 0.504805763]),
        ],
    },
];

fn norm_diff(a: [f64; 3], b: [f64; 3]) -> f64 {
    let dx = a[0] - b[0];
    let dy = a[1] - b[1];
    let dz = a[2] - b[2];
    (dx * dx + dy * dy + dz * dz).sqrt()
}

#[test]
fn vallado_sgp4_ver_tle_accuracy() {
    let mut max_pos_err = 0.0_f64;
    let mut max_vel_err = 0.0_f64;

    for case in CASES {
        for &(min, exp_r, exp_v) in case.steps {
            let sv = propagate_tle_afspc(case.l1, case.l2, min)
                .unwrap_or_else(|e| panic!("{} @ t={} failed: {}", case.name, min, e));
            let pos_err = norm_diff(sv.pos_teme_km, exp_r);
            let vel_err = norm_diff(sv.vel_teme_kms, exp_v);
            max_pos_err = max_pos_err.max(pos_err);
            max_vel_err = max_vel_err.max(vel_err);

            assert!(
                pos_err < 1e-6,
                "{} @ t={} pos_err={} km >= 1e-6 km",
                case.name,
                min,
                pos_err
            );
            assert!(
                vel_err < 1e-8,
                "{} @ t={} vel_err={} km/s >= 1e-8 km/s",
                case.name,
                min,
                vel_err
            );
        }
    }

    println!(
        "Vallado SGP4-VER.TLE PASSED: max_pos_err={:.3e} km, max_vel_err={:.3e} km/s",
        max_pos_err, max_vel_err
    );
}

#[test]
fn ecef_wgs84_round_trip() {
    let samples = [
        GeodeticCoords { lat_deg: 0.0, lon_deg: 0.0, alt_km: 0.0 },
        GeodeticCoords { lat_deg: 28.5729, lon_deg: -80.6490, alt_km: 0.01 },
        GeodeticCoords { lat_deg: -51.6, lon_deg: 145.2, alt_km: 420.5 },
        GeodeticCoords { lat_deg: 89.999, lon_deg: 120.0, alt_km: 1200.0 },
        GeodeticCoords { lat_deg: -90.0, lon_deg: 0.0, alt_km: 500.0 },
    ];

    for c in samples {
        let ecef = geodetic_wgs84_to_ecef(c);
        let back = ecef_to_geodetic_wgs84(ecef);
        let ecef_again = geodetic_wgs84_to_ecef(back);
        let err = norm_diff(ecef, ecef_again);
        assert!(err < 1e-6, "WGS84 round-trip err={} km for {:?}", err, c);
    }
}

#[test]
fn scene_axis_mapping_sanity() {
    let prime_meridian = ecef_km_to_scene_f32([WGS84_A_KM, 0.0, 0.0]);
    assert!((prime_meridian[0] - 1.0).abs() < 1e-6);
    assert!(prime_meridian[1].abs() < 1e-6);
    assert!(prime_meridian[2].abs() < 1e-6);

    let north_pole = ecef_km_to_scene_f32([0.0, 0.0, WGS84_A_KM]);
    assert!(north_pole[0].abs() < 1e-6);
    assert!((north_pole[1] - 1.0).abs() < 1e-6);
    assert!(north_pole[2].abs() < 1e-6);

    let east_90 = ecef_km_to_scene_f32([0.0, WGS84_A_KM, 0.0]);
    assert!(east_90[0].abs() < 1e-6);
    assert!(east_90[1].abs() < 1e-6);
    assert!((east_90[2] + 1.0).abs() < 1e-6);
}

#[test]
fn earth_shadow_umbra_check() {
    let sun = [1.0, 0.0, 0.0];
    assert!(!is_in_earth_shadow([6800.0, 0.0, 0.0], sun));
    assert!(is_in_earth_shadow([-6800.0, 100.0, 0.0], sun));
    assert!(!is_in_earth_shadow([-6800.0, 7000.0, 0.0], sun));
}
