import React, { useEffect, useRef, useState } from 'react';
import { Captions, FolderOpen, BookmarkPlus, ArrowLeft } from 'lucide-react';
import { asWebVtt } from '../lib/studyBrowse';
import { formatStudyTime, STUDY_SPEED_PRESETS } from '../lib/studyTubeEngine';

export function FilePicker({ onFile }: { onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <input ref={input} type="file" hidden accept="video/*" aria-label="Choose video file" onChange={e => {
      const file = e.target.files?.[0];
      if (file) onFile(file);
      e.target.value = '';
    }} />
    <button type="button" className="st-file" title="Open a video from this device" onClick={() => input.current?.click()}>
      <FolderOpen />Local video
    </button>
  </>;
}

export function NativeLesson({ file, close, replace, note }: {
  file: File; close: () => void; replace: (file: File) => void; note?: (line: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const captions = useRef<HTMLInputElement>(null);
  const [track, setTrack] = useState('');
  const [error, setError] = useState('');
  const [rate, setRate] = useState(1);
  const [marks, setMarks] = useState<number[]>([]);
  const [a, setA] = useState<number | null>(null);
  const [b, setB] = useState<number | null>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const player = video.current!;
    player.src = url;
    return () => { player.pause(); URL.revokeObjectURL(url); };
  }, [file]);
  useEffect(() => () => { if (track) URL.revokeObjectURL(track); }, [track]);
  const time = () => video.current?.currentTime || 0;
  return <div className="pop studytube-pop window-embedded st-native st-surface">
    <header>
      <button onClick={close}><ArrowLeft />YouTube</button>
      <strong>{file.name}</strong>
      <FilePicker onFile={replace} />
    </header>
    <video ref={video} controls playsInline preload="metadata" onRateChange={e => setRate(e.currentTarget.playbackRate)}
      onError={() => setError('This browser couldn’t play that file. Try an MP4 or WebM video.')}
      onTimeUpdate={e => {
        if (a !== null && b !== null && time() >= b) e.currentTarget.currentTime = a;
      }}>
      {track && <track key={track} default kind="captions" label="Loaded subtitles" src={track}
        onLoad={e => { e.currentTarget.track.mode = 'showing'; }}
        onError={() => setError('Could not read those captions.')} />}
    </video>
    <div className="st-options">
      <span>Speed</span>
      {STUDY_SPEED_PRESETS.map(speed => <button key={speed} aria-pressed={rate === speed}
        onClick={() => { video.current!.playbackRate = speed; }}>{speed}×</button>)}
    </div>
    <div className="st-options">
      <input ref={captions} type="file" hidden accept=".vtt,.srt" aria-label="Choose subtitles" onChange={async e => {
        const source = e.target.files?.[0];
        e.target.value = '';
        if (!source) return;
        try {
          const vtt = asWebVtt(await source.text());
          setTrack(URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' })));
          setError('');
        } catch { setError('Choose valid SRT or WebVTT captions.'); }
      }} />
      <button onClick={() => captions.current?.click()}><Captions />{track ? 'Replace subtitles' : 'Load SRT / VTT'}</button>
      <button onClick={() => {
        if (a === null) setA(time());
        else if (b !== null) { setA(null); setB(null); }
        else if (time() > a) { setB(time()); video.current!.currentTime = a; }
      }}>{a === null ? 'Set loop start' : b === null ? 'Set end after ' + formatStudyTime(a) : 'Clear loop'}</button>
      <button onClick={() => setMarks([...new Set([...marks, Math.floor(time())])].sort((x,y) => x-y))}><BookmarkPlus />Bookmark</button>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="st-list">
      <p>Local video stays on this device. Bookmarks last until you close or replace it.</p>
      {marks.map(t => <div key={t}>
        <button onClick={() => { video.current!.currentTime = t; }}>{formatStudyTime(t)}</button>
        {note && <button onClick={() => note(file.name + ' · ' + formatStudyTime(t))}>Send to notes</button>}
        <button onClick={() => setMarks(marks.filter(m => m !== t))}>Remove</button>
      </div>)}
    </div>
  </div>;
}
