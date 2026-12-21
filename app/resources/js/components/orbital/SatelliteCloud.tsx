import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const SAT_VERTEX = `
attribute float aFlag;
attribute float aIndex;
uniform float uRegimeMask;
uniform float uSelectedIndex;
uniform float uHasSelection;
uniform float uPixelRatio;
varying float vVisible;
varying float vRegime;
varying float vSelected;

void main() {
    float flagVal = floor(aFlag + 0.5);
    float valid = mod(flagVal, 2.0);
    float regime = mod(floor(flagVal / 2.0), 4.0);
    float regimeBit = pow(2.0, regime);
    float maskMatch = mod(floor(uRegimeMask / regimeBit), 2.0);

    vVisible = valid * maskMatch;
    vRegime = regime;
    vSelected = abs(aIndex - uSelectedIndex) < 0.25 ? 1.0 : 0.0;

    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float baseSize = vSelected > 0.5 ? 18.0 : (regime > 1.5 ? 6.0 : 4.6);
    float scaled = clamp(baseSize * (3.2 / max(-mvPos.z, 0.5)), 2.8, 24.0) * uPixelRatio;
    gl_PointSize = vVisible > 0.5 ? scaled : 0.0;
}
`;

const SAT_FRAGMENT = `
uniform float uHasSelection;
varying float vVisible;
varying float vRegime;
varying float vSelected;

void main() {
    if (vVisible < 0.5) discard;

    vec2 c = gl_PointCoord - vec2(0.5);
    float r = length(c);
    if (r > 0.5) discard;

    // LEO #38BDF8 | MEO #F59E0B | GEO #A78BFA | HEO #FB7185
    vec3 color = vec3(0.220, 0.741, 0.973);
    if (vRegime > 0.5 && vRegime < 1.5) {
        color = vec3(0.961, 0.620, 0.043);
    } else if (vRegime >= 1.5 && vRegime < 2.5) {
        color = vec3(0.655, 0.545, 0.980);
    } else if (vRegime >= 2.5) {
        color = vec3(0.984, 0.443, 0.522);
    }

    // Crisp core + soft Gaussian halo
    float core = smoothstep(0.22, 0.0, r);
    float halo = exp(-r * r * 14.0);
    float alpha = clamp(core * 0.9 + halo * 0.75, 0.0, 1.0);

    if (vSelected > 0.5) {
        color = mix(color, vec3(0.95, 0.98, 1.0), core * 0.85);
        alpha = clamp(core + halo * 0.95, 0.0, 1.0);
    } else if (uHasSelection > 0.5) {
        alpha *= 0.34;
    } else {
        alpha *= 0.92;
    }

    gl_FragColor = vec4(color, alpha);
}
`;

export interface PendingFrameBuffer {
    positions: Float32Array;
    flags: Uint8Array;
}

interface SatelliteCloudProps {
    count: number;
    pendingFrameRef: React.MutableRefObject<PendingFrameBuffer | null>;
    selectedPosRef: React.MutableRefObject<THREE.Vector3 | null>;
    onConsumedFrame: (positions: Float32Array, flags: Uint8Array) => void;
    regimeMask: number;
    selectedIndex: number | null;
}

export function SatelliteCloud({
    count,
    pendingFrameRef,
    selectedPosRef,
    onConsumedFrame,
    regimeMask,
    selectedIndex,
}: SatelliteCloudProps) {
    const geomRef = useRef<THREE.BufferGeometry>(null);
    const matRef = useRef<THREE.ShaderMaterial>(null);
    const beaconRef = useRef<THREE.Mesh>(null);
    const selectedIndexRef = useRef<number | null>(selectedIndex);
    selectedIndexRef.current = selectedIndex;

    const uniforms = useMemo(
        () => ({
            uRegimeMask: { value: regimeMask },
            uSelectedIndex: { value: selectedIndex ?? -1 },
            uHasSelection: { value: selectedIndex !== null ? 1.0 : 0.0 },
            uPixelRatio: {
                value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1,
            },
        }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [],
    );

    const { positionsArray, flagsFloatArray, indexArray } = useMemo(() => {
        const len = Math.max(count, 1);
        const indices = new Float32Array(len);
        for (let i = 0; i < len; i++) {
            indices[i] = i;
        }
        return {
            positionsArray: new Float32Array(len * 3),
            flagsFloatArray: new Float32Array(len),
            indexArray: indices,
        };
    }, [count]);

    useEffect(() => {
        if (matRef.current) {
            matRef.current.uniforms.uRegimeMask.value = regimeMask;
        }
    }, [regimeMask]);

    useEffect(() => {
        if (matRef.current) {
            matRef.current.uniforms.uSelectedIndex.value = selectedIndex ?? -1;
            matRef.current.uniforms.uHasSelection.value = selectedIndex !== null ? 1.0 : 0.0;
        }
        if (selectedIndex === null) {
            selectedPosRef.current = null;
        }
    }, [selectedIndex, selectedPosRef]);

    useFrame(({ clock }) => {
        const frame = pendingFrameRef.current;
        const geom = geomRef.current;
        if (frame && geom && count > 0) {
            pendingFrameRef.current = null;
            const posAttr = geom.getAttribute('position') as THREE.BufferAttribute;
            const flagAttr = geom.getAttribute('aFlag') as THREE.BufferAttribute;
            const posDest = posAttr.array as Float32Array;
            const flagDest = flagAttr.array as Float32Array;

            if (frame.positions.length === posDest.length && frame.flags.length === flagDest.length) {
                posDest.set(frame.positions);
                for (let i = 0; i < frame.flags.length; i++) {
                    flagDest[i] = frame.flags[i];
                }
                posAttr.needsUpdate = true;
                flagAttr.needsUpdate = true;

                const selIdx = selectedIndexRef.current;
                if (selIdx !== null && selIdx >= 0 && selIdx * 3 + 2 < frame.positions.length) {
                    const x = frame.positions[selIdx * 3];
                    const y = frame.positions[selIdx * 3 + 1];
                    const z = frame.positions[selIdx * 3 + 2];
                    if (selectedPosRef.current) {
                        selectedPosRef.current.set(x, y, z);
                    } else {
                        selectedPosRef.current = new THREE.Vector3(x, y, z);
                    }
                }
            }

            onConsumedFrame(frame.positions, frame.flags);
        }

        // Animate pulsing beacon on selected target
        if (beaconRef.current) {
            const p = selectedPosRef.current;
            if (p && selectedIndexRef.current !== null) {
                beaconRef.current.visible = true;
                beaconRef.current.position.copy(p);
                const pulse = 1.0 + 0.35 * Math.sin(clock.elapsedTime * 4.5);
                beaconRef.current.scale.setScalar(pulse);
            } else {
                beaconRef.current.visible = false;
            }
        }
    });

    if (count === 0) {
        return null;
    }

    return (
        <group>
            <points frustumCulled={false}>
                <bufferGeometry key={count} ref={geomRef}>
                    <bufferAttribute attach="attributes-position" args={[positionsArray, 3]} />
                    <bufferAttribute attach="attributes-aFlag" args={[flagsFloatArray, 1]} />
                    <bufferAttribute attach="attributes-aIndex" args={[indexArray, 1]} />
                </bufferGeometry>
                <shaderMaterial
                    ref={matRef}
                    vertexShader={SAT_VERTEX}
                    fragmentShader={SAT_FRAGMENT}
                    uniforms={uniforms}
                    transparent
                    depthWrite={false}
                    blending={THREE.AdditiveBlending}
                />
            </points>

            <mesh ref={beaconRef} visible={false}>
                <sphereGeometry args={[0.018, 16, 16]} />
                <meshBasicMaterial color="#38BDF8" transparent opacity={0.75} depthWrite={false} />
            </mesh>
        </group>
    );
}
