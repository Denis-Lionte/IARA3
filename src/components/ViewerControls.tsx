import { ArrowLeft, Camera, Eye, EyeOff, Layers, RotateCcw, Scissors } from 'lucide-react';
import { SceneMode, ViewMode } from '../types/species';

interface ViewerControlsProps {
  sceneMode: SceneMode;
  viewMode: ViewMode;
  cutawayAmount: number;
  showPins: boolean;
  arActive: boolean;
  onViewModeChange: (mode: ViewMode) => void;
  onCutawayAmountChange: (val: number) => void;
  onTogglePins: () => void;
  onToggleAR: () => void;
  onResetView: () => void;
  onBackToOrganism: () => void;
}

export function ViewerControls({
  sceneMode,
  viewMode,
  cutawayAmount,
  showPins,
  arActive,
  onViewModeChange,
  onCutawayAmountChange,
  onTogglePins,
  onToggleAR,
  onResetView,
  onBackToOrganism
}: ViewerControlsProps) {
  return (
    <div className="viewer-controls" role="toolbar" aria-label="3D & AR Controls">
      {sceneMode === 'cell' ? (
        <button
          type="button"
          className="ctrl-btn primary"
          onClick={onBackToOrganism}
        >
          <ArrowLeft size={16} />
          <span>Back to Organism</span>
        </button>
      ) : (
        <div className="segmented-toggle" role="group" aria-label="View mode">
          <button
            type="button"
            className={`seg-btn ${viewMode === 'full' ? 'active' : ''}`}
            onClick={() => onViewModeChange('full')}
          >
            <Layers size={15} />
            <span>Full Model</span>
          </button>
          <button
            type="button"
            className={`seg-btn ${viewMode === 'cutaway' ? 'active' : ''}`}
            onClick={() => onViewModeChange('cutaway')}
          >
            <Scissors size={15} />
            <span>Mid-Section Cutaway</span>
          </button>
        </div>
      )}

      {sceneMode === 'organism' && viewMode === 'cutaway' && (
        <label className="cutaway-slider">
          <span>Slice Depth</span>
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.02}
            value={cutawayAmount}
            onChange={(e) => onCutawayAmountChange(parseFloat(e.target.value))}
          />
        </label>
      )}

      <div className="ctrl-actions">
        <button
          type="button"
          className={`ctrl-btn ${showPins ? 'active' : ''}`}
          onClick={onTogglePins}
          title={showPins ? 'Hide Pins' : 'Show Pins'}
        >
          {showPins ? <Eye size={16} /> : <EyeOff size={16} />}
          <span>{showPins ? 'Pins On' : 'Pins Off'}</span>
        </button>

        <button
          type="button"
          className="ctrl-btn"
          onClick={onResetView}
          title="Reset camera view"
        >
          <RotateCcw size={16} />
          <span>Reset</span>
        </button>

        <button
          type="button"
          className={`ctrl-btn ar-btn ${arActive ? 'active' : ''}`}
          onClick={onToggleAR}
        >
          <Camera size={16} />
          <span>{arActive ? 'Exit AR' : 'AR Mode'}</span>
        </button>
      </div>
    </div>
  );
}
