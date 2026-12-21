import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { CameraPreset } from './types';

interface CameraRigProps {
    preset: CameraPreset;
    presetSeq: number;
    chaseMode: boolean;
    selectedPosRef: React.MutableRefObject<THREE.Vector3 | null>;
}

export function CameraRig({ preset, presetSeq, chaseMode, selectedPosRef }: CameraRigProps) {
    const controlsRef = useRef<OrbitControlsImpl | null>(null);
    const { camera } = useThree();

    const animatingRef = useRef(false);
    const targetCamPosRef = useRef(new THREE.Vector3(0, 1.35, 3.1));
    const targetLookAtRef = useRef(new THREE.Vector3(0, 0, 0));

    useEffect(() => {
        if (presetSeq === 0) return;

        if (preset === 'GLOBAL') {
            targetCamPosRef.current.set(0.9, 1.25, 2.95);
            targetLookAtRef.current.set(0, 0, 0);
            animatingRef.current = true;
        } else if (preset === 'POLAR') {
            targetCamPosRef.current.set(0.0, 3.35, 0.25);
            targetLookAtRef.current.set(0, 0, 0);
            animatingRef.current = true;
        } else if (preset === 'GEO') {
            targetCamPosRef.current.set(0.0, 4.2, 10.5);
            targetLookAtRef.current.set(0, 0, 0);
            animatingRef.current = true;
        } else if (preset === 'FOCUS' && selectedPosRef.current) {
            const p = selectedPosRef.current;
            const r = p.length();
            const dir = p.clone().normalize();
            // Frame selected satellite from slightly above & behind
            targetCamPosRef.current
                .copy(dir)
                .multiplyScalar(r + 0.95)
                .add(new THREE.Vector3(0.25, 0.35, 0.25));
            targetLookAtRef.current.copy(p).multiplyScalar(0.55);
            animatingRef.current = true;
        }
    }, [preset, presetSeq, selectedPosRef]);

    useFrame((_, delta) => {
        const controls = controlsRef.current;
        if (!controls) return;

        const alpha = 1 - Math.exp(-5.0 * Math.min(delta, 0.1));

        if (chaseMode && selectedPosRef.current) {
            controls.target.lerp(selectedPosRef.current, alpha * 1.4);
        } else if (animatingRef.current) {
            camera.position.lerp(targetCamPosRef.current, alpha);
            controls.target.lerp(targetLookAtRef.current, alpha);
            if (camera.position.distanceTo(targetCamPosRef.current) < 0.015) {
                animatingRef.current = false;
            }
        }

        controls.update();
    });

    return (
        <OrbitControls
            ref={controlsRef}
            enableDamping
            dampingFactor={0.06}
            minDistance={1.22}
            maxDistance={16}
            onStart={() => {
                animatingRef.current = false;
            }}
        />
    );
}
