import { riskInfo, routeLabel } from '../utils/risk';
import { formatDateTime, formatNumber } from '../utils/format';

export default function CheckpointPopup({ routeId, checkpoint }) {
  const risk = riskInfo(checkpoint.level);
  const { weather } = checkpoint;

  return (
    <div className="checkpoint-popup">
      <div className="popup-title">
        <strong>{routeLabel(routeId)}</strong> · mile {Math.round(checkpoint.mile)}
        <span className="risk-pill" style={{ background: risk.color }}>{risk.label}</span>
      </div>
      <div>ETA: {formatDateTime(checkpoint.eta)}</div>
      {weather ? (
        <table>
          <tbody>
            <tr><th>Wind</th><td>{formatNumber(weather.wind_mph)} mph (gusts {formatNumber(weather.gust_mph)})</td></tr>
            <tr><th>Rain</th><td>{formatNumber(weather.rain_in_hr, 2)} in/hr</td></tr>
            <tr><th>Snow</th><td>{formatNumber(weather.snow_in_hr, 2)} in/hr</td></tr>
          </tbody>
        </table>
      ) : null}
      {checkpoint.reasons.length > 0 && (
        <ul className="reasons">
          {checkpoint.reasons.map((reason) => <li key={reason}>{reason}</li>)}
        </ul>
      )}
    </div>
  );
}
