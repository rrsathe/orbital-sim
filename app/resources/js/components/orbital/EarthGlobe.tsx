import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const EARTH_VERTEX = `
varying vec3 vNormalWorld;
varying vec3 vLocalPos;
varying vec3 vViewDir;

void main() {
    vLocalPos = normalize(position);
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const EARTH_FRAGMENT = `
uniform vec3 uSunDir;
varying vec3 vNormalWorld;
varying vec3 vLocalPos;
varying vec3 vViewDir;

// Lightweight procedural continent mask in ECEF Y-up sphere space
float hash3(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
            mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
        mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
            mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y),
        f.z
    );
}

float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
        v += a * noise3(p);
        p *= 2.07;
        a *= 0.5;
    }
    return v;
}

void main() {
    vec3 n = normalize(vLocalPos);
    float lat = asin(clamp(n.y, -1.0, 1.0));
    float lon = atan(-n.z, n.x);

    // Subtle procedural continents + lat/lon graticule
    float continent = smoothstep(0.49, 0.56, fbm(n * 3.1 + vec3(1.4, 0.2, 2.7)));
    float latLine = smoothstep(0.985, 0.998, cos(lat * 12.0));
    float lonLine = smoothstep(0.985, 0.998, cos(lon * 12.0));
    float grid = max(latLine, lonLine) * 0.22;

    float sunDot = dot(normalize(vNormalWorld), normalize(uSunDir));
    float dayMix = smoothstep(-0.12, 0.16, sunDot);

    vec3 oceanDay = vec3(0.035, 0.095, 0.155);
    vec3 landDay = vec3(0.075, 0.175, 0.235);
    vec3 dayColor = mix(oceanDay, landDay, continent) * (0.35 + 0.65 * max(sunDot, 0.0));

    vec3 oceanNight = vec3(0.012, 0.018, 0.028);
    vec3 landNight = vec3(0.022, 0.032, 0.045);
    float cityGlow = continent * smoothstep(0.58, 0.72, fbm(n * 18.0)) * (1.0 - dayMix);
    vec3 nightColor = mix(oceanNight, landNight, continent) + vec3(0.38, 0.65, 0.80) * cityGlow * 0.45;

    vec3 baseColor = mix(nightColor, dayColor, dayMix);
    baseColor += vec3(0.18, 0.42, 0.55) * grid;

    // Terminator cyan twilight band
    float twilight = exp(-pow(sunDot * 9.0, 2.0));
    baseColor += vec3(0.16, 0.45, 0.60) * twilight * 0.28;

    // Fresnel limb glow
    float fresnel = pow(1.0 - max(dot(normalize(vNormalWorld), normalize(vViewDir)), 0.0), 3.4);
    baseColor += vec3(0.22, 0.62, 0.82) * fresnel * 0.45;

    gl_FragColor = vec4(baseColor, 1.0);
}
`;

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
varying vec3 vNormalWorld;
varying vec3 vViewDir;

void main() {
    float rim = pow(1.0 - max(dot(normalize(vNormalWorld), normalize(vViewDir)), 0.0), 4.0);
    gl_FragColor = vec4(0.22, 0.74, 0.97, rim * 0.38);
}
`;

interface EarthGlobeProps {
    sunDirRef: React.MutableRefObject<[number, number, number]>;
}

export function EarthGlobe({ sunDirRef }: EarthGlobeProps) {
    const earthMatRef = useRef<THREE.ShaderMaterial>(null);

    const earthUniforms = useMemo(
        () => ({
            uSunDir: { value: new THREE.Vector3(1, 0, 0) },
        }),
        [],
    );

    useFrame(() => {
        if (earthMatRef.current) {
            const [sx, sy, sz] = sunDirRef.current;
            earthMatRef.current.uniforms.uSunDir.value.set(sx, sy, sz);
        }
    });

    return (
        <group>
            {/* WGS84 oblate spheroid: b/a = 1 - 1/298.257223563 = 0.996647189 */}
            <mesh scale={[1, 0.996647189, 1]}>
                <sphereGeometry args={[1, 72, 72]} />
                <shaderMaterial
                    ref={earthMatRef}
                    vertexShader={EARTH_VERTEX}
                    fragmentShader={EARTH_FRAGMENT}
                    uniforms={earthUniforms}
                />
            </mesh>
            <mesh scale={[1.028, 1.0245, 1.028]}>
                <sphereGeometry args={[1, 48, 48]} />
                <shaderMaterial
                    vertexShader={ATMO_VERTEX}
                    fragmentShader={ATMO_FRAGMENT}
                    transparent
                    blending={THREE.AdditiveBlending}
                    depthWrite={false}
                    side={THREE.BackSide}
                />
            </mesh>
        </group>
    );
}
