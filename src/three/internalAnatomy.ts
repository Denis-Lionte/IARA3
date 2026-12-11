import * as THREE from 'three';

/**
 * Helper to create a labeled anatomical mesh with standard PBR properties
 * and a `meshId` tag for hotspot highlight matching.
 */
export function makeAnatomyMesh(
  geometry: THREE.BufferGeometry,
  color: number,
  meshId: string,
  options: {
    position?: [number, number, number];
    rotation?: [number, number, number];
    scale?: [number, number, number];
    opacity?: number;
    roughness?: number;
    metalness?: number;
  } = {}
): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: options.roughness ?? 0.48,
    metalness: options.metalness ?? 0.08,
    transparent: (options.opacity ?? 1) < 1,
    opacity: options.opacity ?? 1,
    side: THREE.DoubleSide
  });
  const mesh = new THREE.Mesh(geometry, mat);
  if (options.position) mesh.position.set(...options.position);
  if (options.rotation) mesh.rotation.set(...options.rotation);
  if (options.scale) mesh.scale.set(...options.scale);
  mesh.userData.meshId = meshId;
  mesh.userData.baseEmissive = mat.emissive.getHex();
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds an anatomically grounded internal mid-section layer for a given species ID.
 * Positioned in normalized organism coordinates (grounded at y = 0, height ~ 1.6).
 */
export function createInternalAnatomyGroup(speciesId: string): THREE.Group {
  const group = new THREE.Group();
  group.name = `internal-anatomy-${speciesId}`;

  switch (speciesId) {
    case 'sunflower': {
      // Concentric dicot stem cross-section + longitudinal vascular bundles
      group.add(
        makeAnatomyMesh(
          new THREE.CylinderGeometry(0.11, 0.125, 0.78, 24, 1, true, 0, Math.PI),
          0x16a34a,
          'epidermis',
          { position: [0, 0.44, 0], rotation: [0, Math.PI * 0.5, 0], opacity: 0.72 }
        ),
        makeAnatomyMesh(
          new THREE.CylinderGeometry(0.095, 0.11, 0.76, 24, 1, true, 0, Math.PI),
          0x84cc16,
          'cortex',
          { position: [0, 0.44, 0], rotation: [0, Math.PI * 0.5, 0], opacity: 0.85 }
        ),
        makeAnatomyMesh(
          new THREE.CylinderGeometry(0.068, 0.074, 0.76, 24),
          0xfacc15,
          'vascular_cambium',
          { position: [0, 0.44, 0] }
        ),
        makeAnatomyMesh(
          new THREE.CylinderGeometry(0.042, 0.048, 0.77, 18),
          0xfef08a,
          'pith',
          { position: [0, 0.44, 0] }
        )
      );

      // Ring of vascular bundles (phloem outer, xylem inner)
      const bundleCount = 8;
      for (let i = 0; i < bundleCount; i++) {
        const angle = (i / bundleCount) * Math.PI * 2;
        const rPhloem = 0.078;
        const rXylem = 0.056;
        group.add(
          makeAnatomyMesh(
            new THREE.CylinderGeometry(0.013, 0.013, 0.76, 10),
            0x0ea5e9,
            'phloem',
            { position: [Math.cos(angle) * rPhloem, 0.44, Math.sin(angle) * rPhloem] }
          ),
          makeAnatomyMesh(
            new THREE.CylinderGeometry(0.015, 0.015, 0.76, 10),
            0xdc2626,
            'xylem',
            { position: [Math.cos(angle) * rXylem, 0.44, Math.sin(angle) * rXylem] }
          )
        );
      }
      break;
    }

    case 'amanita-mushroom': {
      // Pileus inner context (flesh)
      group.add(
        makeAnatomyMesh(
          new THREE.SphereGeometry(0.36, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.5),
          0xfef3c7,
          'pileus',
          { position: [0, 1.02, 0], scale: [1.1, 0.72, 1.1] }
        )
      );

      // Radiating Lamellae (Gills) beneath the cap
      const gillCount = 18;
      for (let i = 0; i < gillCount; i++) {
        const angle = (i / gillCount) * Math.PI * 2;
        group.add(
          makeAnatomyMesh(
            new THREE.BoxGeometry(0.28, 0.09, 0.012),
            0xfde68a,
            'lamellae',
            {
              position: [Math.cos(angle) * 0.21, 0.96, Math.sin(angle) * 0.21],
              rotation: [0, -angle, 0]
            }
          )
        );
      }

      // Spores / Basidia cluster along gill margins
      for (let i = 0; i < 14; i++) {
        const angle = (i / 14) * Math.PI * 2;
        group.add(
          makeAnatomyMesh(
            new THREE.SphereGeometry(0.018, 10, 10),
            0xf97316,
            'spores',
            { position: [Math.cos(angle) * 0.26, 0.91, Math.sin(angle) * 0.26] }
          )
        );
      }

      // Annulus (Ring), Stipe (Stem), Volva, and Mycelium (Hyphae)
      group.add(
        makeAnatomyMesh(
          new THREE.TorusGeometry(0.115, 0.022, 12, 24),
          0xfef9c3,
          'annulus',
          { position: [0, 0.68, 0], rotation: [Math.PI / 2, 0, 0] }
        ),
        makeAnatomyMesh(
          new THREE.CylinderGeometry(0.075, 0.11, 0.88, 18),
          0xf5f5f4,
          'stipe',
          { position: [0, 0.54, 0] }
        ),
        makeAnatomyMesh(
          new THREE.CylinderGeometry(0.16, 0.12, 0.22, 18, 1, true),
          0xe7e5e4,
          'volva',
          { position: [0, 0.16, 0] }
        )
      );

      // Branching subterranean mycelium hyphae
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        group.add(
          makeAnatomyMesh(
            new THREE.CylinderGeometry(0.008, 0.005, 0.34, 8),
            0xfdba74,
            'mycelium',
            {
              position: [Math.cos(angle) * 0.18, 0.04, Math.sin(angle) * 0.18],
              rotation: [Math.sin(angle) * 1.2, 0, -Math.cos(angle) * 1.2]
            }
          )
        );
      }
      break;
    }

    case 'common-frog': {
      // Frog internal organs positioned snugly inside the normalized frog head & torso (y = 0.14..0.30)
      group.add(
        // Brain & dorsal spinal cord
        makeAnatomyMesh(
          new THREE.SphereGeometry(0.042, 16, 14),
          0xf472b6,
          'brain',
          { position: [0, 0.28, 0.24], scale: [1.1, 0.8, 1.3] }
        ),
        makeAnatomyMesh(
          new THREE.CylinderGeometry(0.013, 0.011, 0.38, 10),
          0xf9a8d4,
          'brain',
          { position: [0, 0.24, 0.02], rotation: [Math.PI / 2.1, 0, 0] }
        ),
        // Three-chambered Heart
        makeAnatomyMesh(
          new THREE.SphereGeometry(0.042, 18, 16),
          0xef4444,
          'heart',
          { position: [0, 0.21, 0.12], scale: [0.95, 1.05, 0.9] }
        ),
        // Paired sac-like Lungs
        makeAnatomyMesh(
          new THREE.SphereGeometry(0.052, 16, 14),
          0xfb7185,
          'lungs',
          { position: [0.1, 0.22, 0.04], scale: [0.85, 0.75, 1.3] }
        ),
        makeAnatomyMesh(
          new THREE.SphereGeometry(0.052, 16, 14),
          0xfb7185,
          'lungs',
          { position: [-0.1, 0.22, 0.04], scale: [0.85, 0.75, 1.3] }
        ),
        // Trilobed Liver
        makeAnatomyMesh(
          new THREE.SphereGeometry(0.062, 16, 14),
          0x9a3412,
          'liver',
          { position: [-0.07, 0.18, 0.01], scale: [1.15, 0.75, 1.0] }
        ),
        // Stomach
        makeAnatomyMesh(
          new THREE.CapsuleGeometry(0.036, 0.09, 8, 14),
          0xf59e0b,
          'stomach',
          { position: [0.05, 0.17, -0.05], rotation: [0.3, 0.2, 0.9] }
        ),
        // Coiled Intestine
        makeAnatomyMesh(
          new THREE.TorusKnotGeometry(0.048, 0.016, 48, 8, 2, 3),
          0xfbbf24,
          'intestine',
          { position: [-0.01, 0.15, -0.14], scale: [1.05, 0.65, 0.95] }
        )
      );
      break;
    }

    default:
      break;
  }

  return group;
}
