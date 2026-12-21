import { useMemo } from 'react';

interface GroundTrackMinimapProps {
    groundTrack: Float32Array;
    latDeg: number;
    lonDeg: number;
    subsolarLatLon: [number, number];
}

// Simplified minimalist equirectangular continent outlines ([-180..180, -90..90] -> 280x140)
const CONTINENT_POLYGONS = [
    // North America
    'M 24 22 L 54 18 L 88 26 L 82 46 L 64 56 L 52 54 L 38 42 Z',
    // South America
    'M 72 68 L 94 74 L 104 92 L 88 122 L 76 116 L 68 86 Z',
    // Europe + Asia
    'M 128 24 L 170 16 L 236 18 L 262 32 L 244 54 L 214 66 L 184 60 L 160 54 L 136 44 Z',
    // Africa
    'M 128 52 L 160 52 L 176 74 L 162 106 L 146 108 L 132 82 Z',
    // Australia
    'M 218 86 L 246 84 L 252 104 L 226 108 Z',
    // Greenland
    'M 96 10 L 118 8 L 116 24 L 98 22 Z',
];

function projX(lonDeg: number): number {
    return ((lonDeg + 180) / 360) * 280;
}

function projY(latDeg: number): number {
    return ((90 - latDeg) / 180) * 140;
}

export function GroundTrackMinimap({ groundTrack, latDeg, lonDeg, subsolarLatLon }: GroundTrackMinimapProps) {
    // Split ground track at antimeridian jumps (> 180 deg)
    const trackPaths = useMemo(() => {
        const paths: string[] = [];
        let current = '';
        let prevLon: number | null = null;

        for (let i = 0; i + 1 < groundTrack.length; i += 2) {
            const lat = groundTrack[i];
            const lon = groundTrack[i + 1];
            const x = projX(lon).toFixed(1);
            const y = projY(lat).toFixed(1);

            if (prevLon === null || Math.abs(lon - prevLon) > 180) {
                if (current) paths.push(current);
                current = `M ${x} ${y}`;
            } else {
                current += ` L ${x} ${y}`;
            }
            prevLon = lon;
        }
        if (current) paths.push(current);
        return paths;
    }, [groundTrack]);

    // Approximate terminator curve
    const terminatorPath = useMemo(() => {
        const [subLat, subLon] = subsolarLatLon;
        const decRad = (subLat * Math.PI) / 180;
        const tanDec = Math.tan(Math.abs(decRad) < 0.02 ? 0.02 : decRad);
        let d = '';
        for (let lon = -180; lon <= 180; lon += 6) {
            const dlRad = ((lon - subLon) * Math.PI) / 180;
            const latRad = Math.atan(-Math.cos(dlRad) / tanDec);
            const lat = (latRad * 180) / Math.PI;
            const x = projX(lon).toFixed(1);
            const y = projY(lat).toFixed(1);
            d += lon === -180 ? `M ${x} ${y}` : ` L ${x} ${y}`;
        }
        return d;
    }, [subsolarLatLon]);

    const satX = projX(lonDeg);
    const satY = projY(latDeg);

    return (
        <div className="hud-subcard overflow-hidden rounded-md p-2">
            <div className="mb-1 flex items-center justify-between font-mono text-[9px] tracking-[0.14em] text-[#64748B] uppercase">
                <span>GROUND TRACK (+1 ORBIT)</span>
                <span className="tabular-nums text-[#94A3B8]">
                    {latDeg.toFixed(1)}°, {lonDeg.toFixed(1)}°
                </span>
            </div>
            <svg viewBox="0 0 280 140" className="h-28 w-full rounded bg-[#030508]/85">
                {/* Equator & Prime Meridian */}
                <line x1="0" y1="70" x2="280" y2="70" stroke="rgba(148,163,184,0.12)" strokeWidth="0.6" />
                <line x1="140" y1="0" x2="140" y2="140" stroke="rgba(148,163,184,0.12)" strokeWidth="0.6" />

                {/* Minimalist Continents */}
                {CONTINENT_POLYGONS.map((d, i) => (
                    <path
                        key={i}
                        d={d}
                        fill="rgba(56, 189, 248, 0.08)"
                        stroke="rgba(148, 163, 184, 0.18)"
                        strokeWidth="0.6"
                    />
                ))}

                {/* Day/Night Terminator Curve */}
                <path
                    d={terminatorPath}
                    fill="none"
                    stroke="rgba(245, 158, 11, 0.42)"
                    strokeWidth="1"
                    strokeDasharray="3 2"
                />

                {/* Sinusoidal Ground Track */}
                {trackPaths.map((d, i) => (
                    <path key={i} d={d} fill="none" stroke="#38BDF8" strokeWidth="1.25" strokeOpacity="0.82" />
                ))}

                {/* Live Sub-Satellite Position */}
                <circle cx={satX} cy={satY} r="5" fill="#38BDF8" fillOpacity="0.25" />
                <circle cx={satX} cy={satY} r="2.4" fill="#F1F5F9" stroke="#38BDF8" strokeWidth="1.2" />
            </svg>
        </div>
    );
}
