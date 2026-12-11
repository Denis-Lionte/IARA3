import { Hotspot } from '../types/species';
import { ProjectedHotspot } from '../three/BiodiversityViewer';

interface HotspotOverlayProps {
  hotspots: Hotspot[];
  projected: ProjectedHotspot[];
  selectedHotspotId: string | null;
  visible: boolean;
  onSelectHotspot: (hotspot: Hotspot) => void;
}

export function HotspotOverlay({
  hotspots,
  projected,
  selectedHotspotId,
  visible,
  onSelectHotspot
}: HotspotOverlayProps) {
  if (!visible) return null;

  const projMap = new Map(projected.map((p) => [p.id, p]));

  return (
    <div className="hotspot-layer" aria-label="Anatomy Pins">
      {hotspots.map((hotspot, index) => {
        const pos = projMap.get(hotspot.id);
        if (!pos || !pos.inFront) return null;

        const isSelected = hotspot.id === selectedHotspotId;
        return (
          <button
            key={hotspot.id}
            type="button"
            className={`hotspot-pin ${isSelected ? 'selected' : ''} ${pos.occluded ? 'occluded' : ''}`}
            style={{
              transform: `translate(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px) translate(-50%, -50%)`
            }}
            onClick={() => onSelectHotspot(hotspot)}
            title={hotspot.label}
            aria-label={`Inspect ${hotspot.label}`}
          >
            <span className="pin-num">{index + 1}</span>
            <span className="pin-label">{hotspot.label}</span>
          </button>
        );
      })}
    </div>
  );
}
