import { GoogleAuth } from 'google-auth-library';
import config from '../firebase-applet-config.json';
import destinations from '../src/lib/destinations.json';
import { CURATED_ROOM_SPACES } from '../src/lib/spacesCatalog';

const scenes = [...CURATED_ROOM_SPACES, ...destinations];
const day = 86_400_000;
const firestoreUrl = 'https://firestore.googleapis.com/v1/projects/' + config.projectId
  + '/databases/' + config.firestoreDatabaseId + '/documents/catalog/spaces';
type Snapshot = { checkedAt: number; channels: Record<string, string>; unavailable: string[] };
type Video = {
  id: string;
  snippet?: { channelTitle?: string };
  status?: { embeddable?: boolean; privacyStatus?: string };
  contentDetails?: { contentRating?: { ytRating?: string } };
};

export async function checkVideos(ids: string[], key: string, request = fetch): Promise<Snapshot> {
  const channels: Record<string, string> = {};
  const unavailable: string[] = [];
  for (let start = 0; start < ids.length; start += 50) {
    const batch = ids.slice(start, start + 50);
    const params = new URLSearchParams({
      part: 'snippet,status,contentDetails',
      fields: 'items(id,snippet/channelTitle,status(embeddable,privacyStatus),contentDetails/contentRating/ytRating)',
      id: batch.join(','),
    });
    const response = await request('https://www.googleapis.com/youtube/v3/videos?' + params, {
      headers: { 'X-Goog-Api-Key': key }, signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('YouTube metadata request failed (' + response.status + ')');
    const data = await response.json() as { items: Video[] };
    if (!Array.isArray(data.items)) throw new Error('Missing video list');
    for (const id of batch) {
      const item = data.items.find(video => video.id === id);
      if (!item?.status?.embeddable || item.status.privacyStatus !== 'public'
        || item.contentDetails?.contentRating?.ytRating === 'ytAgeRestricted') {
        unavailable.push(id);
      } else if (item.snippet?.channelTitle) channels[id] = item.snippet.channelTitle;
    }
  }
  return { checkedAt: Date.now(), channels, unavailable };
}

// Only the server's application default credentials can publish the shared cache.
// The document contains public catalog metadata, never users' links or activity.
async function firestore(snapshot?: Snapshot): Promise<Snapshot | null> {
  const client = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/datastore'] });
  const token = await client.getAccessToken();
  if (!token) throw new Error('Application default credentials unavailable');
  const response = await fetch(firestoreUrl, {
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    method: snapshot ? 'PATCH' : 'GET',
    body: snapshot ? JSON.stringify({ fields: {
      snapshot: { stringValue: JSON.stringify(snapshot) },
      scenes: { stringValue: JSON.stringify(scenes) },
    } }) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  if (!snapshot && response.status === 404) return null;
  if (!response.ok) throw new Error('Catalog cache request failed (' + response.status + ')');
  if (snapshot) return snapshot;
  const data = await response.json();
  if (data.fields.scenes.stringValue !== JSON.stringify(scenes)) return null;
  return JSON.parse(data.fields.snapshot.stringValue);
}

let cache: Snapshot | null = null;
let pending: Promise<Snapshot | null> | undefined;
let retryAt = 0;

export async function getSpaceStatus(force = false) {
  const key = process.env.YOUTUBE_API_KEY?.trim();
  const shared = process.env.SPACES_FIRESTORE_CACHE === 'true';
  if (!key && !shared) return null;
  if (!force && cache && Date.now() - cache.checkedAt < day) return cache;
  if (!force && Date.now() < retryAt) return null;
  if (!pending) {
    pending = (async () => {
      if (shared && !force) {
        const saved = await firestore();
        if (saved && Date.now() - saved.checkedAt < day) return saved;
      }
      if (!key) return null;
      const snapshot = await checkVideos(scenes.map(scene => scene.youtubeId), key);
      if (shared) await firestore(snapshot);
      return snapshot;
    })().then(value => {
      cache = value;
      if (!value) retryAt = Date.now() + 600_000;
      return value;
    }).catch(error => {
      retryAt = Date.now() + 600_000;
      throw error;
    }).finally(() => { pending = undefined; });
  }
  return pending;
}
