import { useMemo } from 'react';
import * as THREE from 'three';

export function EarthGraticule({ visible }: { visible: boolean }) {
    const { majorGeo, minorGeo } = useMemo(() => {
        const majorPts: number[] = [];
        const minorPts: number[] = [];
        const r = 1.003;
        const flat = 0.996647189;
        const segs = 96;

        // Latitude rings every 30 deg
        for (let lat = -60; lat <= 60; lat += 30) {
            const phi = (lat * Math.PI) / 180;
            const y = Math.sin(phi) * r * flat;
            const rad = Math.cos(phi) * r;
            const target = lat === 0 ? majorPts : minorPts;
            for (let i = 0; i < segs; i++) {
                const a0 = (i / segs) * Math.PI * 2;
                const a1 = ((i + 1) / segs) * Math.PI * 2;
                target.push(Math.cos(a0) * rad, y, -Math.sin(a0) * rad, Math.cos(a1) * rad, y, -Math.sin(a1) * rad);
            }
        }

        // Longitude meridians every 30 deg
        for (let lon = 0; lon < 360; lon += 30) {
            const lam = (lon * Math.PI) / 180;
            const cx = Math.cos(lam);
            const sz = -Math.sin(lam);
            const target = lon === 0 ? majorPts : minorPts;
            for (let i = 0; i < segs; i++) {
                const p0 = -Math.PI / 2 + (i / segs) * Math.PI;
                const p1 = -Math.PI / 2 + ((i + 1) / segs) * Math.PI;
                target.push(
                    Math.cos(p0) * cx * r,
                    Math.sin(p0) * r * flat,
                    Math.cos(p0) * sz * r,
                    Math.cos(p1) * cx * r,
                    Math.sin(p1) * r * flat,
                    Math.cos(p1) * sz * r,
                );
            }
        }

        const maj = new THREE.BufferGeometry();
        maj.setAttribute('position', new THREE.Float32BufferAttribute(majorPts, 3));
        const min = new THREE.BufferGeometry();
        min.setAttribute('position', new THREE.Float32BufferAttribute(minorPts, 3));
        return { majorGeo: maj, minorGeo: min };
    }, []);

    if (!visible) return null;

    return (
        <group>
            <lineSegments geometry={minorGeo}>
                <lineBasicMaterial color="#38BDF8" transparent opacity={0.06} depthWrite={false} />
            </lineSegments>
            <lineSegments geometry={majorGeo}>
                <lineBasicMaterial color="#38BDF8" transparent opacity={0.14} depthWrite={false} />
            </lineSegments>
        </group>
    );
}
