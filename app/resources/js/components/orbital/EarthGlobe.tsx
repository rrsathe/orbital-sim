import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const EARTH_VERTEX = `
varying vec3 vNormalWorld;
varying vec3 vLocalPos;
varying vec3 vViewDir;
varying vec2 vUv;

void main() {
    vUv = uv;
    vLocalPos = normalize(position);
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const EARTH_FRAGMENT = `
uniform vec3 uSunDir;
uniform float uShowTerminator;
uniform float uHasTextures;
uniform sampler2D uDayTex;
uniform sampler2D uNightTex;
uniform sampler2D uSpecTex;

varying vec3 vNormalWorld;
varying vec3 vLocalPos;
varying vec3 vViewDir;
varying vec2 vUv;

// Procedural fallback noise if textures are still loading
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
    vec3 n = normalize(vNormalWorld);
    vec3 v = normalize(vViewDir);
    vec3 l = normalize(uSunDir);

    float ndotl = dot(n, l);
    float dayMix = uShowTerminator > 0.5 ? smoothstep(-0.14, 0.18, ndotl) : 0.85;

    vec3 dayColor;
    vec3 nightColor;
    float oceanMask;

    if (uHasTextures > 0.5) {
        vec3 texDay = texture2D(uDayTex, vUv).rgb;
        vec3 texNight = texture2D(uNightTex, vUv).rgb;
        oceanMask = texture2D(uSpecTex, vUv).r;

        // Aerospace desaturated dark grading for NASA Blue Marble
        float luma = dot(texDay, vec3(0.299, 0.587, 0.114));
        vec3 graded = mix(vec3(luma), texDay, 0.65);
        dayColor = graded * (0.28 + 0.85 * max(ndotl, 0.05));
        dayColor = mix(dayColor, vec3(0.03, 0.075, 0.13), oceanMask * 0.35);

        // Warm-gold Black Marble city lights on night hemisphere
        vec3 darkBase = graded * 0.07 + vec3(0.012, 0.020, 0.034);
        vec3 cityTint = texNight * vec3(1.15, 0.92, 0.58);
        nightColor = darkBase + cityTint * 1.15;
    } else {
        float cont = smoothstep(0.49, 0.56, fbm(normalize(vLocalPos) * 3.1 + vec3(1.4, 0.2, 2.7)));
        oceanMask = 1.0 - cont;
        dayColor = mix(vec3(0.028, 0.068, 0.122), vec3(0.068, 0.135, 0.200), cont) * (0.35 + 0.75 * max(ndotl, 0.0));
        float city = cont * smoothstep(0.58, 0.72, fbm(normalize(vLocalPos) * 18.0));
        nightColor = mix(vec3(0.010, 0.016, 0.028), vec3(0.018, 0.028, 0.042), cont) + vec3(0.98, 0.78, 0.38) * city * 0.45;
    }

    vec3 color = mix(nightColor, dayColor, dayMix);

    // Subtle ocean solar specular glint
    if (uShowTerminator > 0.5 && ndotl > 0.0) {
        vec3 rDir = reflect(-l, n);
        float spec = pow(max(dot(rDir, v), 0.0), 32.0) * oceanMask * smoothstep(0.0, 0.2, ndotl);
        color += vec3(0.45, 0.75, 0.95) * spec * 0.28;
    }

    // Warm amber-coral atmospheric scatter along the twilight terminator
    if (uShowTerminator > 0.5) {
        float twilight = exp(-pow(ndotl * 10.0, 2.0));
        color += vec3(0.95, 0.48, 0.24) * twilight * 0.14;
    }

    // Subtle cyan limb fresnel
    float fresnel = pow(1.0 - max(dot(n, v), 0.0), 3.6);
    color += vec3(0.22, 0.74, 0.97) * fresnel * 0.26;

    gl_FragColor = vec4(color, 1.0);
}
`;

interface EarthGlobeProps {
    sunDirRef: React.MutableRefObject<[number, number, number]>;
    showTerminator: boolean;
}

export function EarthGlobe({ sunDirRef, showTerminator }: EarthGlobeProps) {
    const earthMatRef = useRef<THREE.ShaderMaterial>(null);

    const uniforms = useMemo(
        () => ({
            uSunDir: { value: new THREE.Vector3(1, 0, 0) },
            uShowTerminator: { value: showTerminator ? 1.0 : 0.0 },
            uHasTextures: { value: 0.0 },
            uDayTex: { value: null as THREE.Texture | null },
            uNightTex: { value: null as THREE.Texture | null },
            uSpecTex: { value: null as THREE.Texture | null },
        }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [],
    );

    useEffect(() => {
        const loader = new THREE.TextureLoader();
        let disposed = false;

        Promise.all([
            loader.loadAsync('/textures/earth_day.jpg'),
            loader.loadAsync('/textures/earth_night.jpg'),
            loader.loadAsync('/textures/earth_specular.png'),
        ])
            .then(([dayTex, nightTex, specTex]) => {
                if (disposed || !earthMatRef.current) return;
                dayTex.colorSpace = THREE.SRGBColorSpace;
                nightTex.colorSpace = THREE.SRGBColorSpace;
                dayTex.anisotropy = 8;
                nightTex.anisotropy = 8;
                earthMatRef.current.uniforms.uDayTex.value = dayTex;
                earthMatRef.current.uniforms.uNightTex.value = nightTex;
                earthMatRef.current.uniforms.uSpecTex.value = specTex;
                earthMatRef.current.uniforms.uHasTextures.value = 1.0;
            })
            .catch(() => {
                // Keep procedural FBM fallback active if textures fail to load
            });

        return () => {
            disposed = true;
        };
    }, []);

    useFrame(() => {
        if (!earthMatRef.current) return;
        const [sx, sy, sz] = sunDirRef.current;
        earthMatRef.current.uniforms.uSunDir.value.set(sx, sy, sz);
        earthMatRef.current.uniforms.uShowTerminator.value = showTerminator ? 1.0 : 0.0;
    });

    return (
        /* WGS84 oblate spheroid: b/a = 1 - 1/298.257223563 = 0.996647189 */
        <mesh scale={[1, 0.996647189, 1]}>
            <sphereGeometry args={[1, 96, 96]} />
            <shaderMaterial
                ref={earthMatRef}
                vertexShader={EARTH_VERTEX}
                fragmentShader={EARTH_FRAGMENT}
                uniforms={uniforms}
            />
        </mesh>
    );
}
