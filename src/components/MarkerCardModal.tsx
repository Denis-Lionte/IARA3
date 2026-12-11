import { useEffect, useState } from 'react';
import { Download, Printer, X } from 'lucide-react';
import { ensureArucoLoaded } from '../three/MarkerARTracker';

interface MarkerCardModalProps {
  open: boolean;
  onClose: () => void;
}

export function MarkerCardModal({ open, onClose }: MarkerCardModalProps) {
  const [svgMarkup, setSvgMarkup] = useState<string>('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    ensureArucoLoaded().then(() => {
      if (cancelled || !window.AR) return;
      const dict = new window.AR.Dictionary('ARUCO_MIP_36h12');
      setSvgMarkup(dict.generateSVG(0));
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const handleDownload = () => {
    if (!svgMarkup) return;
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'iara3-ar-marker-card.svg';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Printable AR Marker Card">
      <div className="marker-modal">
        <div className="info-header">
          <div>
            <span className="eyebrow">Fiducial Anchor (ARUCO_MIP_36h12 #0)</span>
            <h2>BioExplorer AR Marker Card</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close marker card">
            <X size={16} />
          </button>
        </div>

        <p className="role-text">
          Print this card, open it on another phone/screen, or point your camera at it in <strong>AR Mode</strong>.
          The 3D specimen pins directly onto the marker with adaptive stabilization.
        </p>

        <div className="marker-card-frame">
          <div
            className="marker-svg-box"
            dangerouslySetInnerHTML={{ __html: svgMarkup }}
          />
          <span className="marker-caption">IARA3 BIODIVERSITY ANCHOR • KEEP WHITE BORDER VISIBLE</span>
        </div>

        <div className="modal-actions">
          <button type="button" className="ctrl-btn primary" onClick={handleDownload}>
            <Download size={16} />
            <span>Download SVG</span>
          </button>
          <button type="button" className="ctrl-btn primary" onClick={() => window.print()}>
            <Printer size={16} />
            <span>Print Card</span>
          </button>
        </div>
      </div>
    </div>
  );
}
