import { useMemo } from 'react';
import * as THREE from 'three';

const STAR_VERTEX = `
attribute float aSize;
attribute vec3 aColor;
varying vec3 vColor;

void main() {
    vColor = aColor;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = aSize;
}
`;

const STAR_FRAGMENT = `
varying vec3 vColor;

void main() {
    float r = length(gl_PointCoord - vec2(0.5));
    if (r > 0.5) discard;
    float alpha = smoothstep(0.5, 0.05, r) * 0.55;
    gl_FragColor = vec4(vColor, alpha);
}
`;

export function Starfield({ count = 3200 }: { count?: number }) {
    const { positions, colors, sizes } = useMemo(() => {
        const pos = new Float32Array(count * 3);
        const col = new Float32Array(count * 3);
        const sz = new Float32Array(count);

        // Deterministic LCG PRNG for reproducible background starfield
        let seed = 0x51a7_c0de;
        const rand = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 4294967296;
        };

        for (let i = 0; i < count; i++) {
            const u = rand();
            const v = rand();
            const theta = 2 * Math.PI * u;
            const phi = Math.acos(2 * v - 1);
            const r = 78 + rand() * 8;

            pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
            pos[i * 3 + 1] = r * Math.cos(phi);
            pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

            // Magnitude-weighted sizes
            const mag = Math.pow(rand(), 4.0);
            sz[i] = 1.0 + mag * 2.2;

            // Subtle stellar temperature palette (blue-white, pure white, warm amber)
            const temp = rand();
            const dim = 0.45 + mag * 0.55;
            if (temp < 0.25) {
                col[i * 3] = 0.72 * dim;
                col[i * 3 + 1] = 0.84 * dim;
                col[i * 3 + 2] = 1.0 * dim;
            } else if (temp > 0.85) {
                col[i * 3] = 1.0 * dim;
                col[i * 3 + 1] = 0.88 * dim;
                col[i * 3 + 2] = 0.72 * dim;
            } else {
                col[i * 3] = 0.92 * dim;
                col[i * 3 + 1] = 0.95 * dim;
                col[i * 3 + 2] = 1.0 * dim;
            }
        }

        return { positions: pos, colors: col, sizes: sz };
    }, [count]);

    return (
        <points frustumCulled={false}>
            <bufferGeometry>
                <bufferAttribute attach="attributes-position" args={[positions, 3]} />
                <bufferAttribute attach="attributes-aColor" args={[colors, 3]} />
                <bufferAttribute attach="attributes-aSize" args={[sizes, 1]} />
            </bufferGeometry>
            <shaderMaterial
                vertexShader={STAR_VERTEX}
                fragmentShader={STAR_FRAGMENT}
                transparent
                depthWrite={false}
                blending={THREE.AdditiveBlending}
            />
        </points>
    );
}
