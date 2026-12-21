import React, { useEffect, useMemo, useState } from 'react';
import { Icon } from './Icons';
import { extractYouTubeId } from '../lib/youtube';
import {
  SPACE_CATEGORIES,
  SPACES_CUSTOM_EVENT,
  SPACES_FAVORITES_EVENT,
  buildRoomSpacesPool,
  filterRoomSpaces,
  fetchYouTubeSpaceMeta,
  getSpaceThumbnailUrl,
  loadCustomSpaces,
  loadFavoriteSpaceIds,
  saveFavoriteSpaceIds,
  searchLiveYouTubeSpaces,
  toggleFavoriteSpace,
  upsertCustomSpace,
  type RoomSpace,
  type SpaceCategory,
  type SpacePreset,
} from '../lib/spacesCatalog';
import type { StudyRoom } from '../lib/studyRooms';
import { getSpaceVolumeFillPercent } from '../lib/spacesExperience';

interface RoomSpacesPanelProps {
  room: StudyRoom;
  isHost: boolean;
  followHostSpace: boolean;
  onToggleFollowHostSpace: () => void;
  spaceMuted: boolean;
  spaceVolume: number;
  onToggleSpaceMuted: () => void;
  onChangeSpaceVolume: (vol: number) => void;
  onSelectSpace: (space: RoomSpace | null) => Promise<void> | void;
  onToast: (msg: string, type?: 'err' | '') => void;
}

export const RoomSpacesPanel: React.FC<RoomSpacesPanelProps> = ({
  room,
  isHost,
  followHostSpace,
  onToggleFollowHostSpace,
  spaceMuted,
  spaceVolume,
  onToggleSpaceMuted,
  onChangeSpaceVolume,
  onSelectSpace,
  onToast,
}) => {
  const [viewTab, setViewTab] = useState<'all' | 'favorites'>('all');
  const [category, setCategory] = useState<SpaceCategory>('all');
  const [query, setQuery] = useState('');
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavoriteSpaceIds());
  const [customSpaces, setCustomSpaces] = useState<SpacePreset[]>(() => loadCustomSpaces());
  const [liveResults, setLiveResults] = useState<SpacePreset[]>([]);
  const [searchingLive, setSearchingLive] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);

  useEffect(() => {
    const syncFavs = () => setFavoriteIds(loadFavoriteSpaceIds());
    const syncCustom = () => setCustomSpaces(loadCustomSpaces());
    window.addEventListener(SPACES_FAVORITES_EVENT, syncFavs);
    window.addEventListener(SPACES_CUSTOM_EVENT, syncCustom);
    return () => {
      window.removeEventListener(SPACES_FAVORITES_EVENT, syncFavs);
      window.removeEventListener(SPACES_CUSTOM_EVENT, syncCustom);
    };
  }, []);

  const detectedYouTubeId = useMemo(() => extractYouTubeId(query), [query]);
  const [hasYouTubeSearchKey, setHasYouTubeSearchKey] = useState(false);
  const activeSpace = room.sharedSpace ?? null;

  useEffect(() => {
    let active = true;
    fetch('/api/youtube/search?status=1')
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (active && data && typeof data.configured === 'boolean') {
          setHasYouTubeSearchKey(data.configured);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const allPool = useMemo(
    () =>
      buildRoomSpacesPool({
        customSpaces,
        liveResults,
        activeSpace,
        favoriteIds,
      }),
    [customSpaces, liveResults, activeSpace, favoriteIds]
  );

  const filteredSpaces = useMemo(
    () =>
      filterRoomSpaces(allPool, {
        category,
        query,
        favoritesOnly: viewTab === 'favorites',
        favoriteIds,
      }),
    [allPool, category, query, viewTab, favoriteIds]
  );

  const handleToggleFavorite = (youtubeId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const match = allPool.find(sp => sp.youtubeId === youtubeId);
    if (match && !favoriteIds.includes(youtubeId)) {
      setCustomSpaces(upsertCustomSpace(match));
    }
    const next = toggleFavoriteSpace(favoriteIds, youtubeId);
    setFavoriteIds(next);
    saveFavoriteSpaceIds(next);
  };

  const handleApplyPreset = async (preset: SpacePreset) => {
    if (!isHost) {
      onToast('Only the Room Host can change the shared space for everyone.', 'err');
      return;
    }
    try {
      setApplyingId(preset.youtubeId);
      await onSelectSpace({
        youtubeId: preset.youtubeId,
        title: preset.title,
        author: preset.author,
        category: preset.category,
        updatedAt: Date.now(),
      });
    } catch (err: any) {
      onToast(err?.message || 'Could not update room space.', 'err');
    } finally {
      setApplyingId(null);
    }
  };

  const handleSearchOrUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = query.trim();
    if (!clean) return;

    const ytId = extractYouTubeId(clean);
    if (ytId) {
      if (!isHost) {
        onToast('Only the Room Host can load a YouTube Space for the whole room.', 'err');
        return;
      }
      try {
        setApplyingId(ytId);
        const meta = await fetchYouTubeSpaceMeta(ytId);
        const preset: SpacePreset = {
          youtubeId: ytId,
          title: meta.title,
          author: meta.author,
          category: 'lofi',
        };
        setCustomSpaces(upsertCustomSpace(preset));
        await onSelectSpace({
          youtubeId: ytId,
          title: meta.title,
          author: meta.author,
          category: 'lofi',
          updatedAt: Date.now(),
        });
        setQuery('');
      } catch (err: any) {
        onToast(err?.message || 'Could not load YouTube link as Space.', 'err');
      } finally {
        setApplyingId(null);
      }
      return;
    }

    if (hasYouTubeSearchKey) {
      setSearchingLive(true);
      const found = await searchLiveYouTubeSpaces(clean);
      setSearchingLive(false);
      if (found.length > 0) {
        setLiveResults(found);
        setViewTab('all');
        setCategory('all');
      } else {
        onToast('No extra YouTube spaces found — showing curated matches.');
      }
    }
  };

  const handleClearSpace = async () => {
    if (!isHost) return;
    try {
      setApplyingId('__clear__');
      await onSelectSpace(null);
    } catch (err: any) {
      onToast(err?.message || 'Could not clear room space.', 'err');
    } finally {
      setApplyingId(null);
    }
  };

  return (
    <div className="room-spaces-panel" data-testid="roomSpacesPanel">
      {/* Top Sub-Navigation */}
      <div className="room-spaces-top">
        <div className="room-spaces-subtabs" role="tablist" aria-label="Space views">
          <button
            type="button"
            role="tab"
            aria-selected={viewTab === 'all'}
            data-testid="spacesTabAll"
            className={`room-spaces-subtab ${viewTab === 'all' ? 'is-active' : ''}`}
            onClick={() => setViewTab('all')}
          >
            <span>Spaces</span>
            <span className="rss-count">{allPool.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewTab === 'favorites'}
            data-testid="spacesTabFavorites"
            className={`room-spaces-subtab ${viewTab === 'favorites' ? 'is-active' : ''}`}
            onClick={() => {
              setViewTab('favorites');
              setCategory('all');
              setQuery('');
            }}
          >
            <Icon name="heart" className="w-3 h-3" />
            <span>Favorites</span>
            {favoriteIds.length > 0 && <span className="rss-count">{favoriteIds.length}</span>}
          </button>
        </div>
      </div>

      {/* Combined Search & YouTube URL Input */}
      <form onSubmit={handleSearchOrUrlSubmit} className="room-spaces-search-row">
        <div className="room-spaces-input-wrap">
          <Icon name={detectedYouTubeId ? 'link' : 'search'} className="w-3.5 h-3.5 text-white/45 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={
              isHost
                ? 'Search spaces or paste a YouTube link...'
                : 'Filter room spaces...'
            }
            aria-label="Search spaces or paste YouTube URL"
            data-testid="roomSpacesSearchInput"
            className="room-spaces-input"
          />
          {query && (
            <button
              type="button"
              className="room-spaces-clear-q"
              aria-label="Clear search"
              onClick={() => {
                setQuery('');
                setLiveResults([]);
              }}
            >
              ×
            </button>
          )}
        </div>

        {(detectedYouTubeId || hasYouTubeSearchKey) && (
          <button
            type="submit"
            disabled={searchingLive || !!applyingId || (!detectedYouTubeId && !query.trim())}
            data-testid="roomSpacesActionBtn"
            className="room-spaces-submit-btn"
          >
            {applyingId && detectedYouTubeId === applyingId ? (
              'Loading...'
            ) : detectedYouTubeId ? (
              <>
                <Icon name="youtube" className="w-3.5 h-3.5" />
                <span>Set Space</span>
              </>
            ) : searchingLive ? (
              'Searching...'
            ) : (
              'Search YT'
            )}
          </button>
        )}
      </form>

      {/* Category Filter Strip */}
      <div className="room-spaces-cats" role="group" aria-label="Space categories">
        {SPACE_CATEGORIES.map(cat => {
          const active = category === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              data-testid={`spaceCat-${cat.id}`}
              className={`room-space-cat-btn ${active ? 'is-active' : ''}`}
              aria-pressed={active}
              onClick={() => setCategory(cat.id)}
              title={cat.label}
            >
              <span aria-hidden="true">{cat.emoji}</span>
              <span>{cat.label}</span>
            </button>
          );
        })}
      </div>

      {/* Video Space Grid */}
      <div className="room-spaces-scroll custom-scrollbar">
        <div className="room-spaces-section-head">
          <span>
            {viewTab === 'favorites'
              ? 'Favorites'
              : liveResults.length > 0
              ? 'YouTube Spaces & Featured'
              : 'Featured Spaces'}
          </span>
        </div>

        {filteredSpaces.length === 0 ? (
          <div className="room-spaces-empty">
            <Icon name="youtube" className="w-7 h-7 opacity-40" />
            <strong>
              {viewTab === 'favorites' ? 'No favorite spaces yet' : 'No matching spaces'}
            </strong>
            <span>
              {viewTab === 'favorites'
                ? 'Tap the heart on any space card to save it here.'
                : isHost
                ? 'Paste any YouTube URL above to share it as the room background.'
                : 'Try another filter or ask the host to set a YouTube link.'}
            </span>
          </div>
        ) : (
          <div className="room-spaces-grid" data-testid="roomSpacesGrid">
            {filteredSpaces.map(space => {
              const isSelected = activeSpace?.youtubeId === space.youtubeId;
              const isFav = favoriteIds.includes(space.youtubeId);
              const isBusy = applyingId === space.youtubeId;

              return (
                <div
                  key={space.youtubeId}
                  className={`room-space-card ${isSelected ? 'is-selected' : ''} ${
                    !isHost ? 'is-readonly' : ''
                  }`}
                  data-testid={`spaceCard-${space.youtubeId}`}
                >
                  <button
                    type="button"
                    className="room-space-card-trigger"
                    onClick={() => void handleApplyPreset(space)}
                    disabled={isBusy}
                    aria-label={`${isHost ? 'Set room space to' : 'Room space'} ${space.title}`}
                  >
                    <div className="room-space-thumb-wrap">
                      <img
                        src={getSpaceThumbnailUrl(space.youtubeId)}
                        alt={space.title}
                        loading="lazy"
                        className="room-space-thumb"
                      />
                      <span className="room-space-thumb-scrim" aria-hidden="true" />
                      {isSelected && (
                        <span className="room-space-active-badge">
                          <span className="rsa-dot" aria-hidden="true" />
                          ACTIVE
                        </span>
                      )}
                      {isBusy && <span className="room-space-busy-badge">Syncing...</span>}
                    </div>
                    <div className="room-space-meta">
                      <span className="room-space-title">{space.title}</span>
                      <span className="room-space-author">{space.author}</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    className={`room-space-fav-btn ${isFav ? 'is-fav' : ''}`}
                    onClick={e => handleToggleFavorite(space.youtubeId, e)}
                    aria-label={isFav ? `Remove ${space.title} from favorites` : `Favorite ${space.title}`}
                    title={isFav ? 'Remove from favorites' : 'Add to favorites'}
                  >
                    <Icon name="heart" className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Active Space Control Bar */}
      <div className="room-spaces-footer" data-testid="roomSpacesFooter">
        <div className="room-spaces-now">
          {activeSpace ? (
            <>
              <img
                src={getSpaceThumbnailUrl(activeSpace.youtubeId)}
                alt={activeSpace.title}
                className="room-spaces-now-thumb"
              />
              <div className="room-spaces-now-copy">
                <div className="rsn-title">{activeSpace.title}</div>
                <div className="rsn-sub">{activeSpace.author || 'YouTube'}</div>
              </div>
            </>
          ) : (
            <div className="room-spaces-now-copy">
              <div className="rsn-title">No Space Active</div>
              <div className="rsn-sub">
                {isHost ? 'Select a space or paste a YouTube link' : `Waiting for ${room.hostName} to pick a space`}
              </div>
            </div>
          )}
        </div>

        <div className="room-spaces-controls">
          {activeSpace && (
            <>
              <button
                type="button"
                className={`room-spaces-ctl-btn ${!spaceMuted ? 'is-live' : ''}`}
                onClick={onToggleSpaceMuted}
                aria-label={spaceMuted ? 'Unmute space audio' : 'Mute space audio'}
                aria-pressed={spaceMuted}
                title={spaceMuted ? 'Unmute ambient space audio' : 'Mute ambient space audio'}
                data-testid="roomSpaceMuteBtn"
              >
                <Icon name={spaceMuted ? 'volumeMute' : 'volume'} className="w-3.5 h-3.5" />
              </button>

              <input
                type="range"
                min={0}
                max={100}
                value={spaceMuted ? 0 : spaceVolume}
                onChange={e => onChangeSpaceVolume(Number(e.target.value))}
                style={
                  {
                    '--p': getSpaceVolumeFillPercent(spaceMuted, spaceVolume),
                  } as React.CSSProperties
                }
                aria-label="Room space volume"
                className="music-range room-spaces-vol"
              />

              <button
                type="button"
                className={`room-spaces-follow-btn ${followHostSpace ? 'is-on' : ''}`}
                onClick={onToggleFollowHostSpace}
                data-testid="roomSpaceFollowBtn"
                title={
                  followHostSpace
                    ? 'Space player active (click to pause Space screen)'
                    : 'Space player paused (click to resume)'
                }
              >
                {followHostSpace ? 'Live ✓' : 'Paused'}
              </button>

              {isHost && (
                <button
                  type="button"
                  disabled={applyingId === '__clear__'}
                  onClick={() => void handleClearSpace()}
                  className="room-spaces-clear-btn"
                  data-testid="roomSpaceClearBtn"
                  title="Reset room to personal backgrounds"
                >
                  Clear
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
