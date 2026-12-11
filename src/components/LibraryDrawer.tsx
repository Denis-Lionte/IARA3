import { Kingdom, SpeciesEntry } from '../types/species';

interface LibraryDrawerProps {
  speciesList: SpeciesEntry[];
  selectedId: string;
  filter: Kingdom | 'All';
  onFilterChange: (filter: Kingdom | 'All') => void;
  onSelectSpecies: (species: SpeciesEntry) => void;
  isOpen: boolean;
  onToggleOpen: () => void;
}

const KINGDOM_TABS: (Kingdom | 'All')[] = ['All', 'Plantae', 'Fungi', 'Animalia'];

export function LibraryDrawer({
  speciesList,
  selectedId,
  filter,
  onFilterChange,
  onSelectSpecies,
  isOpen,
  onToggleOpen
}: LibraryDrawerProps) {
  const filtered = filter === 'All'
    ? speciesList
    : speciesList.filter((s) => s.kingdom === filter);

  return (
    <aside className={`library-drawer ${isOpen ? 'open' : 'collapsed'}`} aria-label="Species Library">
      <div className="drawer-header">
        <div>
          <span className="eyebrow">IARA3 BioExplorer • v{__APP_VERSION__}</span>
          <h1>Biodiversity Library</h1>
        </div>
        <button
          type="button"
          className="icon-btn mobile-only"
          onClick={onToggleOpen}
          aria-label={isOpen ? 'Collapse library' : 'Expand library'}
        >
          {isOpen ? 'Close' : 'Species'}
        </button>
      </div>

      <div className="kingdom-tabs" role="tablist" aria-label="Filter by kingdom">
        {KINGDOM_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={filter === tab}
            className={`tab-btn ${filter === tab ? 'active' : ''}`}
            onClick={() => onFilterChange(tab)}
          >
            {tab}
          </button>
        ))}
      </div>

      <div className="species-cards">
        {filtered.map((item) => {
          const isSelected = item.id === selectedId;
          return (
            <button
              key={item.id}
              type="button"
              className={`species-card ${isSelected ? 'selected' : ''}`}
              style={{ '--accent': item.accentColor } as React.CSSProperties}
              onClick={() => onSelectSpecies(item)}
            >
              <div className="card-top">
                <span className="kingdom-pill">{item.kingdom}</span>
                {isSelected && <span className="active-dot" title="Active specimen" />}
              </div>
              <strong>{item.commonName}</strong>
              <em>{item.scientificName}</em>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
