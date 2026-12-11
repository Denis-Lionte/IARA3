import * as THREE from 'three';
import { Kingdom } from '../types/species';
import { makeAnatomyMesh } from './internalAnatomy';

/**
 * Creates a standalone 3D cellular cross-section scene for each biological kingdom.
 * All meshes are tagged with `meshId` matching `species.json` cellModel hotspots.
 */
export function createCellularCrossSection(kingdom: Kingdom): THREE.Group {
  const group = new THREE.Group();
  group.name = `cell-scene-${kingdom.toLowerCase()}`;

  switch (kingdom) {
    case 'Plantae': {
      // Rigid rectangular/hexagonal Cellulose Cell Wall (cutaway half-box shell)
      group.add(
        makeAnatomyMesh(
          new THREE.BoxGeometry(1.48, 0.72, 1.08),
          0x15803d,
          'cell_wall',
          { position: [0, 0.36, 0], opacity: 0.42 }
        ),
        // Cytoplasmic base slab
        makeAnatomyMesh(
          new THREE.BoxGeometry(1.36, 0.22, 0.96),
          0x86efac,
          'cell_wall',
          { position: [0, 0.14, 0], opacity: 0.55 }
        ),
        // Large Central Vacuole
        makeAnatomyMesh(
          new THREE.SphereGeometry(0.36, 24, 18),
          0x38bdf8,
          'central_vacuole',
          { position: [-0.08, 0.34, 0.02], scale: [1.25, 0.68, 0.92], opacity: 0.78 }
        ),
        // Nucleus pushed to periphery
        makeAnatomyMesh(
          new THREE.SphereGeometry(0.17, 24, 18),
          0x9333ea,
          'nucleus',
          { position: [-0.42, 0.42, 0.16] }
        )
      );

      // Multiple green Chloroplasts
      const chloroplastCoords: [number, number, number][] = [
        [0.4, 0.42, 0.2],
        [0.46, 0.34, -0.22],
        [-0.36, 0.32, -0.26]
      ];
      for (const pos of chloroplastCoords) {
        group.add(
          makeAnatomyMesh(
            new THREE.CapsuleGeometry(0.065, 0.12, 8, 14),
            0x22c55e,
            'chloroplast',
            { position: pos, rotation: [0.4, 0.5, 1.1] }
          )
        );
      }

      // Mitochondria
      group.add(
        makeAnatomyMesh(
          new THREE.CapsuleGeometry(0.045, 0.1, 8, 12),
          0xf97316,
          'mitochondrion',
          { position: [0.22, 0.24, 0.32], rotation: [0.2, 0.8, 1.2] }
        ),
        makeAnatomyMesh(
          new THREE.CapsuleGeometry(0.045, 0.1, 8, 12),
          0xf97316,
          'mitochondrion',
          { position: [0.16, 0.32, -0.32], rotation: [0.5, 0.2, 1.0] }
        )
      );
      break;
    }

    case 'Fungi': {
      // Tubular Fungal Hypha (open half-cylinder cutaway)
      group.add(
        makeAnatomyMesh(
          new THREE.CylinderGeometry(0.42, 0.42, 1.56, 28, 1, true, 0, Math.PI * 1.25),
          0xd97706,
          'chitin_wall',
          { position: [0, 0.42, 0], rotation: [0, Math.PI * 0.15, Math.PI / 2], opacity: 0.72 }
        ),
        // Inner Ergosterol Cell Membrane
        makeAnatomyMesh(
          new THREE.CylinderGeometry(0.37, 0.37, 1.52, 24, 1, true, 0, Math.PI * 1.25),
          0xfef08a,
          'cell_membrane',
          { position: [0, 0.42, 0], rotation: [0, Math.PI * 0.15, Math.PI / 2], opacity: 0.55 }
        ),
        // Perforated Septum (Ring with central pore)
        makeAnatomyMesh(
          new THREE.TorusGeometry(0.24, 0.11, 14, 28),
          0xf59e0b,
          'septum',
          { position: [0.02, 0.42, 0], rotation: [0, Math.PI / 2, 0] }
        ),
        // Nuclei (dikaryotic pair)
        makeAnatomyMesh(
          new THREE.SphereGeometry(0.13, 22, 18),
          0x7c3aed,
          'nucleus',
          { position: [-0.38, 0.4, 0.04] }
        ),
        makeAnatomyMesh(
          new THREE.SphereGeometry(0.11, 22, 18),
          0x8b5cf6,
          'nucleus',
          { position: [-0.58, 0.42, -0.06] }
        ),
        // Fungal Vacuole
        makeAnatomyMesh(
          new THREE.SphereGeometry(0.16, 20, 16),
          0x0ea5e9,
          'vacuole',
          { position: [0.38, 0.4, 0.04], scale: [1.3, 0.85, 0.9], opacity: 0.82 }
        ),
        // Mitochondria
        makeAnatomyMesh(
          new THREE.CapsuleGeometry(0.045, 0.11, 8, 12),
          0xef4444,
          'mitochondrion',
          { position: [-0.2, 0.28, 0.18], rotation: [0.4, 0.3, 1.2] }
        ),
        makeAnatomyMesh(
          new THREE.CapsuleGeometry(0.045, 0.11, 8, 12),
          0xef4444,
          'mitochondrion',
          { position: [0.24, 0.3, -0.18], rotation: [0.2, 0.7, 1.1] }
        )
      );
      break;
    }

    case 'Animalia': {
      // Flexible Plasma Membrane (hemisphere cutaway)
      group.add(
        makeAnatomyMesh(
          new THREE.SphereGeometry(0.72, 32, 24, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.58),
          0x38bdf8,
          'plasma_membrane',
          { position: [0, 0.42, 0], opacity: 0.55 }
        ),
        // Cytoplasmic cross-section disc
        makeAnatomyMesh(
          new THREE.CylinderGeometry(0.68, 0.68, 0.06, 32),
          0xbae6fd,
          'cytoplasm',
          { position: [0, 0.3, 0], opacity: 0.65 }
        ),
        // Central Nucleus
        makeAnatomyMesh(
          new THREE.SphereGeometry(0.2, 24, 20),
          0x6366f1,
          'nucleus',
          { position: [0, 0.42, 0] }
        ),
        // Endoplasmic Reticulum (folded ribbon arcs around nucleus)
        makeAnatomyMesh(
          new THREE.TorusGeometry(0.32, 0.04, 12, 28, Math.PI * 1.1),
          0xa855f7,
          'endoplasmic_reticulum',
          { position: [-0.04, 0.36, 0.04], rotation: [Math.PI / 2.2, 0.2, 0.6] }
        ),
        // Golgi Apparatus (stacked cisternae)
        makeAnatomyMesh(
          new THREE.TorusGeometry(0.16, 0.028, 10, 20, Math.PI * 0.85),
          0xf59e0b,
          'golgi_apparatus',
          { position: [0.34, 0.38, 0.16], rotation: [Math.PI / 2, 0.3, -0.4] }
        ),
        makeAnatomyMesh(
          new THREE.TorusGeometry(0.12, 0.025, 10, 20, Math.PI * 0.85),
          0xfbbf24,
          'golgi_apparatus',
          { position: [0.38, 0.42, 0.18], rotation: [Math.PI / 2, 0.3, -0.4] }
        ),
        // Mitochondria
        makeAnatomyMesh(
          new THREE.CapsuleGeometry(0.05, 0.12, 8, 12),
          0xef4444,
          'mitochondria',
          { position: [-0.28, 0.32, -0.26], rotation: [0.3, 0.6, 1.2] }
        ),
        makeAnatomyMesh(
          new THREE.CapsuleGeometry(0.05, 0.12, 8, 12),
          0xef4444,
          'mitochondria',
          { position: [0.26, 0.32, -0.28], rotation: [0.5, 0.1, 1.0] }
        )
      );
      break;
    }
  }

  return group;
}
