import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const ATMO_VERTEX = `
varying vec3 vNormalWorld;
varying vec3 vViewDir;

void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const ATMO_FRAGMENT = `
uniform vec3 uSunDir;
uniform float uShowTerminator;
varying vec3 vNormalWorld;
varying vec3 vViewDir;

void main() {
    vec3 n = normalize(vNormalWorld);
    vec3 v = normalize(vViewDir);
    float ndotv = clamp(dot(n, v), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 3.8);

    float sunFactor = uShowTerminator > 0.5
        ? smoothstep(-0.35, 0.55, dot(n, normalize(uSunDir)))
        : 0.75;

    vec3 dayGlow = vec3(0.22, 0.74, 0.97);
    vec3 twilightGlow = vec3(0.14, 0.44, 0.72);
    vec3 color = mix(twilightGlow, dayGlow, sunFactor);
    float alpha = fresnel * (0.14 + 0.36 * sunFactor);

    gl_FragColor = vec4(color, alpha);
}
`;

export function Atmosphere({
    sunDirRef,
    showTerminator,
}: {
    sunDirRef: React.MutableRefObject<[number, number, number]>;
    showTerminator: boolean;
}) {
    const matRef = useRef<THREE.ShaderMaterial>(null);

    const uniforms = useMemo(
        () => ({
            uSunDir: { value: new THREE.Vector3(1, 0, 0) },
            uShowTerminator: { value: showTerminator ? 1.0 : 0.0 },
        }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [],
    );

    useFrame(() => {
        if (!matRef.current) return;
        const [sx, sy, sz] = sunDirRef.current;
        matRef.current.uniforms.uSunDir.value.set(sx, sy, sz);
        matRef.current.uniforms.uShowTerminator.value = showTerminator ? 1.0 : 0.0;
    });

    return (
        <mesh scale={[1.045, 1.0415, 1.045]}>
            <sphereGeometry args={[1, 64, 64]} />
            <shaderMaterial
                ref={matRef}
                vertexShader={ATMO_VERTEX}
                fragmentShader={ATMO_FRAGMENT}
                uniforms={uniforms}
                transparent
                blending={THREE.AdditiveBlending}
                depthWrite={false}
                side={THREE.BackSide}
            />
        </mesh>
    );
}
