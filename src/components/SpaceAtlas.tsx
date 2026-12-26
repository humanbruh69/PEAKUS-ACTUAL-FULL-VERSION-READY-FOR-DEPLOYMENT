import React, { useState } from 'react';
import { Map, Shuffle, Minus, Plus, SlidersHorizontal } from 'lucide-react';
import { cities, emptyFilters, timeTags, weatherTags } from '../lib/spaceAtlas';

type Filters = typeof emptyFilters;
type Props = {
  filters: Filters;
  onChange: (value: Filters) => void;
  onRandom: () => void;
  count: number;
};

export function SpaceAtlas({ filters, onChange, onRandom, count }: Props) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [zoom, setZoom] = useState(1);
  const countries = [...new Set(Object.values(cities).map(([country]) => country))].sort();
  const destinations = Object.keys(cities).filter(name => !filters.country || cities[name][0] === filters.country);
  function select(key: keyof Filters, label: string, values: string[]) {
    return (
      <select aria-label={label} value={filters[key]} onChange={event => {
        const value = event.target.value;
        onChange({ ...filters, ...(key === 'country' ? { city: '' } : {}), [key]: value });
      }}>
        <option value="">{label}</option>
        {values.map(value => <option key={value}>{value}</option>)}
      </select>
    );
  }

  return (
    <>
      <div className="atlas-filters" data-expanded={expanded}>
        <button className="atlas-toggle" aria-label="Filters" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}><SlidersHorizontal /></button>
        <button aria-expanded={open} onClick={() => setOpen(!open)}><Map />Map</button>
        {select('country', 'Country', countries)}
        {select('city', 'City', destinations)}
        {select('time', 'Time of day', Object.keys(timeTags))}
        {select('weather', 'Weather', Object.keys(weatherTags))}
        {Object.values(filters).some(Boolean) && <button onClick={() => onChange(emptyFilters)}>Clear</button>}
        <span aria-live="polite">{count.toLocaleString()} {count === 1 ? 'space' : 'spaces'}</span>
        <button disabled={!count} onClick={onRandom}><Shuffle />Surprise me</button>
      </div>
      {open && (
        <div className="atlas">
          <div className="atlas-bar">
            <span>Choose a city for walks and drives</span>
            <button aria-label="Zoom out" disabled={zoom === 1} onClick={() => setZoom(zoom / 2)}><Minus /></button>
            <button aria-label="Zoom in" disabled={zoom === 4} onClick={() => setZoom(zoom * 2)}><Plus /></button>
          </div>
          <div className="atlas-scroll">
            <div className="atlas-land" style={{ width: zoom * 100 + '%', minWidth: zoom * 700 }}>
              {destinations.map(city => {
                const [country, lat, lon] = cities[city];
                return (
                  <button key={city} title={city + ', ' + country} aria-label={city} aria-pressed={city === filters.city}
                    style={{ left: (lon + 180) / 3.6 + '%', top: (90 - lat) / 1.8 + '%' }}
                    onClick={() => {
                      onChange({ ...emptyFilters, country, city });
                      setOpen(false);
                    }}>
                    <span>{city}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
