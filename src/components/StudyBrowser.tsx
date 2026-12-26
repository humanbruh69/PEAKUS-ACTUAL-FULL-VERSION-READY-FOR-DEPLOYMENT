import React, { useEffect, useState } from 'react';
import { ArrowLeft, Captions, ListPlus, Play, X } from 'lucide-react';
import { chapterTime, loadStudyPage, type StudyRequest, type StudyRow } from '../lib/studyBrowse';
import type { StudyTubeItem } from '../lib/studyTubeEngine';

type View = StudyRequest & { label: string };
const views = (count?: string) => count ? new Intl.NumberFormat('en', { notation: 'compact' }).format(Number(count)) + ' views' : '';
const date = (iso?: string) => iso ? new Date(iso).toLocaleDateString() : '';

function usePages(view: View) {
  const [rows, setRows] = useState<StudyRow[]>([]);
  const [page, setPage] = useState('');
  const [next, setNext] = useState('');
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const key = JSON.stringify(view);
  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setError('');
    const { label, ...request } = JSON.parse(key) as View;
    loadStudyPage({ ...request, page }, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setMissing(result.configured === false);
      setNext(result.next || '');
      setRows(previous => {
        const merged = page ? [...previous, ...result.items] : result.items;
        return Array.from(new Map(merged.map(row => [row.id, row])).values());
      });
    }).catch(e => {
      if (!controller.signal.aborted) setError(e.message);
    }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [key, page, retry]);
  const footer = busy ? <p role="status">Loading…</p> : error ?
    <p role="alert">{error} <button onClick={() => setRetry(n => n + 1)}>Retry</button></p> :
    next ? <button className="st-more" onClick={() => setPage(next)}>Load more</button> :
    !rows.length && !missing ? <p>No results here.</p> : null;
  return { rows, missing, busy, footer };
}

type BrowserProps = {
  view: View;
  queue: StudyTubeItem[];
  change: (view: View, replace?: boolean) => void;
  play: (row: StudyRow) => void;
  enqueue: (rows: StudyRow[], playAll?: boolean) => void;
};

export function StudyBrowser({ view, queue, change, play, enqueue }: BrowserProps) {
  const { rows, missing, footer } = usePages(view);
  const search = !!view.q;
  const videos = rows.filter(row => row.kind === 'video');
  const newVideos = videos.filter(row => !queue.some(saved => saved.youtubeId === row.id));
  const matches = queue.filter(item => (item.title + ' ' + item.channel).toLowerCase().includes(view.q?.toLowerCase() || ''));
  const update = (update: Partial<View>) => change({ ...view, ...update }, true);
  return <>
    <div className="st-options">
      {search ? <>
        {(['video','channel','playlist'] as const).map(kind =>
          <button key={kind} aria-pressed={view.kind === kind} onClick={() => update({ kind })}>{kind}s</button>)}
        <select aria-label="Sort results" value={view.sort || ''} onChange={e => update({ sort: e.target.value })}>
          <option value="">Relevance</option><option value="date">Newest</option><option value="viewCount">Most viewed</option>
        </select>
        {view.kind === 'video' && <>
          <select aria-label="Duration" value={view.duration || ''} onChange={e => update({ duration: e.target.value })}>
            <option value="">Any length</option><option value="short">Under 4 min</option>
            <option value="medium">4–20 min</option><option value="long">Over 20 min</option>
          </select>
          <button aria-pressed={view.cc === '1'} onClick={() => update({ cc: view.cc === '1' ? '0' : '1' })}><Captions />Captions</button>
        </>}
      </> : <>
        {view.kind !== 'tracks' && <>
          <button aria-pressed={view.kind === 'uploads'} onClick={() => update({ kind: 'uploads' })}>Uploads</button>
          <button aria-pressed={view.kind === 'collections'} onClick={() => update({ kind: 'collections' })}>Playlists</button>
        </>}
        {videos.length > 0 && <button onClick={() => enqueue(videos, true)}><Play />Play {videos.length} loaded</button>}
        {videos.length > 0 && <button disabled={!newVideos.length} onClick={() => enqueue(newVideos)}><ListPlus />
          {newVideos.length ? 'Queue ' + newVideos.length + ' new videos' : 'All queued'}</button>}
      </>}
    </div>
    <div className="st-list">
      {missing && <>
        <p>Live YouTube search needs a server key. Paste a video link or choose a saved lesson.</p>
        <a target="_blank" rel="noreferrer" href={search ? 'https://www.youtube.com/results?search_query=' + encodeURIComponent(view.q!) :
          'https://www.youtube.com/' + (view.kind === 'tracks' ? 'playlist?list=' : view.id?.startsWith('@') ? '' : 'channel/') + view.id}>Open on YouTube ↗</a>
        {view.kind === 'video' && matches.map(item => <button key={item.id} onClick={() => play({ id: item.youtubeId, kind: 'video',
          title: item.title, channel: item.channel || 'YouTube' })}>{item.title}</button>)}
      </>}
      {rows.map(row => {
        const queued = queue.some(item => item.youtubeId === row.id);
        const open = () => row.kind === 'video' ? play(row) : change({
          kind: row.kind === 'channel' ? 'uploads' : 'tracks', id: row.id, label: row.title,
        });
        return <article className="st-item" key={row.id}>
          <button className="st-thumb" onClick={open} aria-label={'Open ' + row.title}>
            <img className={row.kind} loading="lazy" src={row.image} alt="" />
            {row.duration && <small>{row.duration}</small>}
          </button>
          <div>
            <button className="st-title" onClick={open}>{row.title}</button>
            {row.channelId && row.kind !== 'channel' && <button className="st-by"
              onClick={() => change({ kind: 'uploads', id: row.channelId, label: row.channel })}>{row.channel}</button>}
            <p>{row.kind === 'video' ? [views(row.views), date(row.date), row.captions && 'CC'].filter(Boolean).join(' · ') : row.description}</p>
          </div>
          {row.kind === 'video' && <button disabled={queued} aria-label={'Queue ' + row.title} onClick={() => enqueue([row])}>{queued ? 'Queued' : '+ Queue'}</button>}
        </article>;
      })}
      {footer}
    </div>
  </>;
}

export function BrowserPanel({ history, setHistory, ...props }: Omit<BrowserProps, 'view' | 'change'> & {
  history: View[]; setHistory: React.Dispatch<React.SetStateAction<View[]>>;
}) {
  const view = history.at(-1);
  if (!view) return null;
  return <section className="st-browser st-surface" data-testid="studyTubeSearchResults" aria-label="YouTube search results">
    <header>
      {history.length > 1 && <button aria-label="Back to results" onClick={() => setHistory(history.slice(0,-1))}><ArrowLeft /></button>}
      <strong>{view.label}</strong>
      <button aria-label="Close search" onClick={() => setHistory([])}><X /></button>
    </header>
    <StudyBrowser key={JSON.stringify(view)} {...props} view={view}
      change={(next, replace) => setHistory([...(replace ? history.slice(0,-1) : history), next])} />
  </section>;
}

export function VideoInfo({ view, seek, openChannel }: {
  view: View; seek: (t: number) => void; openChannel: (row: StudyRow) => void;
}) {
  const { rows, missing, footer } = usePages(view);
  return <div className="st-info st-surface">
    {missing && <p>Connect the server’s YouTube API key to load {view.label.toLowerCase()}.
      {' '}<a href={'https://www.youtube.com/watch?v=' + view.id} target="_blank" rel="noreferrer">View on YouTube ↗</a></p>}
    {rows.map(row => <article key={row.id}>
      {row.kind === 'comment' ? <><strong>{row.channel}</strong> <small>{date(row.date)} · {row.likes} likes</small>
        <p>{row.title}</p></> : <>
        <h3>{row.title}</h3>
        <button disabled={!row.channelId} onClick={() => openChannel(row)}>{row.channel}</button>
        <small>{[views(row.views), date(row.date), row.captions && 'Captions available'].filter(Boolean).join(' · ')}</small>
        <p>{(row.description || 'No description provided.').split(/(\b(?:\d{1,2}:)?\d{1,2}:[0-5]\d\b)/).map((part,i) =>
          i % 2 ? <button className="st-stamp" key={i} onClick={() => seek(chapterTime(part))}><Play />{part}</button> : part)}</p>
      </>}
    </article>)}
    {footer}
  </div>;
}
