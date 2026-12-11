# 3D Assets Attribution & Inventory

All external 3D organism models are stored locally under `public/models/organisms/` and sourced exclusively from open-license repositories (`CC0` or `CC-BY`).

## External Organism `.glb` Models

| Local Path | Species / Role | Model Title & Creator | Source URL | License | Required Attribution / Notes | File Size |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `public/models/organisms/sunflower.glb` | **Plantae** — Flowering Dicot Plant (*Helianthus annuus* / Sunflower) | **Sunflower** by Poly by Google | https://poly.pizza/m/ce4GXw3VYE5 | `CC-BY 3.0` | "Sunflower" by Poly by Google, licensed under CC-BY 3.0 (via Poly Pizza). | 180.79 KB |
| `public/models/organisms/mushroom.glb` | **Fungi** — Gilled Mushroom (*Amanita* / Toadstool) | **Mushroom** by jeremy | https://poly.pizza/m/2DAaKHD48ZP | `CC-BY 3.0` | "Mushroom" by jeremy, licensed under CC-BY 3.0 (via Poly Pizza). | 21.54 KB |
| `public/models/organisms/frog.glb` | **Animalia** — Common Frog (*Rana temporaria* / Frog) | **Frog** by Quaternius | https://poly.pizza/m/9Z2V8fpazF | `CC0 1.0` (Public Domain) | "Frog" by Quaternius, dedicated to the Public Domain (CC0) via Poly Pizza. | 573.59 KB |

## Procedural Internal Anatomy & Cellular Cross-Sections

Because the public `.glb` organism models above are hollow outer shells, the following layers are generated procedurally in Three.js (`src/three/internalAnatomy.ts` and `src/three/cellularModels.ts`) and grounded accurately to each normalized model's bounding box:

- **Internal Mid-Section Organ / Tissue Layers (`src/three/internalAnatomy.ts`):**
  - **Plantae (Sunflower):** Epidermis, Cortex, Vascular Cambium, Xylem, Phloem, Pith.
  - **Fungi (Mushroom):** Pileus (Cap), Lamellae (Gills), Spores / Basidia, Annulus (Ring), Stipe (Stem), Volva, Mycelium (Hyphae).
  - **Animalia (Frog):** Brain / Nervous System, Heart, Lungs, Liver, Stomach, Intestine.
- **Standalone Cellular Cross-Section Scenes (`src/three/cellularModels.ts`):**
  - **Plant Mesophyll Cell:** Cell Wall, Central Vacuole, Chloroplast, Nucleus, Mitochondrion.
  - **Fungal Cell / Hypha:** Chitin Cell Wall, Cell Membrane, Septum, Nucleus, Vacuole, Mitochondrion.
  - **Animal Eukaryotic Cell:** Plasma Membrane, Cytoplasm, Nucleus, Endoplasmic Reticulum, Golgi Apparatus, Mitochondria.
