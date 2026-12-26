import 'dotenv/config';
import { getSpaceStatus } from './spaceStatus';

if (!process.env.YOUTUBE_API_KEY?.trim()) {
  console.log('Using bundled Spaces. Set YOUTUBE_API_KEY on the server to enable metadata checks.');
} else {
  try {
    const result = await getSpaceStatus(true);
    console.log('Unavailable video IDs', result?.unavailable);
    if (process.env.SPACES_FIRESTORE_CACHE === 'true') console.log('Updated the shared Firestore catalog.');
  } catch {
    console.error('Refresh failed. Check YouTube Data API access, quota and optional Firestore credentials.');
    process.exitCode = 1;
  }
}
