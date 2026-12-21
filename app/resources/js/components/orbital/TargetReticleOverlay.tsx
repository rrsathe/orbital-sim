import { useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

interface ReticleProjectorProps {
    selectedPosRef: React.MutableRefObject<THREE.Vector3 | null>;
    reticleDomRef: React.RefObject<HTMLDivElement | null>;
}

/**
 * Projects the selected satellite's 3D scene position to 2D viewport pixels inside `useFrame`
 * and mutates the reticle DOM transform directly (zero React re-renders).
 */
export function ReticleProjector({ selectedPosRef, reticleDomRef }: ReticleProjectorProps) {
    const { camera, size } = useThree();
    const projVec = useMemo(() => new THREE.Vector3(), []);
    const camToSat = useMemo(() => new THREE.Vector3(), []);
    const camToCenter = useMemo(() => new THREE.Vector3(), []);

    useFrame(() => {
        const el = reticleDomRef.current;
        const satPos = selectedPosRef.current;
        if (!el) return;

        if (!satPos) {
            el.style.opacity = '0';
            return;
        }

        // Earth occlusion test against unit sphere (radius ~0.996)
        camToSat.subVectors(satPos, camera.position);
        const satDist = camToSat.length();
        const rayDir = camToSat.clone().divideScalar(Math.max(satDist, 1e-6));
        camToCenter.copy(camera.position).negate();
        const proj = camToCenter.dot(rayDir);
        let occluded = false;
        if (proj > 0 && proj < satDist) {
            const perpSq = camToCenter.lengthSq() - proj * proj;
            if (perpSq < 0.99 * 0.99) {
                occluded = true;
            }
        }

        projVec.copy(satPos).project(camera);
        const inFrustum = projVec.z >= -1 && projVec.z <= 1;

        if (!inFrustum || occluded) {
            el.style.opacity = '0';
            return;
        }

        const x = (projVec.x * 0.5 + 0.5) * size.width;
        const y = (-projVec.y * 0.5 + 0.5) * size.height;
        el.style.opacity = '1';
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    });

    return null;
}

interface TargetReticleOverlayProps {
    reticleDomRef: React.RefObject<HTMLDivElement | null>;
    label: string | null;
}

export function TargetReticleOverlay({ reticleDomRef, label }: TargetReticleOverlayProps) {
    return (
        <div
            ref={reticleDomRef}
            className="pointer-events-none fixed top-0 left-0 z-10 opacity-0 transition-opacity duration-150"
            style={{ willChange: 'transform, opacity' }}
        >
            <div className="relative -translate-x-1/2 -translate-y-1/2">
                {/* 26x26 Aerospace Corner Brackets */}
                <div className="relative h-7 w-7">
                    <span className="absolute top-0 left-0 h-2 w-2 border-t-2 border-l-2 border-[#38BDF8]" />
                    <span className="absolute top-0 right-0 h-2 w-2 border-t-2 border-r-2 border-[#38BDF8]" />
                    <span className="absolute bottom-0 left-0 h-2 w-2 border-b-2 border-l-2 border-[#38BDF8]" />
                    <span className="absolute right-0 bottom-0 h-2 w-2 border-r-2 border-b-2 border-[#38BDF8]" />
                </div>
                {label && (
                    <div className="absolute top-1/2 left-8 -translate-y-1/2 whitespace-nowrap rounded border border-[#38BDF8]/40 bg-[#080C14]/85 px-2 py-0.5 font-mono text-[10px] tracking-wider text-[#F1F5F9] tabular-nums backdrop-blur-md">
                        {label}
                    </div>
                )}
            </div>
        </div>
    );
}
