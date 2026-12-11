import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import speciesData from './data/species.json';
import { Hotspot, Kingdom, SceneMode, SpeciesEntry, ViewMode } from './types/species';
import { BiodiversityViewer, ProjectedHotspot } from './three/BiodiversityViewer';
import { LibraryDrawer } from './components/LibraryDrawer';
import { ViewerControls } from './components/ViewerControls';
import { HotspotOverlay } from './components/HotspotOverlay';
import { InfoPanel } from './components/InfoPanel';
import { MarkerCardModal } from './components/MarkerCardModal';

const SPECIES_LIST = speciesData as unknown as SpeciesEntry[];

export function App() {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const debugCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewerRef = useRef<BiodiversityViewer | null>(null);
  const tappedSwitchRef = useRef<boolean>(false);

  const [filter, setFilter] = useState<Kingdom | 'All'>('All');
  const [selectedSpecies, setSelectedSpecies] = useState<SpeciesEntry>(SPECIES_LIST[0]);
  const [sceneMode, setSceneMode] = useState<SceneMode>('organism');
  const [viewMode, setViewMode] = useState<ViewMode>('full');
  const [cutawayAmount, setCutawayAmount] = useState<number>(0.55);
  const [showPins, setShowPins] = useState<boolean>(true);
  const [selectedHotspot, setSelectedHotspot] = useState<Hotspot | null>(null);
  const [projectedPins, setProjectedPins] = useState<ProjectedHotspot[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [arActive, setArActive] = useState<boolean>(false);
  const [arTrackedIds, setArTrackedIds] = useState<number[]>([]);
  const [arGyroActive, setArGyroActive] = useState<boolean>(false);
  const [arPoseLocked, setArPoseLocked] = useState<boolean>(false);
  const [arDebug, setArDebug] = useState<boolean>(false);
  const [arNotice, setArNotice] = useState<string | null>(null);
  const [markerModalOpen, setMarkerModalOpen] = useState<boolean>(false);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [mobileInfoExpanded, setMobileInfoExpanded] = useState<boolean>(false);

  const activeHotspots = useMemo(() => {
    if (sceneMode === 'cell') {
      return selectedSpecies.cellModel.hotspots;
    }
    return selectedSpecies.hotspots.filter((h) => h.visibleIn.includes(viewMode));
  }, [selectedSpecies, sceneMode, viewMode]);

  useEffect(() => {
    if (!viewportRef.current || !videoRef.current) return;

    const viewer = new BiodiversityViewer(viewportRef.current, videoRef.current, debugCanvasRef.current, {
      onHotspotsProjected: (pins) => setProjectedPins(pins),
      onLoadingChange: (isLoading) => setLoading(isLoading),
      onError: (msg) => setErrorMsg(msg),
      onARStateChange: (active, message) => {
        setArActive(active);
        if (!active) setArPoseLocked(false);
        if (active) setMobileInfoExpanded(false);
        if (message) setArNotice(message);
      },
      onARTrackingChange: (trackedIds, gyroActive) => {
        setArTrackedIds(trackedIds);
        setArGyroActive(gyroActive);
      },
      onModelTapped: (speciesId, meshId) => {
        const sp = SPECIES_LIST.find((s) => s.id === speciesId);
        if (!sp) return;
        tappedSwitchRef.current = true;
        setSelectedSpecies(sp);
        if (meshId) {
          const allHotspots = [...sp.hotspots, ...sp.cellModel.hotspots];
          const found = allHotspots.find((h) => h.meshId === meshId) ?? null;
          setSelectedHotspot(found);
          viewerRef.current?.setSelectedMeshId(found?.meshId ?? meshId);
        } else {
          setSelectedHotspot(null);
          viewerRef.current?.setSelectedMeshId(null);
        }
        setMobileInfoExpanded(true);
      }
    });

    viewer.setSpeciesCatalog(SPECIES_LIST);
    viewerRef.current = viewer;
    return () => {
      viewer.dispose();
      viewerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (tappedSwitchRef.current) {
      tappedSwitchRef.current = false;
      return;
    }
    setSceneMode('organism');
    setSelectedHotspot(null);
    viewerRef.current?.loadSpecies(selectedSpecies);
  }, [selectedSpecies]);

  const handleSelectSpecies = useCallback((species: SpeciesEntry) => {
    setSelectedSpecies(species);
    setDrawerOpen(false);
  }, []);

  const handleViewModeChange = useCallback((mode: ViewMode) => {
    setViewMode(mode);
    setSelectedHotspot(null);
    viewerRef.current?.setSelectedMeshId(null);
    viewerRef.current?.setViewMode(mode);
  }, []);

  const handleCutawayChange = useCallback((val: number) => {
    setCutawayAmount(val);
    viewerRef.current?.setCutawayAmount(val);
  }, []);

  const handleSelectHotspot = useCallback((hotspot: Hotspot) => {
    setSelectedHotspot(hotspot);
    setMobileInfoExpanded(true);
    viewerRef.current?.setSelectedMeshId(hotspot.meshId ?? null);
  }, []);

  const handleClearHotspot = useCallback(() => {
    setSelectedHotspot(null);
    viewerRef.current?.setSelectedMeshId(null);
  }, []);

  const handleOpenCellView = useCallback(() => {
    setSceneMode('cell');
    setSelectedHotspot(null);
    viewerRef.current?.setSceneMode('cell');
  }, []);

  const handleBackToOrganism = useCallback(() => {
    setSceneMode('organism');
    setSelectedHotspot(null);
    viewerRef.current?.setSceneMode('organism');
  }, []);

  return (
    <div className="app-shell">
      <LibraryDrawer
        speciesList={SPECIES_LIST}
        selectedId={selectedSpecies.id}
        filter={filter}
        onFilterChange={setFilter}
        onSelectSpecies={handleSelectSpecies}
        isOpen={drawerOpen}
        onToggleOpen={() => setDrawerOpen((v) => !v)}
      />

      <main className="stage-container">
        <div className="stage-header">
          <button
            type="button"
            className="mobile-species-trigger mobile-only"
            onClick={() => setDrawerOpen((v) => !v)}
          >
            <span className="kingdom-dot" style={{ background: selectedSpecies.accentColor }} />
            <span>{selectedSpecies.commonName.split(' (')[0]} ▾</span>
            <span className="version-tag">v{__APP_VERSION__}</span>
          </button>

          <div className="specimen-badge" style={{ '--accent': selectedSpecies.accentColor } as React.CSSProperties}>
            <span className="kingdom-dot" />
            <div>
              <strong>{sceneMode === 'cell' ? selectedSpecies.cellModel.title : selectedSpecies.commonName}</strong>
              <span>{selectedSpecies.scientificName}</span>
            </div>
          </div>

          <ViewerControls
            sceneMode={sceneMode}
            viewMode={viewMode}
            cutawayAmount={cutawayAmount}
            showPins={showPins}
            arActive={arActive}
            arPoseLocked={arPoseLocked}
            arDebug={arDebug}
            onViewModeChange={handleViewModeChange}
            onCutawayAmountChange={handleCutawayChange}
            onTogglePins={() => setShowPins((v) => !v)}
            onToggleAR={() => viewerRef.current?.toggleAR()}
            onToggleARLock={() => {
              const next = !arPoseLocked;
              setArPoseLocked(next);
              viewerRef.current?.setARPoseLocked(next);
            }}
            onToggleARDebug={() => {
              const next = !arDebug;
              setArDebug(next);
              viewerRef.current?.setARDebugEnabled(next);
            }}
            onClearARAnchors={() => viewerRef.current?.clearARAnchors()}
            onOpenCellView={handleOpenCellView}
            onOpenMarkerCard={() => setMarkerModalOpen(true)}
            onResetView={() => viewerRef.current?.resetView()}
            onBackToOrganism={handleBackToOrganism}
          />
        </div>

        <div className="canvas-wrapper">
          <video
            ref={videoRef}
            className={`ar-camera-feed ${arActive ? 'visible' : ''}`}
            playsInline
            muted
          />
          <canvas
            ref={debugCanvasRef}
            className={`ar-debug-canvas ${arActive && arDebug ? 'visible' : ''}`}
          />
          <div ref={viewportRef} className="three-canvas-host" />
          <HotspotOverlay
            hotspots={activeHotspots}
            projected={projectedPins}
            selectedHotspotId={selectedHotspot?.id ?? null}
            visible={showPins && !loading}
            onSelectHotspot={handleSelectHotspot}
          />

          {arActive && (
            <div className={`ar-tracking-pill ${arTrackedIds.length > 0 || arPoseLocked ? 'locked' : ''}`}>
              <span className="track-dot" />
              <span>
                {arPoseLocked
                  ? 'Pose Locked'
                  : arTrackedIds.length > 0
                    ? `${arTrackedIds.length} Pinned${arGyroActive ? ' (Gyro Upright)' : ''}`
                    : 'Scanning for Marker Cards...'}
              </span>
            </div>
          )}

          {loading && (
            <div className="status-overlay" role="status">
              <div className="spinner" />
              <span>Loading 3D specimen...</span>
            </div>
          )}

          {errorMsg && (
            <div className="status-banner error" role="alert">
              <span>{errorMsg}</span>
              <button type="button" onClick={() => setErrorMsg(null)}>Dismiss</button>
            </div>
          )}

          {arNotice && (
            <div className="status-banner info" role="status">
              <span>{arNotice}</span>
              <button type="button" onClick={() => setArNotice(null)}>Dismiss</button>
            </div>
          )}
        </div>
      </main>

      <InfoPanel
        species={selectedSpecies}
        sceneMode={sceneMode}
        viewMode={viewMode}
        selectedHotspot={selectedHotspot}
        hotspots={activeHotspots}
        mobileExpanded={mobileInfoExpanded}
        onToggleMobileExpand={() => setMobileInfoExpanded((v) => !v)}
        onSelectHotspot={handleSelectHotspot}
        onClearHotspot={handleClearHotspot}
        onOpenCellView={handleOpenCellView}
        onBackToOrganism={handleBackToOrganism}
      />

      <MarkerCardModal open={markerModalOpen} onClose={() => setMarkerModalOpen(false)} />
    </div>
  );
}

export default App;
