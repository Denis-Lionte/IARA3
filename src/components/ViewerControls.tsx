import { ArrowLeft, Bug, Camera, Eye, EyeOff, Layers, Lock, Microscope, QrCode, RotateCcw, Scissors, Trash2, Unlock } from 'lucide-react';
import { SceneMode, ViewMode } from '../types/species';

interface ViewerControlsProps {
  sceneMode: SceneMode;
  viewMode: ViewMode;
  cutawayAmount: number;
  showPins: boolean;
  arActive: boolean;
  arPoseLocked: boolean;
  arDebug: boolean;
  onViewModeChange: (mode: ViewMode) => void;
  onCutawayAmountChange: (val: number) => void;
  onTogglePins: () => void;
  onToggleAR: () => void;
  onToggleARLock: () => void;
  onToggleARDebug: () => void;
  onClearARAnchors: () => void;
  onOpenCellView: () => void;
  onOpenMarkerCard: () => void;
  onResetView: () => void;
  onBackToOrganism: () => void;
}

export function ViewerControls({
  sceneMode,
  viewMode,
  cutawayAmount,
  showPins,
  arActive,
  arPoseLocked,
  arDebug,
  onViewModeChange,
  onCutawayAmountChange,
  onTogglePins,
  onToggleAR,
  onToggleARLock,
  onToggleARDebug,
  onClearARAnchors,
  onOpenCellView,
  onOpenMarkerCard,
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

        {!arActive && (
          <button
            type="button"
            className="ctrl-btn"
            onClick={onResetView}
            title="Reset camera view"
          >
            <RotateCcw size={16} />
            <span>Reset</span>
          </button>
        )}

        {sceneMode === 'organism' && (arActive || viewMode === 'cutaway') && (
          <button
            type="button"
            className="ctrl-btn"
            onClick={onOpenCellView}
            title="View Cell Cross-Section"
          >
            <Microscope size={16} />
            <span>Cells</span>
          </button>
        )}

        <button
          type="button"
          className="ctrl-btn"
          onClick={onOpenMarkerCard}
          title="View or print AR Marker Card"
        >
          <QrCode size={16} />
          <span>Marker Card</span>
        </button>

        {arActive && (
          <>
            <button
              type="button"
              className={`ctrl-btn ${arPoseLocked ? 'active' : ''}`}
              onClick={onToggleARLock}
              title="Freeze or unfreeze pinned 3D model"
            >
              {arPoseLocked ? <Lock size={16} /> : <Unlock size={16} />}
              <span>{arPoseLocked ? 'Locked' : 'Lock Pin'}</span>
            </button>
            <button
              type="button"
              className={`ctrl-btn ${arDebug ? 'active' : ''}`}
              onClick={onToggleARDebug}
              title="Draw QR detection squares"
            >
              <Bug size={16} />
              <span>Debug</span>
            </button>
            <button
              type="button"
              className="ctrl-btn"
              onClick={onClearARAnchors}
              title="Clear remembered AR locations"
            >
              <Trash2 size={16} />
              <span>Clear</span>
            </button>
          </>
        )}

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
