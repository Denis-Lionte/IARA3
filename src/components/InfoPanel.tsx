import { ChevronDown, ChevronUp, Microscope, Sparkles, X } from 'lucide-react';
import { Hotspot, SceneMode, SpeciesEntry, ViewMode } from '../types/species';

interface InfoPanelProps {
  species: SpeciesEntry;
  sceneMode: SceneMode;
  viewMode: ViewMode;
  selectedHotspot: Hotspot | null;
  hotspots: Hotspot[];
  mobileExpanded: boolean;
  onToggleMobileExpand: () => void;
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
  mobileExpanded,
  onToggleMobileExpand,
  onSelectHotspot,
  onClearHotspot,
  onOpenCellView,
  onBackToOrganism
}: InfoPanelProps) {
  const titleText = selectedHotspot
    ? selectedHotspot.label
    : sceneMode === 'cell'
      ? species.cellModel.title
      : species.commonName;

  return (
    <section
      className={`info-panel ${mobileExpanded ? 'expanded' : 'collapsed'}`}
      aria-label="Specimen Information"
    >
      <button
        type="button"
        className="mobile-sheet-handle"
        onClick={onToggleMobileExpand}
        aria-expanded={mobileExpanded}
      >
        <div className="handle-title">
          <span className="handle-dot" style={{ background: species.accentColor }} />
          <strong>{titleText}</strong>
          {!mobileExpanded && <span className="handle-hint">Tap for details</span>}
        </div>
        {mobileExpanded ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
      </button>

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
