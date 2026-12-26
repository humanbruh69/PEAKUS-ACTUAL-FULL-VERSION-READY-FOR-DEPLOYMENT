import type { Request, Response } from 'express';
import type { StudyPage, StudyRow, StudyRequest } from '../src/lib/studyBrowse';

const cache = new Map<string, { expires: number; page: StudyPage }>();
const pending = new Map<string, Promise<StudyPage>>();
const videoId = /^[\w-]{11}$/;
const validId = /^[@\w.-]{1,128}$/;
const validKinds = ['video', 'channel', 'playlist', 'uploads', 'collections', 'tracks', 'comments', 'about'];
const cleanTitle = (text: string) => text.replace(/&(?:amp|quot|lt|gt|#39|#x27);/g,
  entity => ({ '&amp;': '&', '&quot;': '"', '&lt;': '<', '&gt;': '>' }[entity] || "'"));

function durationLabel(iso?: string) {
  const match = iso?.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return undefined;
  const [, h, m = '0', s = '0'] = match;
  return (h ? h + ':' + m.padStart(2, '0') : m) + ':' + s.padStart(2, '0');
}

class ServiceError extends Error {}

export async function browseYouTube(input: StudyRequest, key: string, request = fetch): Promise<StudyPage> {
  const { kind, q = '', id = '', page, sort, duration, cc } = input;
  const search = ['video','channel','playlist'].includes(kind);
  if (!validKinds.includes(kind) || (search ? !q.trim() : !validId.test(id))
      || (['comments','about'].includes(kind) && !videoId.test(id))) {
    throw new ServiceError('Invalid search or video link.');
  }
  async function api(resource: string, params: Record<string,string>) {
    const url = 'https://www.googleapis.com/youtube/v3/' + resource + '?' + new URLSearchParams(params);
    const response = await request(url, { headers: { 'X-Goog-Api-Key': key }, signal: AbortSignal.timeout(8000) });
    const data = await response.json();
    if (!response.ok) {
      const reason = data.error?.errors?.[0]?.reason;
      if (reason === 'commentsDisabled') throw new ServiceError('Comments are turned off for this video.');
      if (response.status === 429 || /quota|limit/i.test(reason)) throw new ServiceError('YouTube request limit reached. Try again later.');
      if (response.status === 404) throw new ServiceError('This item is private or unavailable.');
      throw new ServiceError('YouTube rejected the request. Check the server key and API permissions.');
    }
    return data;
  }
  const paging = { maxResults: '20', ...(page ? { pageToken: page } : {}) };
  let data;
  if (search) {
    data = await api('search', {
      ...paging, part: 'snippet', type: kind, q, safeSearch: 'strict',
      order: ['date','viewCount'].includes(sort || '') ? sort! : 'relevance',
      ...(kind === 'video' ? {
        videoEmbeddable: 'true', videoSyndicated: 'true',
        videoDuration: ['short','medium','long'].includes(duration || '') ? duration! : 'any',
        videoCaption: cc === '1' ? 'closedCaption' : 'any',
      } : {}),
    });
  } else if (kind === 'comments') {
    data = await api('commentThreads', { ...paging, videoId: id, part: 'snippet', textFormat: 'plainText',
      order: sort === 'time' ? 'time' : 'relevance' });
    return { next: data.nextPageToken, items: (data.items || []).map((item: any) => {
      const c = item.snippet.topLevelComment.snippet;
      return { kind: 'comment', id: item.id, title: c.textDisplay, channel: c.authorDisplayName,
        likes: c.likeCount, date: c.publishedAt };
    }) };
  } else if (kind === 'about') {
    data = await api('videos', { part: 'snippet,statistics,contentDetails', id });
  } else if (kind === 'collections') {
    let channelId = id;
    if (id.startsWith('@')) {
      const channel = await api('channels', { part: 'id', forHandle: id });
      channelId = channel.items?.[0]?.id;
      if (!channelId) throw new ServiceError('Channel unavailable.');
    }
    data = await api('playlists', { ...paging, part: 'snippet', channelId });
  } else {
    let playlistId = id;
    if (kind === 'uploads') {
      const channel = await api('channels', { part: 'contentDetails', ...(id.startsWith('@') ? { forHandle: id } : { id }) });
      playlistId = channel.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
      if (!playlistId) throw new ServiceError('No public uploads for this channel.');
    }
    data = await api('playlistItems', { ...paging, part: 'snippet', playlistId });
  }

  const items: StudyRow[] = [];
  for (const item of data.items || []) {
    const s = item.snippet;
    const type = kind === 'collections' ? 'playlist' : search ? kind : 'video';
    const itemId = search ? item.id[type + 'Id'] : s?.resourceId?.videoId || item.id;
    if (!s || !validId.test(itemId || '') || (type === 'video' && !videoId.test(itemId))
        || ['Private video','Deleted video'].includes(s.title)) continue;
    const image = s.thumbnails?.medium?.url || s.thumbnails?.default?.url;
    items.push({
      id: itemId, kind: type as StudyRow['kind'], title: cleanTitle(s.title || ''),
      channel: s.videoOwnerChannelTitle || s.channelTitle || s.title,
      channelId: type === 'channel' ? itemId : s.videoOwnerChannelId || s.channelId,
      image: image?.startsWith('https://') ? image : undefined,
      description: kind === 'about' ? s.description : s.description?.slice(0, 180),
      date: s.publishedAt, views: item.statistics?.viewCount,
      captions: item.contentDetails?.caption === 'true',
    });
  }
  if (items[0]?.kind === 'video' && kind !== 'about') {
    const details = await api('videos', { part: 'contentDetails,status,statistics', id: items.map(row => row.id).join(',') });
    const playable = items.filter(row => {
      const item = details.items?.find((v: any) => v.id === row.id);
      if (!item?.status?.embeddable || item.contentDetails?.contentRating?.ytRating === 'ytAgeRestricted') return false;
      row.duration = durationLabel(item.contentDetails?.duration);
      row.captions = item.contentDetails?.caption === 'true';
      row.views = item.statistics?.viewCount;
      return true;
    });
    return { items: playable, next: data.nextPageToken };
  }
  return { items, next: data.nextPageToken };
}

export async function studyTubeApi(req: Request, res: Response) {
  const key = process.env.YOUTUBE_API_KEY?.trim();
  if (!key) return res.json({ items: [], configured: false });
  const param = (name: string, max = 128) => typeof req.query[name] === 'string' ? req.query[name].trim().slice(0, max) : '';
  const input = { kind: param('kind'), id: param('id'), q: param('q'), sort: param('sort'),
    cc: param('cc'), duration: param('duration'), page: param('page', 512) } as StudyRequest;
  const cacheId = JSON.stringify(input);
  const saved = cache.get(cacheId);
  if (saved && saved.expires > Date.now()) return res.json(saved.page);
  try {
    let job = pending.get(cacheId);
    if (!job) {
      job = browseYouTube(input, key);
      pending.set(cacheId, job);
    }
    const page = await job;
    if (cache.size >= 150) cache.delete(cache.keys().next().value!);
    cache.set(cacheId, { page, expires: Date.now() + 600_000 });
    return res.json(page);
  } catch (err) {
    return res.status(502).json({ error: err instanceof ServiceError ? err.message : 'Could not reach YouTube. Please retry.' });
  } finally { pending.delete(cacheId); }
}
