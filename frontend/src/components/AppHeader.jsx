export default function AppHeader() {
  return (
    <header className="app-header">
      <div className="brand">
        <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#22d3ee" fillOpacity="0.15" />
          <path d="M7 22c4-9 9 1 13-7 1.6-3.2 3.2-4 5-4" fill="none" stroke="#22d3ee" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="7" cy="22" r="2.6" fill="#fff" />
          <circle cx="25" cy="11" r="2.6" fill="#facc15" />
        </svg>
        <div>
          <h1>Weather-Aware Truck Routing</h1>
          <p>Safest route by forecast weather, load and travel time</p>
        </div>
      </div>
      <div className="header-sources">
        <span>Routing · TomTom</span>
        <span>Forecast · Open-Meteo</span>
      </div>
    </header>
  );
}
