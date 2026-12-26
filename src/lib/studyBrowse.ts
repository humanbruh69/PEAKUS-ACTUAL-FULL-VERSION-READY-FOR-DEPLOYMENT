import { extractYouTubeId } from './studyTubeEngine';

export type StudyKind = 'video' | 'channel' | 'playlist';
export type BrowseKind = StudyKind | 'uploads' | 'tracks' | 'collections' | 'about' | 'comments';
export type StudyRow = {
  id: string;
  kind: StudyKind | 'comment';
  title: string;
  channel: string;
  channelId?: string;
  image?: string;
  description?: string;
  date?: string;
  duration?: string;
  captions?: boolean;
  views?: string;
  likes?: number;
};
export type StudyPage = { items: StudyRow[]; next?: string; error?: string; configured?: boolean };
export type StudyRequest = {
  kind: BrowseKind; q?: string; id?: string; page?: string;
  sort?: string; duration?: string; cc?: string;
};

export function studyLink(input: string) {
  const raw = input.trim();
  const explicit = raw.match(/^id:([\w-]{11})$/i);
  if (explicit) return { kind: 'video' as const, id: explicit[1] };
  const id = extractYouTubeId(raw);
  // Plain words such as "programming" are legitimate eleven-letter searches.
  if (id && /^[\w-]{11}$/.test(id) && (/[/_0-9-]/.test(raw) || /[A-Z].*[a-z]|[a-z].*[A-Z]/.test(raw))) {
    return { kind: 'video' as const, id };
  }
  if (/^@[\w.-]+$/.test(raw)) return { kind: 'uploads' as const, id: raw };
  try {
    const url = new URL(raw);
    if (!/(^|\.)youtube\.com$/.test(url.hostname)) return null;
    const list = url.searchParams.get('list');
    if (list && /^[\w-]+$/.test(list)) return { kind: 'tracks' as const, id: list };
    const channel = url.pathname.match(/^\/(?:channel\/([\w-]+)|(@[\w.-]+))/);
    if (channel) return { kind: 'uploads' as const, id: channel[1] || channel[2] };
  } catch { /* ordinary search */ }
  return null;
}

export function chapterTime(value: string) {
  return value.split(':').reduce((seconds, part) => seconds * 60 + Number(part), 0);
}

export function asWebVtt(source: string) {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (/^WEBVTT(?:\s|$)/.test(text)) return text;
  if (!/\d\d:\d\d:\d\d,\d{3}\s+-->/.test(text)) throw new Error('Choose a WebVTT or SRT subtitle file.');
  return 'WEBVTT\n\n' + text.replace(/(\d\d:\d\d:\d\d),(\d{3})/g, '$1.$2');
}

export async function loadStudyPage(request: StudyRequest, signal: AbortSignal): Promise<StudyPage> {
  const response = await fetch('/api/studytube?' + new URLSearchParams(request), { signal });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('StudyTube needs the Peakus server for YouTube data.');
  }
  const page = await response.json() as StudyPage;
  if (!response.ok || page.error) throw new Error(page.error || 'YouTube data unavailable.');
  return page;
}
