import { useEffect, useRef, useState } from 'react';
import { chatGif, reactions } from '../lib/chatGif';
import './chatGif.css';

export function ChatMessage({ text }: { text: string }) {
  const gif = chatGif(text);
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(() => !gif?.external && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (!gif || failed) return <>{text}</>;
  return <>
    <button type="button" className="chat-gif-media" aria-label={visible ? 'Hide GIF' : 'Show GIF'}
      onClick={() => setVisible(!visible)}>
      {visible ? <img src={gif.src} alt={gif.alt} referrerPolicy="no-referrer" loading="lazy"
        onError={() => setFailed(true)} /> : <>▶ {gif.external ? 'Load GIF from ' + new URL(gif.src).hostname : gif.alt + ' · GIF'}</>}
    </button>
    {gif.caption}
  </>;
}

export function GifPicker({ value, change, disabled }: {
  value: string; change: (draft: string) => void; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const gif = chatGif(value);
  const caption = gif?.caption ?? value;
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        root.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('pointerdown', close);
    window.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', escape, true);
    };
  }, [open]);
  return <div ref={root} className="chat-gifs">
    <button type="button" aria-label="Choose GIF" aria-expanded={open} disabled={disabled}
      onClick={() => setOpen(!open)}>
      {gif && !gif.external ? <img src={gif.src} alt={gif.alt} /> : 'GIF'}
    </button>
    {open && !disabled && <div className="chat-gif-grid" role="group" aria-label="Study GIFs">
      <div>Choose a GIF {gif && <button type="button" onClick={() => { change(caption); setOpen(false); }}>Remove GIF</button>}</div>
      {Object.entries(reactions).map(([id, label]) => {
        const draft = `[gif:${id}] ${caption}`;
        return <button key={id} type="button" disabled={draft.length > 300} title={label} onClick={() => {
          change(draft);
          setOpen(false);
          root.current?.closest('form')?.querySelector('input')?.focus();
        }}><img alt={label} src={`/chat/${id}.gif`} /></button>;
      })}
      <div>{caption.length > 287 ? 'Shorten your message to add a GIF.' : 'Or paste a direct GIPHY or Tenor .gif link in chat.'}</div>
    </div>}
  </div>;
}
