import { Microscope, Sparkles, X } from 'lucide-react';
import { Hotspot, SceneMode, SpeciesEntry, ViewMode } from '../types/species';

interface InfoPanelProps {
  species: SpeciesEntry;
  sceneMode: SceneMode;
  viewMode: ViewMode;
  selectedHotspot: Hotspot | null;
  hotspots: Hotspot[];
  onSelectHotspot: (h: Hotspot) => void;
  onClearHotspot: () => void;
  onOpenCellView: () => void;
  onBackToOrganism: () => void;
}

export function InfoPanel({
  species,
  sceneMode,
  viewMode,
  selectedHotspot,
  hotspots,
  onSelectHotspot,
  onClearHotspot,
  onOpenCellView,
  onBackToOrganism
}: InfoPanelProps) {
  return (
    <section className="info-panel" aria-label="Specimen Information">
      {selectedHotspot ? (
        <div className="info-card">
          <div className="info-header">
            <div>
              <span className="eyebrow">
                {sceneMode === 'cell' ? species.cellModel.title : 'Anatomical Structure'}
              </span>
              <h2>{selectedHotspot.label}</h2>
              <p className="scientific-term">{selectedHotspot.scientificTerm}</p>
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={onClearHotspot}
              aria-label="Close structure details"
            >
              <X size={16} />
            </button>
          </div>

          <div className="info-body">
            <p className="role-text">{selectedHotspot.role}</p>
            <div className="fun-fact">
              <Sparkles size={15} />
              <span>{selectedHotspot.funFact}</span>
            </div>
          </div>

          {sceneMode === 'organism' && selectedHotspot.hasCellLink && (
            <button type="button" className="cell-cta-btn" onClick={onOpenCellView}>
              <Microscope size={16} />
              <span>View Cell Cross-Section ({species.cellModel.title})</span>
            </button>
          )}
        </div>
      ) : (
        <div className="info-card">
          <div className="info-header">
            <div>
              <span className="eyebrow">
                {sceneMode === 'cell' ? `${species.kingdom} Cellular View` : species.kingdom}
              </span>
              <h2>{sceneMode === 'cell' ? species.cellModel.title : species.commonName}</h2>
              <p className="scientific-term">
                {sceneMode === 'cell' ? species.scientificName : species.scientificName}
              </p>
            </div>
          </div>

          <p className="role-text">
            {sceneMode === 'cell' ? species.cellModel.description : species.summary}
          </p>

          {sceneMode === 'organism' && (
            <div className="meta-grid">
              <div>
                <strong>Habitat</strong>
                <span>{species.habitat}</span>
              </div>
              <div>
                <strong>Notes</strong>
                <span>{species.edibilityOrNotes}</span>
              </div>
            </div>
          )}

          <div className="quick-pins">
            <span className="eyebrow">
              {sceneMode === 'cell'
                ? 'Organelles (click to inspect)'
                : viewMode === 'cutaway'
                  ? 'Internal Structures (click to inspect)'
                  : 'Visible Structures (click to inspect)'}
            </span>
            <div className="pin-chips">
              {hotspots.map((h, idx) => (
                <button
                  key={h.id}
                  type="button"
                  className="pin-chip"
                  onClick={() => onSelectHotspot(h)}
                >
                  <span className="chip-num">{idx + 1}</span>
                  <span>{h.label}</span>
                </button>
              ))}
            </div>
          </div>

          {sceneMode === 'organism' && viewMode === 'cutaway' && (
            <button type="button" className="cell-cta-btn" onClick={onOpenCellView}>
              <Microscope size={16} />
              <span>View Cell Cross-Section</span>
            </button>
          )}

          {sceneMode === 'cell' && (
            <button type="button" className="cell-cta-btn secondary" onClick={onBackToOrganism}>
              <span>Back to {species.commonName}</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
