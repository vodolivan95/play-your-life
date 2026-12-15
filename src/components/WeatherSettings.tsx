import { useState } from 'react';
import { initialWeatherPlace, isWeatherPlace } from '../liveWeather';
import type { WeatherPlace } from '../liveWeather';

export default function WeatherSettings({ place, onChange }: { place: WeatherPlace | false; onChange: (value: WeatherPlace | false) => void; }) {
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<WeatherPlace[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function search() {
    if (busy || query.trim().length < 2) return;
    setBusy(true);
    setMatches([]);
    setStatus('Ищем город…');
    try {
      const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
      url.search = new URLSearchParams({ name: query.trim(), count: '6', language: 'ru' }).toString();
      const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('Проверь подключение и повтори поиск.');
      const data: { results?: { name: string; country?: string; admin1?: string; latitude: number; longitude: number }[] } = await response.json();
      const found = (data.results ?? []).map(city => ({ name: [...new Set([city.name, city.admin1, city.country].filter(Boolean))].join(', '), lat: city.latitude, lon: city.longitude })).filter(city => isWeatherPlace(city));
      setMatches(found);
      setStatus(found.length ? 'Выбери город из результатов.' : 'Город не найден. Уточни название.');
    } catch { setStatus('Город не удалось найти. Проверь подключение и повтори поиск.'); }
    finally { setBusy(false); }
  }
  return <section className="panel" aria-label="Погода на главной">
    <h2>Погода на главной</h2>
    <form onSubmit={event => { event.preventDefault(); void search(); }}>
      <label>Город <input type="search" value={query} maxLength={100} onChange={event => setQuery(event.target.value)} placeholder={place ? place.name : 'Название города'} /></label>
      <div className="quick-task-actions">
        <button type="submit" className="secondary-button" disabled={busy || query.trim().length < 2}>Найти город</button>
        <button type="button" className="text-button" onClick={() => onChange(place ? false : initialWeatherPlace)}>{place ? 'Скрыть погоду' : 'Показать погоду'}</button>
      </div>
    </form>
    {status && <p role="status">{status}</p>}
    {matches.length > 0 && <ul>{matches.map(city => <li key={`${city.lat}:${city.lon}`}><button type="button" className="text-button" onClick={() => { onChange(city); setMatches([]); setStatus(`Выбран город ${city.name}`); }}>{city.name}</button></li>)}</ul>}
  </section>;
}
