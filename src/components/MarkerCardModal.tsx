import { useEffect, useState } from 'react';
import { Download, Printer, X } from 'lucide-react';
import { ensureArucoLoaded } from '../three/MarkerARTracker';

interface MarkerCardModalProps {
  open: boolean;
  onClose: () => void;
}

const MARKER_SPECIES = [
  { id: 0, label: 'Sunflower (Plantae)' },
  { id: 1, label: 'Mushroom (Fungi)' },
  { id: 2, label: 'Common Frog (Animalia)' }
];

export function MarkerCardModal({ open, onClose }: MarkerCardModalProps) {
  const [svgs, setSvgs] = useState<Record<number, string>>({});

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    ensureArucoLoaded().then(() => {
      if (cancelled || !window.AR) return;
      const dict = new window.AR.Dictionary('ARUCO_MIP_36h12');
      const next: Record<number, string> = {};
      for (const m of MARKER_SPECIES) {
        next[m.id] = dict.generateSVG(m.id);
      }
      setSvgs(next);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const handleDownload = (id: number) => {
    const markup = svgs[id];
    if (!markup) return;
    const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `iara3-marker-${id}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Printable AR Marker Cards">
      <div className="marker-modal wide">
        <div className="info-header">
          <div>
            <span className="eyebrow">Multi-Object AR Anchors (ARUCO_MIP_36h12)</span>
            <h2>BioExplorer Marker Cards</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close marker cards">
            <X size={16} />
          </button>
        </div>

        <p className="role-text">
          Show one or multiple cards to your camera in <strong>AR Mode</strong>. Each card pins its species simultaneously without overlapping.
        </p>

        <div className="marker-grid">
          {MARKER_SPECIES.map((m) => (
            <div key={m.id} className="marker-card-frame compact">
              <div
                className="marker-svg-box small"
                dangerouslySetInnerHTML={{ __html: svgs[m.id] ?? '' }}
              />
              <span className="marker-caption">#{m.id} • {m.label}</span>
              <button type="button" className="mini-dl-btn" onClick={() => handleDownload(m.id)}>
                <Download size={12} />
                <span>SVG</span>
              </button>
            </div>
          ))}
        </div>

        <div className="modal-actions">
          <button type="button" className="ctrl-btn primary" onClick={() => window.print()}>
            <Printer size={16} />
            <span>Print All Cards</span>
          </button>
        </div>
      </div>
    </div>
  );
}
