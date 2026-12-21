import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitRegime } from './types';

const REGIME_HEX: Record<OrbitRegime, string> = {
    LEO: '#38BDF8',
    MEO: '#F59E0B',
    GEO: '#A78BFA',
    HEO: '#FB7185',
};

interface OrbitRibbonProps {
    pastPath: Float32Array;
    futurePath: Float32Array;
    regime: OrbitRegime | null;
    selectedPosRef: React.MutableRefObject<THREE.Vector3 | null>;
    swathHalfAngleDeg: number;
    showOrbit: boolean;
    showSwath: boolean;
}

function toPointTuples(arr: Float32Array): [number, number, number][] {
    const out: [number, number, number][] = [];
    for (let i = 0; i + 2 < arr.length; i += 3) {
        out.push([arr[i], arr[i + 1], arr[i + 2]]);
    }
    return out;
}

export function OrbitRibbon({
    pastPath,
    futurePath,
    regime,
    selectedPosRef,
    swathHalfAngleDeg,
    showOrbit,
    showSwath,
}: OrbitRibbonProps) {
    const pastPoints = useMemo(() => toPointTuples(pastPath), [pastPath]);
    const futurePoints = useMemo(() => toPointTuples(futurePath), [futurePath]);

    const nadirLineRef = useRef<THREE.Line>(null);
    const swathGroupRef = useRef<THREE.Group>(null);
    const coneMeshRef = useRef<THREE.Mesh>(null);
    const ringLineRef = useRef<THREE.Line>(null);

    const { nadirGeo, coneGeo, ringGeo } = useMemo(() => {
        const nGeo = new THREE.BufferGeometry();
        nGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3));

        // Unit cone pointing from origin (0,0,0) down -Y to y = -1, radius = 1
        const cGeo = new THREE.ConeGeometry(1, 1, 48, 1, true);
        cGeo.translate(0, -0.5, 0);

        const segs = 64;
        const rArr = new Float32Array((segs + 1) * 3);
        for (let i = 0; i <= segs; i++) {
            const a = (i / segs) * Math.PI * 2;
            rArr[i * 3] = Math.cos(a);
            rArr[i * 3 + 1] = 0;
            rArr[i * 3 + 2] = Math.sin(a);
        }
        const rGeo = new THREE.BufferGeometry();
        rGeo.setAttribute('position', new THREE.BufferAttribute(rArr, 3));

        return { nadirGeo: nGeo, coneGeo: cGeo, ringGeo: rGeo };
    }, []);

    const nadirLineObj = useMemo(
        () =>
            new THREE.Line(
                nadirGeo,
                new THREE.LineDashedMaterial({
                    color: '#38BDF8',
                    dashSize: 0.03,
                    gapSize: 0.02,
                    transparent: true,
                    opacity: 0.65,
                    depthWrite: false,
                }),
            ),
        [nadirGeo],
    );

    const ringLineObj = useMemo(
        () =>
            new THREE.Line(
                ringGeo,
                new THREE.LineBasicMaterial({
                    color: '#38BDF8',
                    transparent: true,
                    opacity: 0.78,
                    depthWrite: false,
                }),
            ),
        [ringGeo],
    );

    const upVec = useMemo(() => new THREE.Vector3(0, 1, 0), []);
    const dirVec = useMemo(() => new THREE.Vector3(), []);
    const nadirVec = useMemo(() => new THREE.Vector3(), []);

    useFrame(() => {
        const satPos = selectedPosRef.current;
        if (!satPos || (!showOrbit && !showSwath)) {
            if (nadirLineRef.current) nadirLineRef.current.visible = false;
            if (swathGroupRef.current) swathGroupRef.current.visible = false;
            return;
        }

        const rSat = satPos.length();
        if (rSat <= 1.005) {
            if (nadirLineRef.current) nadirLineRef.current.visible = false;
            if (swathGroupRef.current) swathGroupRef.current.visible = false;
            return;
        }

        dirVec.copy(satPos).divideScalar(rSat);
        nadirVec.copy(dirVec).multiplyScalar(1.003);

        // 1. Nadir drop-line
        if (nadirLineRef.current) {
            nadirLineRef.current.visible = showOrbit || showSwath;
            const posAttr = nadirGeo.getAttribute('position') as THREE.BufferAttribute;
            const arr = posAttr.array as Float32Array;
            arr[0] = satPos.x;
            arr[1] = satPos.y;
            arr[2] = satPos.z;
            arr[3] = nadirVec.x;
            arr[4] = nadirVec.y;
            arr[5] = nadirVec.z;
            posAttr.needsUpdate = true;
            nadirLineRef.current.computeLineDistances();
        }

        // 2. Geometric EO Swath Cone + Surface Footprint Ring
        if (swathGroupRef.current && coneMeshRef.current && ringLineRef.current) {
            swathGroupRef.current.visible = showSwath;
            if (showSwath) {
                const etaRad = (swathHalfAngleDeg * Math.PI) / 180;
                const maxEta = Math.asin(Math.min(1.0 / rSat, 0.9999));
                const clampedEta = Math.min(etaRad, maxEta * 0.96);

                // Law of sines (acute near-side intersection): sin(eta + lambda_c) = rSat * sin(eta)
                const sinSum = Math.min(rSat * Math.sin(clampedEta), 0.9999);
                const etaPlusLambda = Math.asin(sinSum);
                const lambdaC = Math.max(etaPlusLambda - clampedEta, 0.005);

                const footRadius = Math.sin(lambdaC) * 1.003;
                const footCenterDist = Math.cos(lambdaC) * 1.003;
                const coneHeight = Math.max(rSat - footCenterDist, 0.02);

                swathGroupRef.current.position.copy(satPos);
                swathGroupRef.current.quaternion.setFromUnitVectors(upVec, dirVec);

                coneMeshRef.current.scale.set(footRadius, coneHeight, footRadius);
                ringLineRef.current.position.set(0, -coneHeight, 0);
                ringLineRef.current.scale.setScalar(footRadius);
            }
        }
    });

    const accentColor = regime ? REGIME_HEX[regime] : '#38BDF8';

    return (
        <group>
            {showOrbit && pastPoints.length >= 2 && (
                <Line points={pastPoints} color="#38BDF8" lineWidth={1.2} transparent opacity={0.32} />
            )}
            {showOrbit && futurePoints.length >= 2 && (
                <Line points={futurePoints} color={accentColor} lineWidth={1.75} transparent opacity={0.86} />
            )}

            <primitive ref={nadirLineRef} object={nadirLineObj} visible={false} />

            <group ref={swathGroupRef} visible={false}>
                <mesh ref={coneMeshRef} geometry={coneGeo}>
                    <meshBasicMaterial
                        color="#38BDF8"
                        transparent
                        opacity={0.09}
                        side={THREE.DoubleSide}
                        depthWrite={false}
                        blending={THREE.AdditiveBlending}
                    />
                </mesh>
                <primitive ref={ringLineRef} object={ringLineObj} />
            </group>
        </group>
    );
}
