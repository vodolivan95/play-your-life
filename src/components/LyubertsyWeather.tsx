import { useEffect, useState } from 'react';
import { describeWeather, formatTemp, parseWeather, weatherUrl } from '../liveWeather';
import type { LiveWeather, WeatherPlace } from '../liveWeather';


/** Погода в Люберцах: градусы и значок обновляются каждые 10 минут, по нажатию — прогноз Яндекс Погоды. */
export default function YandexLyubertsyWeather({ place }: { place: WeatherPlace }) {
  const [weather, setWeather] = useState<LiveWeather | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let controller: AbortController | undefined;
    async function update() {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      const timeout = setTimeout(() => current.abort(), 10000);
      try {
        const response = await fetch(weatherUrl(place), { signal: current.signal, credentials: 'omit' });
        if (!response.ok) throw new Error('weather');
        const next = parseWeather(await response.json());
        if (!next) throw new Error('weather');
        if (active) { setWeather(next); setFailed(false); }
      } catch {
        if (active) setFailed(true);
      } finally {
        clearTimeout(timeout);
      }
    }
    void update();
    const interval = setInterval(() => void update(), 600000);
    const wake = () => { if (document.visibilityState === 'visible') void update(); };
    document.addEventListener('visibilitychange', wake);
    return () => { active = false; clearInterval(interval); document.removeEventListener('visibilitychange', wake); controller?.abort(); };
  }, [place]);
  const view = weather ? describeWeather(weather.code, weather.day) : null;
  const updated = weather ? new Date(weather.time * 1000).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <a
      className="home-weather"
      href={`https://yandex.ru/pogoda/?lat=${place.lat}&lon=${place.lon}`}
      target="_blank"
      rel="noreferrer"
      aria-label={weather && view ? `${place.name}: ${view.label}, ${formatTemp(weather.temp)}. Открыть прогноз Яндекс Погоды` : `Погода · ${place.name}`}
      title={weather ? `Обновлено в ${updated} · данные Open-Meteo · Яндекс Погода` : `Прогноз Яндекс Погоды · ${place.name}`}
    >
      <span aria-hidden="true" className="home-weather-icon">{view ? view.icon : '☁️'}</span>
      <div>
        <small>{place.name}</small>
        {weather && view
          ? <strong><b className="home-weather-temp">{formatTemp(weather.temp)}</b> {view.label}</strong>
          : <strong>{failed ? 'Открыть прогноз →' : 'Загрузка погоды…'}</strong>}
        <span className="weather-source">{weather ? `Open-Meteo · Яндекс Погода →${failed ? ' · нет связи' : ''}` : 'Яндекс Погода'}</span>
      </div>
    </a>
  );
}
