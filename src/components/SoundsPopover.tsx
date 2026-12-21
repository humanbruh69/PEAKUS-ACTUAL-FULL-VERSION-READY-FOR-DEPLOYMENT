import React, { useEffect, useMemo, useState } from 'react';
import { Icon } from './Icons';
import { audioX } from '../lib/audio';
import type { Settings } from '../types';
import { t } from '../lib/i18n';
import {
  MYNOISE_CREDIT,
  filterExternalSoundscapes,
  type SoundscapeCategory,
} from '../lib/externalSoundscapes';

interface SoundsPopoverProps {
  open: boolean;
  onClose: () => void;
  settings: Settings;
  onUpdateSettings: (s: Settings, path?: string) => void;
}

type SoundsTab = 'mixer' | 'portals';

export const SoundsPopover: React.FC<SoundsPopoverProps> = ({
  open,
  onClose,
  settings,
  onUpdateSettings,
}) => {
  const [, setTick] = useState(0);
  const [activeTab, setActiveTab] = useState<SoundsTab>('mixer');
  const [category, setCategory] = useState<SoundscapeCategory>('all');
  const lang = settings.language || 'en';

  useEffect(() => {
    return audioX.subscribe(() => {
      setTick(tCount => tCount + 1);
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const filteredPortals = useMemo(
    () => filterExternalSoundscapes(category),
    [category]
  );

  if (!open) return null;

  const ambients = audioX.getAmbients() as Record<string, { name: string; desc: string }>;
  const playingList = audioX.playing();
  const master = settings.sounds.master;

  const soundKeyMap: Record<string, [string, string]> = {
    lluvia: ['rain', 'rainDesc'],
    tormenta: ['storm', 'stormDesc'],
    olas: ['waves', 'wavesDesc'],
    viento: ['wind', 'windDesc'],
    fogata: ['campfire', 'campfireDesc'],
    marron: ['brownNoise', 'brownNoiseDesc'],
    rosa: ['pinkNoise', 'pinkNoiseDesc'],
    blanco: ['whiteNoise', 'whiteNoiseDesc'],
  };

  const toggleSound = (id: string) => {
    audioX.toggle(id);
    const active = audioX.isPlaying(id);
    const nextActive = (settings.sounds.active || []).filter(x => x !== id);
    if (active) nextActive.push(id);
    const nextSettings = {
      ...settings,
      sounds: {
        ...settings.sounds,
        active: nextActive,
      },
    };
    onUpdateSettings(nextSettings, 'sounds.active');
  };

  const handleLevelChange = (id: string, val: number) => {
    audioX.setLevel(id, val);
    const nextLevels = { ...settings.sounds.levels, [id]: val };
    const nextSettings = {
      ...settings,
      sounds: {
        ...settings.sounds,
        levels: nextLevels,
      },
    };
    onUpdateSettings(nextSettings, 'sounds.levels');
  };

  const handleMasterChange = (val: number) => {
    const nextSettings = {
      ...settings,
      sounds: {
        ...settings.sounds,
        master: val,
      },
    };
    onUpdateSettings(nextSettings, 'sounds.master');
  };

  const stopAll = () => {
    audioX.stopAll();
    const nextSettings = {
      ...settings,
      sounds: {
        ...settings.sounds,
        active: [],
      },
    };
    onUpdateSettings(nextSettings, 'sounds.active');
  };

  const categoryLabels: { id: SoundscapeCategory; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'focus', label: 'Deep Focus' },
    { id: 'nature', label: 'Nature' },
    { id: 'cozy', label: 'Cozy' },
  ];

  return (
    <div className="pop" role="dialog" aria-label={t('soundsTitle', lang)} data-testid="soundsPopover">
      <div className="pop-head">
        <span className="badge-ic" aria-hidden="true">
          <Icon name="music" />
        </span>
        <h2>{t('soundsTitle', lang)}</h2>
        {playingList.length > 0 && activeTab === 'mixer' && (
          <button
            className="mini"
            title={t('stopAll', lang)}
            aria-label={t('stopAll', lang)}
            onClick={stopAll}
          >
            <Icon name="stop" />
          </button>
        )}
        <button
          className="x-btn"
          aria-label={t('soundsTitle', lang)}
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      </div>

      {/* Segmented Switcher: Built-in Offline Mixer vs Curated myNoise Link-outs */}
      <div className="px-4 pt-2 pb-1 shrink-0">
        <div
          role="tablist"
          aria-label="Sound source tabs"
          className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/[0.05] border border-white/10"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'mixer'}
            onClick={() => setActiveTab('mixer')}
            data-testid="soundsTabMixer"
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'mixer'
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-sm'
                : 'text-white/65 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            {t('soundsMixerTab', lang)}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'portals'}
            onClick={() => setActiveTab('portals')}
            data-testid="soundsTabPortals"
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap flex items-center justify-center gap-1.5 ${
              activeTab === 'portals'
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-sm'
                : 'text-white/65 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <span>{t('soundsPortalsTab', lang)}</span>
            <Icon name="external" className="w-3 h-3 opacity-85" />
          </button>
        </div>
      </div>

      <div className="pop-body">
        {activeTab === 'mixer' ? (
          <div className="snd-list">
            {Object.entries(ambients).map(([id, item]) => {
              const isPlaying = audioX.isPlaying(id);
              const level = settings.sounds.levels[id] ?? 50;
              const keys = soundKeyMap[id];
              const name = keys ? t(keys[0] as any, lang) : item.name;
              const desc = keys ? t(keys[1] as any, lang) : item.desc;

              return (
                <div key={id} className={`snd ${isPlaying ? 'on' : ''}`}>
                  <button
                    className="snd-toggle"
                    aria-pressed={isPlaying}
                    aria-label={`${isPlaying ? t('pause', lang) : t('start', lang)} ${name}`}
                    onClick={() => toggleSound(id)}
                  >
                    <Icon name={isPlaying ? 'pause' : 'play'} />
                  </button>
                  <div className="snd-name">
                    {name}
                    <small>{desc}</small>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={level}
                    aria-label={`${name} volume`}
                    style={{ '--p': `${level}%` } as React.CSSProperties}
                    onChange={e => handleLevelChange(id, Number(e.target.value))}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col gap-3" data-testid="myNoisePortalsList">
            {/* Interactive Category Filter Tabs */}
            <div className="flex items-center gap-1 p-1 rounded-lg bg-white/[0.04] border border-white/[0.08]">
              {categoryLabels.map(cat => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  data-testid={`portalFilter-${cat.id}`}
                  className={`flex-1 px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                    category === cat.id
                      ? 'bg-white/15 text-white shadow-sm'
                      : 'text-white/55 hover:text-white/85'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {/* Curated Peakus-Named External Links */}
            <div className="flex flex-col gap-2">
              {filteredPortals.map(portal => (
                <a
                  key={portal.id}
                  href={portal.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid={`myNoisePortal-${portal.id}`}
                  className="group flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] hover:border-white/20 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-white group-hover:text-[var(--accent-text)] transition-colors truncate">
                      {portal.peakusName}
                    </div>
                    <div className="text-xs text-white/60 line-clamp-2 leading-snug mt-0.5">
                      {portal.description}
                    </div>
                    <div className="text-[11px] text-white/40 mt-1 truncate">
                      myNoise: {portal.originalTitle} · {t('opensNewTab', lang)}
                    </div>
                  </div>
                  <span
                    className="w-8 h-8 rounded-lg bg-white/[0.06] group-hover:bg-[var(--accent)] group-hover:text-[var(--accent-contrast)] text-white/70 flex items-center justify-center shrink-0 transition-colors"
                    aria-hidden="true"
                  >
                    <Icon name="external" className="w-3.5 h-3.5" />
                  </span>
                </a>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="pop-foot">
        {activeTab === 'mixer' ? (
          <div className="master-row">
            <Icon name="volume" />
            <span className="snd-name grow">{t('masterVolume', lang)}</span>
            <input
              type="range"
              min="0"
              max="100"
              value={master}
              aria-label={t('masterVolume', lang)}
              style={{ '--p': `${master}%` } as React.CSSProperties}
              onChange={e => handleMasterChange(Number(e.target.value))}
            />
          </div>
        ) : (
          <div
            className="flex flex-col gap-0.5 text-[11px] text-white/55 px-1 py-0.5"
            data-testid="myNoiseCreditFooter"
          >
            <div>
              {t('creditProvidedBy', lang)}{' '}
              <a
                href={MYNOISE_CREDIT.homeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[var(--accent-text)] hover:underline underline-offset-2"
              >
                {MYNOISE_CREDIT.provider}
              </a>{' '}
              ({MYNOISE_CREDIT.creator})
            </div>
            <div className="text-white/40">{MYNOISE_CREDIT.note}</div>
          </div>
        )}
      </div>
    </div>
  );
};
