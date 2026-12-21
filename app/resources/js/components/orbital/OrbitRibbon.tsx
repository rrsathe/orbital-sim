import { useMemo } from 'react';
import { Line } from '@react-three/drei';

interface OrbitRibbonProps {
    pathPoints: Float32Array;
}

export function OrbitRibbon({ pathPoints }: OrbitRibbonProps) {
    const points = useMemo<[number, number, number][]>(() => {
        const out: [number, number, number][] = [];
        for (let i = 0; i + 2 < pathPoints.length; i += 3) {
            out.push([pathPoints[i], pathPoints[i + 1], pathPoints[i + 2]]);
        }
        return out;
    }, [pathPoints]);

    if (points.length < 2) {
        return null;
    }

    return <Line points={points} color="#38BDF8" lineWidth={1.6} transparent opacity={0.82} />;
}
