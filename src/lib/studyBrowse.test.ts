import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asWebVtt, chapterTime, studyLink } from './studyBrowse';
import { browseYouTube } from '../../scripts/studyTubeApi';

test('StudyTube understands search terms, videos, playlists and handles', () => {
  assert.equal(studyLink('programming'), null);
  assert.equal(studyLink('mathematics'), null);
  assert.deepEqual(studyLink('https://youtu.be/Abc12345678'), { kind: 'video', id: 'Abc12345678' });
  assert.deepEqual(studyLink('id:abcdefghijk'), { kind: 'video', id: 'abcdefghijk' });
  assert.deepEqual(studyLink('https://youtube.com/playlist?list=PL1234'), { kind: 'tracks', id: 'PL1234' });
  assert.deepEqual(studyLink('https://youtube.com/@lectures/videos'), { kind: 'uploads', id: '@lectures' });
});

test('chapter seconds and native SRT and WebVTT captions', () => {
  assert.equal(chapterTime('01:02:03'), 3723);
  assert.equal(chapterTime('02:15'), 135);
  const track = asWebVtt('1\r\n00:00:01,000 --> 00:00:02,300\r\nWelcome');
  assert.equal(track, 'WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.300\nWelcome');
  assert.equal(asWebVtt(track), track);
  assert.throws(() => asWebVtt('not subtitles'));
});

const id = 'Abc12345678';
const snippet = { title: 'Data &amp; graphs', channelTitle: 'Classes', channelId: 'UC1' };
test('search filters and pagination reach YouTube, excluding unavailable videos', async () => {
  const result = await browseYouTube({ kind: 'video', duration: 'long', q: 'graphs', sort: 'date', cc: '1', page: 'abc' },
    'fake-key', async (url, init) => {
      const request = new URL(String(url));
      assert.equal(new Headers(init?.headers).get('X-Goog-Api-Key'), 'fake-key');
      assert.ok(!request.search.includes('fake-key'));
      if (request.pathname.endsWith('/search')) {
        for (const [field,value] of Object.entries({ videoDuration: 'long', videoCaption: 'closedCaption', order: 'date', pageToken: 'abc' })) {
          assert.equal(request.searchParams.get(field), value);
        }
        return Response.json({ nextPageToken: 'def', items: [id, '12345678901'].map(videoId => ({ id: { videoId }, snippet })) });
      }
      return Response.json({ items: [{ id, status: { embeddable: true }, contentDetails: { duration: 'PT1H2M3S', caption: 'true' } }] });
    });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].duration, '1:02:03');
  assert.equal(result.items[0].title, 'Data & graphs');
  assert.equal(result.next, 'def');
});

test('channel uploads follow the uploads playlist and preserve playable IDs', async () => {
  const result = await browseYouTube({ kind: 'uploads', id: '@classes' }, 'test', async url => {
    const request = new URL(String(url));
    if (request.pathname.endsWith('/channels')) {
      assert.equal(request.searchParams.get('forHandle'), '@classes');
      return Response.json({ items: [{ contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] });
    }
    if (request.pathname.endsWith('/playlistItems')) {
      assert.equal(request.searchParams.get('playlistId'), 'UU1');
      return Response.json({ items: [{ snippet: { ...snippet, resourceId: { videoId: id } } }] });
    }
    return Response.json({ items: [{ id, status: { embeddable: true } }] });
  });
  assert.equal(result.items[0].id, id);
});

test('public comments are plain text, with disabled comments reported separately', async () => {
  const result = await browseYouTube({ kind: 'comments', id }, 'test', async url => {
    assert.equal(new URL(String(url)).searchParams.get('textFormat'), 'plainText');
    return Response.json({ items: [{ id: 'c', snippet: { topLevelComment: { snippet: {
      authorDisplayName: 'Reader', textDisplay: 'Nice explanation', likeCount: 3,
    } } } }] });
  });
  assert.equal(result.items[0].title, 'Nice explanation');
  await assert.rejects(browseYouTube({ kind: 'comments', id }, 'test', async () =>
    Response.json({ error: { errors: [{ reason: 'commentsDisabled' }] } }, { status: 403 })), /turned off/);
});
