import { useEffect, useState } from 'react';
import { Download, Printer, X } from 'lucide-react';
import QRCode from 'qrcode';

interface MarkerCardModalProps {
  open: boolean;
  onClose: () => void;
}

const MARKER_SPECIES = [
  { id: 0, payload: 'IARA3:0', label: 'Sunflower (Plantae)' },
  { id: 1, payload: 'IARA3:1', label: 'Mushroom (Fungi)' },
  { id: 2, payload: 'IARA3:2', label: 'Common Frog (Animalia)' }
];

export function MarkerCardModal({ open, onClose }: MarkerCardModalProps) {
  const [svgs, setSvgs] = useState<Record<number, string>>({});

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    Promise.all(
      MARKER_SPECIES.map(async (m) => {
        const svg = await QRCode.toString(m.payload, {
          type: 'svg',
          margin: 2,
          errorCorrectionLevel: 'M'
        });
        return [m.id, svg] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      setSvgs(Object.fromEntries(entries));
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
    a.download = `iara3-qr-${id}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Printable AR QR Cards">
      <div className="marker-modal wide">
        <div className="info-header">
          <div>
            <span className="eyebrow">Standard QR Anchors (Zero False Positives)</span>
            <h2>BioExplorer QR Cards</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close QR cards">
            <X size={16} />
          </button>
        </div>

        <p className="role-text">
          Show one or multiple QR cards to your camera in <strong>AR Mode</strong>. Each QR code pins its species with zero background false positives.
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
