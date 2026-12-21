import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const SAT_VERTEX = `
attribute float aFlag;
attribute float aIndex;
uniform float uRegimeMask;
uniform float uSelectedIndex;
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

    float baseSize = vSelected > 0.5 ? 16.0 : (regime > 1.5 ? 5.5 : 4.2);
    float scaled = clamp(baseSize * (3.2 / max(-mvPos.z, 0.5)), 2.5, 22.0) * uPixelRatio;
    gl_PointSize = vVisible > 0.5 ? scaled : 0.0;
}
`;

const SAT_FRAGMENT = `
varying float vVisible;
varying float vRegime;
varying float vSelected;

void main() {
    if (vVisible < 0.5) discard;

    vec2 c = gl_PointCoord - vec2(0.5);
    float r = length(c);
    if (r > 0.5) discard;

    vec3 color = vec3(0.220, 0.741, 0.973); // LEO #38BDF8
    if (vRegime > 0.5 && vRegime < 1.5) {
        color = vec3(0.506, 0.549, 0.973);  // MEO #818CF8
    } else if (vRegime >= 1.5 && vRegime < 2.5) {
        color = vec3(0.204, 0.827, 0.600);  // GEO #34D399
    } else if (vRegime >= 2.5) {
        color = vec3(0.957, 0.447, 0.714);  // HEO #F472B6
    }

    if (vSelected > 0.5) {
        color = vec3(1.0, 0.95, 0.55);
    }

    float alpha = smoothstep(0.5, 0.1, r);
    gl_FragColor = vec4(color, alpha * (vSelected > 0.5 ? 1.0 : 0.92));
}
`;

export interface PendingFrameBuffer {
    positions: Float32Array;
    flags: Uint8Array;
}

interface SatelliteCloudProps {
    count: number;
    pendingFrameRef: React.MutableRefObject<PendingFrameBuffer | null>;
    onConsumedFrame: (positions: Float32Array, flags: Uint8Array) => void;
    regimeMask: number;
    selectedIndex: number | null;
}

export function SatelliteCloud({
    count,
    pendingFrameRef,
    onConsumedFrame,
    regimeMask,
    selectedIndex,
}: SatelliteCloudProps) {
    const geomRef = useRef<THREE.BufferGeometry>(null);
    const matRef = useRef<THREE.ShaderMaterial>(null);

    const uniforms = useMemo(
        () => ({
            uRegimeMask: { value: regimeMask },
            uSelectedIndex: { value: selectedIndex ?? -1 },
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
        }
    }, [selectedIndex]);

    useFrame(() => {
        const frame = pendingFrameRef.current;
        const geom = geomRef.current;
        if (!frame || !geom || count === 0) {
            return;
        }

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
        }

        onConsumedFrame(frame.positions, frame.flags);
    });

    if (count === 0) {
        return null;
    }

    return (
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
    );
}
