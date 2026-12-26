import { studyTubeApi } from './scripts/studyTubeApi.ts';
import { getSpaceStatus } from './scripts/spaceStatus.ts';
import express, { type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type, type Content, type FunctionDeclaration, type Part, type Tool } from '@google/genai';
import {
  buildFocusedWebSearchQuery,
  classifyGeminiCliError,
  extractSearchableQuery,
  getRandomThinkingVerb,
  getServerCliCosplayInstruction,
  getServerCliModelDisplayName,
  isRelevantWebResult,
  isSearchGroundingQuotaOrSupportError,
  isTransientOverloadError,
} from './src/lib/cliServerHelpers.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '25mb' }));

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

// Health check endpoint for Cloud Run startup/liveness probes
app.get('/healthz', (_req: Request, res: Response) => {
  res.status(200).json({ status: 'ok', uptime: process.uptime() });
});

// Resolve real YouTube video title & channel via oEmbed for StudyTube pasted links
app.get('/api/youtube/oembed', async (req: Request, res: Response) => {
  const videoId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return res.status(400).json({ error: 'Invalid YouTube video ID.' });
  }

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const upstream = await fetch(oembedUrl, {
      signal: AbortSignal.timeout(3500),
      headers: { Accept: 'application/json' },
    });
    if (!upstream.ok) {
      return res.json({ title: null, author_name: null });
    }
    const data = (await upstream.json()) as { title?: string; author_name?: string };
    return res.json({
      title: typeof data.title === 'string' ? data.title.trim() : null,
      author_name: typeof data.author_name === 'string' ? data.author_name.trim() : null,
    });
  } catch {
    return res.json({ title: null, author_name: null });
  }
});

interface YouTubeProxySearchItem {
  youtubeId: string;
  title: string;
  channel: string;
  duration?: string;
  thumbnailUrl?: string;
  publishedAt?: string;
}

const YOUTUBE_SEARCH_CACHE_TTL_MS = 15 * 60 * 1000;
const YOUTUBE_SEARCH_CACHE_MAX = 120;
const youtubeSearchCache = new Map<
  string,
  { expiresAt: number; results: YouTubeProxySearchItem[] }
>();

function decodeServerHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code >= 32 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    });
}

function parseServerIsoDuration(iso?: string): string | undefined {
  if (!iso || typeof iso !== 'string') return undefined;
  if (iso === 'P0D') return 'Live';
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return undefined;
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  if (h === 0 && m === 0 && s === 0) return 'Live';
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

function getServerYouTubeApiKey(): string {
  const key = process.env.YOUTUBE_API_KEY || process.env.VITE_YOUTUBE_API_KEY || '';
  return typeof key === 'string' ? key.trim() : '';
}

// Server-side YouTube Data API v3 search proxy (keeps key off client & caches queries)
app.get('/api/studytube', studyTubeApi);

app.get('/api/spaces/status', async (_req, res) => {
  try {
    const snapshot = await getSpaceStatus();
    res.set('Cache-Control', 'public, max-age=600').json(snapshot);
  } catch {
    res.status(503).json(null);
  }
});

app.get('/api/youtube/search', async (req: Request, res: Response) => {
  const ytKey = getServerYouTubeApiKey();
  if (req.query.status === '1') {
    return res.json({ configured: Boolean(ytKey) });
  }

  const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!rawQuery) {
    return res.status(400).json({ error: 'Missing search query.', results: [], configured: Boolean(ytKey) });
  }

  const cleanQuery = rawQuery.slice(0, 120);
  const scope =
    req.query.scope === 'spaces'
      ? 'spaces'
      : req.query.scope === 'music'
      ? 'music'
      : 'study';
  const rawMax = Number(req.query.maxResults);
  const maxResults = Number.isFinite(rawMax) ? Math.max(1, Math.min(12, Math.floor(rawMax))) : 8;

  if (!ytKey) {
    return res.json({
      configured: false,
      results: [],
      cached: false,
      message: 'YouTube Data API key is not configured on the server.',
    });
  }

  const effectiveQuery =
    scope === 'spaces' && !/\b(ambience|ambient|study|lofi|rain|cafe)\b/i.test(cleanQuery)
      ? `${cleanQuery} ambience study background`
      : cleanQuery;
  const cacheKey = `${scope}:${maxResults}:${effectiveQuery.toLowerCase()}`;
  const now = Date.now();
  const cached = youtubeSearchCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return res.json({ configured: true, results: cached.results, cached: true });
  }

  try {
    const searchParams = new URLSearchParams({
      part: 'snippet',
      type: 'video',
      videoEmbeddable: 'true',
      safeSearch: 'moderate',
      maxResults: String(maxResults),
      q: effectiveQuery,
      key: ytKey,
    });
    const searchUrl = `https://www.googleapis.com/youtube/v3/search?${searchParams.toString()}`;
    const searchRes = await fetch(searchUrl, {
      signal: AbortSignal.timeout(5500),
      headers: { Accept: 'application/json' },
    });

    if (!searchRes.ok) {
      const quotaLimited = searchRes.status === 403 || searchRes.status === 429;
      return res.json({
        configured: true,
        results: [],
        cached: false,
        error: quotaLimited
          ? 'YouTube search quota reached for now. Paste a direct link instead.'
          : 'YouTube search is temporarily unavailable.',
      });
    }

    const searchData = (await searchRes.json()) as { items?: any[] };
    const rawItems = Array.isArray(searchData?.items) ? searchData.items : [];
    const seenIds = new Set<string>();
    const baseResults: YouTubeProxySearchItem[] = [];

    for (const item of rawItems) {
      const id = item?.id?.videoId;
      if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{11}$/.test(id) || seenIds.has(id)) continue;
      seenIds.add(id);

      const rawThumb =
        item?.snippet?.thumbnails?.medium?.url ||
        item?.snippet?.thumbnails?.high?.url ||
        item?.snippet?.thumbnails?.default?.url;
      const safeThumb =
        typeof rawThumb === 'string' && rawThumb.startsWith('https://')
          ? rawThumb
          : `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

      baseResults.push({
        youtubeId: id,
        title: decodeServerHtmlEntities(String(item?.snippet?.title || `Video ${id}`)).slice(0, 140),
        channel: decodeServerHtmlEntities(String(item?.snippet?.channelTitle || 'YouTube')).slice(0, 80),
        thumbnailUrl: safeThumb,
        publishedAt: typeof item?.snippet?.publishedAt === 'string' ? item.snippet.publishedAt : undefined,
      });
    }

    // Best-effort 1-unit videos.list enrichment for real lecture durations
    if (baseResults.length > 0) {
      try {
        const detailParams = new URLSearchParams({
          part: 'contentDetails',
          id: baseResults.map(r => r.youtubeId).join(','),
          key: ytKey,
        });
        const detailRes = await fetch(
          `https://www.googleapis.com/youtube/v3/videos?${detailParams.toString()}`,
          { signal: AbortSignal.timeout(3000), headers: { Accept: 'application/json' } }
        );
        if (detailRes.ok) {
          const detailData = (await detailRes.json()) as { items?: any[] };
          const durMap = new Map<string, string>();
          if (Array.isArray(detailData?.items)) {
            for (const v of detailData.items) {
              const id = typeof v?.id === 'string' ? v.id : '';
              const formatted = parseServerIsoDuration(v?.contentDetails?.duration);
              if (id && formatted) durMap.set(id, formatted);
            }
          }
          for (const item of baseResults) {
            const dur = durMap.get(item.youtubeId);
            if (dur) item.duration = dur;
          }
        }
      } catch {
        // Duration enrichment is optional
      }
    }

    if (youtubeSearchCache.size >= YOUTUBE_SEARCH_CACHE_MAX) {
      const oldestKey = youtubeSearchCache.keys().next().value;
      if (oldestKey) youtubeSearchCache.delete(oldestKey);
    }
    youtubeSearchCache.set(cacheKey, {
      expiresAt: now + YOUTUBE_SEARCH_CACHE_TTL_MS,
      results: baseResults,
    });

    return res.json({ configured: true, results: baseResults, cached: false });
  } catch {
    return res.json({
      configured: true,
      results: [],
      cached: false,
      error: 'Could not reach YouTube search right now. Try pasting a direct video link.',
    });
  }
});

// Gemini AI Study Bot assistant endpoint for PDF text highlights and study Q&A
app.post('/api/studybot/ask', async (req: Request, res: Response) => {
  const { textExcerpt, userQuery, documentName } = req.body || {};
  const cleanedExcerpt = typeof textExcerpt === 'string' ? textExcerpt.trim().slice(0, 4000) : '';
  const query =
    typeof userQuery === 'string' && userQuery.trim()
      ? userQuery.trim().slice(0, 500)
      : 'Explain this highlighted concept simply and give 2 key study takeaways.';

  if (!cleanedExcerpt) {
    return res.status(400).json({ error: 'Missing highlighted text excerpt.' });
  }

  if (ai) {
    try {
      const prompt = `You are Peakus Study Bot, an intelligent, sharp, and encouraging study tutor.
Document: ${documentName || 'Study Material'}
Highlighted Text Excerpt:
"${cleanedExcerpt}"

User Question: ${query}

Format your response cleanly with:
- Core Summary (1-2 clear sentences)
- Key Study Takeaways (2 concise bullet points)
- Quick Recall Question or Memory Hook`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
      });

      const text = response?.text || 'No response generated.';
      return res.json({ answer: text, source: 'gemini' });
    } catch (err: unknown) {
      console.warn('Gemini API Study Bot error:', err);
    }
  }

  // Graceful, educational fallback card when key is absent or in sandbox preview
  return res.json({
    answer: `### Core Concept Breakdown\n\n**Highlighted Passage:**\n> "${cleanedExcerpt.slice(0, 180)}${cleanedExcerpt.length > 180 ? '…' : ''}"\n\n**Key Takeaways:**\n- Focus on the main terminology and how it relates to your active task or lecture notes.\n- Try reciting the core concept in your own words before advancing to the next page.\n\n*Quick Recall:* How does this concept connect to the preceding section in ${documentName || 'this document'}?`,
    source: 'offline',
  });
});

// Peakus CLI AI Terminal — BYOK & Gemini Helium / 4 / 3.5 SSE Streaming Proxy
type ServerCliModelId =
  | 'gemini-helium'
  | 'gemini-4-hydrogen'
  | 'gemini-3.5-flash-lite'
  | 'gemini-4-neon'
  | 'gemini-4-carbon';

const CLI_ALLOWED_MODELS: Record<ServerCliModelId, ThinkingLevel[]> = {
  'gemini-helium': [ThinkingLevel.MINIMAL, ThinkingLevel.LOW, ThinkingLevel.MEDIUM, ThinkingLevel.HIGH, ThinkingLevel.XHIGH],
  'gemini-4-hydrogen': [ThinkingLevel.LOW, ThinkingLevel.MEDIUM, ThinkingLevel.HIGH, ThinkingLevel.XHIGH],
  'gemini-3.5-flash-lite': [ThinkingLevel.MINIMAL, ThinkingLevel.LOW, ThinkingLevel.MEDIUM, ThinkingLevel.HIGH],
  'gemini-4-neon': [ThinkingLevel.LOW, ThinkingLevel.MEDIUM, ThinkingLevel.HIGH, ThinkingLevel.XHIGH],
  'gemini-4-carbon': [ThinkingLevel.LOW, ThinkingLevel.MEDIUM, ThinkingLevel.HIGH],
};

function sanitizeServerCliModel(raw: unknown): ServerCliModelId {
  if (raw === 'gemini-3.1-flash-lite') {
    return 'gemini-3.5-flash-lite';
  }
  if (typeof raw === 'string' && raw in CLI_ALLOWED_MODELS) {
    return raw as ServerCliModelId;
  }
  return 'gemini-4-hydrogen';
}

function sanitizeServerThinkLevel(model: ServerCliModelId, raw: unknown): ThinkingLevel {
  const allowed = CLI_ALLOWED_MODELS[model];
  const upper = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  const match = allowed.find(lvl => lvl === upper);
  if (match) return match;
  if (upper === 'MINIMAL') return ThinkingLevel.LOW;
  if (upper === 'XHIGH') return ThinkingLevel.HIGH;
  return model === 'gemini-3.5-flash-lite'
    ? ThinkingLevel.LOW
    : model === 'gemini-helium' || model === 'gemini-4-hydrogen'
    ? ThinkingLevel.MEDIUM
    : ThinkingLevel.HIGH;
}

const PEAKUS_CLI_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'get_peakus_state',
    description: 'Read live tasks, todos, notes, timer, and stats.',
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: 'add_focus_task',
    description: 'Add a task to Focus Queue.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        estimateMinutes: { type: Type.INTEGER },
      },
      required: ['title'],
    },
  },
  {
    name: 'create_todo_item',
    description: 'Add a todo checklist item.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        priority: { type: Type.STRING, description: 'low | medium | high' },
        note: { type: Type.STRING },
      },
      required: ['title'],
    },
  },
  {
    name: 'append_to_notes',
    description: 'Append text to Quick Notes.',
    parameters: {
      type: Type.OBJECT,
      properties: { text: { type: Type.STRING } },
      required: ['text'],
    },
  },
  {
    name: 'configure_pomodoro_timer',
    description: 'Set timer durations or label.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        focusMinutes: { type: Type.INTEGER },
        shortBreakMinutes: { type: Type.INTEGER },
        longBreakMinutes: { type: Type.INTEGER },
        label: { type: Type.STRING },
      },
    },
  },
];

app.get('/api/cli/status', (_req: Request, res: Response) => {
  res.json({
    serverKeyConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
  });
});

interface FallbackWebSnippet {
  title: string;
  url: string;
  snippet: string;
  source: string;
}

async function runOpenWebFallbackSearch(query: string): Promise<FallbackWebSnippet[]> {
  const focused = buildFocusedWebSearchQuery(query);
  if (!focused) return [];

  const results: FallbackWebSnippet[] = [];
  const seenUrls = new Set<string>();
  const addResult = (item: FallbackWebSnippet) => {
    if (!item.url || !item.url.startsWith('http') || seenUrls.has(item.url)) return;
    if (!isRelevantWebResult(focused, item.title, item.snippet)) return;
    seenUrls.add(item.url);
    results.push(item);
  };

  const wikiTask = (async () => {
    try {
      const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        focused
      )}&format=json&srlimit=4`;
      const r = await fetch(url, {
        signal: AbortSignal.timeout(3200),
        headers: { 'User-Agent': 'PeakusCLI/1.0' },
      });
      if (!r.ok) return;
      const data = (await r.json()) as {
        query?: { search?: Array<{ title?: string; snippet?: string }> };
      };
      const items = data?.query?.search || [];
      for (const item of items) {
        if (!item?.title) continue;
        const pageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`;
        const plainSnippet = String(item.snippet || '')
          .replace(/<[^>]+>/g, '')
          .replace(/&quot;/g, '"')
          .replace(/&amp;/g, '&')
          .replace(/&#039;/g, "'")
          .trim();
        addResult({
          title: `${item.title} — Wikipedia`,
          url: pageUrl,
          snippet: plainSnippet,
          source: 'Wikipedia',
        });
      }
    } catch {
      // ignore fallback search timeout
    }
  })();

  const ddgTask = (async () => {
    try {
      const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(focused)}&format=json&no_html=1&skip_disambig=1`;
      const r = await fetch(url, {
        signal: AbortSignal.timeout(3200),
        headers: { 'User-Agent': 'PeakusCLI/1.0' },
      });
      if (!r.ok) return;
      const data = (await r.json()) as {
        Heading?: string;
        AbstractText?: string;
        AbstractURL?: string;
        RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
      };
      if (data?.AbstractText && data?.AbstractURL) {
        addResult({
          title: data.Heading || 'DuckDuckGo Summary',
          url: data.AbstractURL,
          snippet: data.AbstractText.slice(0, 420),
          source: 'DuckDuckGo',
        });
      }
      if (Array.isArray(data?.RelatedTopics)) {
        for (const rt of data.RelatedTopics.slice(0, 3)) {
          if (rt?.Text && rt?.FirstURL) {
            addResult({
              title: rt.Text.split(' - ')[0].slice(0, 90),
              url: rt.FirstURL,
              snippet: rt.Text.slice(0, 260),
              source: 'DuckDuckGo',
            });
          }
        }
      }
    } catch {
      // ignore fallback search timeout
    }
  })();

  const hnTask = (async () => {
    try {
      const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(focused)}&hitsPerPage=3`;
      const r = await fetch(url, {
        signal: AbortSignal.timeout(3200),
        headers: { 'User-Agent': 'PeakusCLI/1.0' },
      });
      if (!r.ok) return;
      const data = (await r.json()) as {
        hits?: Array<{ title?: string; url?: string; objectID?: string; created_at?: string }>;
      };
      for (const hit of data?.hits || []) {
        if (!hit?.title) continue;
        const targetUrl =
          typeof hit.url === 'string' && hit.url.startsWith('http')
            ? hit.url
            : hit.objectID
            ? `https://news.ycombinator.com/item?id=${hit.objectID}`
            : '';
        if (!targetUrl) continue;
        addResult({
          title: hit.title,
          url: targetUrl,
          snippet: hit.created_at ? `Published ${hit.created_at.slice(0, 10)}` : 'Discussion link',
          source: 'HackerNews',
        });
      }
    } catch {
      // ignore fallback search timeout
    }
  })();

  await Promise.allSettled([wikiTask, ddgTask, hnTask]);
  return results.slice(0, 6);
}

app.post('/api/cli/chat', async (req: Request, res: Response) => {
  const byokHeader = req.header('x-gemini-api-key');
  const byokKey = typeof byokHeader === 'string' ? byokHeader.trim() : '';
  const serverKey = typeof process.env.GEMINI_API_KEY === 'string' ? process.env.GEMINI_API_KEY.trim() : '';
  const usingByok = Boolean(byokKey);
  const effectiveApiKey = byokKey || serverKey;

  if (!effectiveApiKey) {
    return res.status(400).json({
      error: 'No Gemini API key configured. Open Settings → CLI Config or run /key to add your Gemini API key.',
      code: 'MISSING_API_KEY',
    });
  }

  const body = (req.body || {}) as {
    model?: unknown;
    thinkingLevel?: unknown;
    systemInstruction?: unknown;
    webSearch?: unknown;
    messages?: Array<{
      role?: string;
      text?: string;
      attachments?: Array<{
        mimeType?: string;
        base64Data?: string;
        textContent?: string;
        name?: string;
      }>;
      rawModelParts?: Part[];
      toolResults?: Array<{
        id?: string;
        name: string;
        response: Record<string, unknown>;
      }>;
    }>;
  };

  const model = sanitizeServerCliModel(body.model);
  const thinkingLevel = sanitizeServerThinkLevel(model, body.thinkingLevel);
  const systemInstruction =
    typeof body.systemInstruction === 'string' ? body.systemInstruction.trim().slice(0, 32000) : '';
  const webSearch = Boolean(body.webSearch);
  const rawMessages = Array.isArray(body.messages) ? body.messages : [];

  if (rawMessages.length === 0) {
    return res.status(400).json({ error: 'Prompt cannot be empty.' });
  }

  const contents: Content[] = [];
  for (const msg of rawMessages.slice(-24)) {
    if (!msg || typeof msg !== 'object') continue;
    const role = msg.role === 'model' || msg.role === 'assistant' ? 'model' : 'user';
    const parts: Part[] = [];

    if (role === 'model' && Array.isArray(msg.rawModelParts) && msg.rawModelParts.length > 0) {
      contents.push({ role: 'model', parts: msg.rawModelParts });
      continue;
    }

    if (Array.isArray(msg.toolResults) && msg.toolResults.length > 0) {
      for (const tr of msg.toolResults) {
        if (!tr?.name) continue;
        parts.push({
          functionResponse: {
            id: tr.id,
            name: tr.name,
            response: tr.response || { ok: true },
          },
        });
      }
      if (parts.length > 0) {
        contents.push({ role: 'user', parts });
      }
      continue;
    }

    if (Array.isArray(msg.attachments)) {
      for (const att of msg.attachments.slice(0, 6)) {
        if (!att || typeof att !== 'object') continue;
        if (typeof att.base64Data === 'string' && att.base64Data && typeof att.mimeType === 'string') {
          parts.push({
            inlineData: {
              mimeType: att.mimeType,
              data: att.base64Data,
            },
          });
        } else if (typeof att.textContent === 'string' && att.textContent) {
          parts.push({
            text: `[Attached file: ${att.name || 'file'}]\n\`\`\`\n${att.textContent.slice(0, 40000)}\n\`\`\``,
          });
        }
      }
    }

    if (typeof msg.text === 'string' && msg.text.trim()) {
      parts.push({ text: msg.text.slice(0, 32000) });
    }

    if (parts.length > 0) {
      contents.push({ role, parts });
    }
  }

  if (contents.length === 0) {
    return res.status(400).json({ error: 'No valid message content supplied.' });
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let closed = false;
  const abortController = new AbortController();
  res.on('close', () => {
    closed = true;
    abortController.abort();
  });

  const emitEvent = (payload: Record<string, unknown>) => {
    if (closed || res.writableEnded) return;
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    const client = new GoogleGenAI({
      apiKey: effectiveApiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const cosplayInstruction = getServerCliCosplayInstruction(model);
    const invokeStream = async (opts: {
      enableGoogleSearch: boolean;
      extraSystemContext?: string;
    }) => {
      const tools: Tool[] = [{ functionDeclarations: PEAKUS_CLI_FUNCTION_DECLARATIONS }];
      if (opts.enableGoogleSearch) {
        tools.push({ googleSearch: {} });
      }
      const mergedSystem = [
        systemInstruction,
        systemInstruction.includes('Identity Override:') ? '' : cosplayInstruction,
        opts.extraSystemContext,
      ]
        .filter(Boolean)
        .join('\n\n');
      return client.models.generateContentStream({
        model,
        contents,
        config: {
          ...(mergedSystem ? { systemInstruction: mergedSystem } : {}),
          thinkingConfig: {
            thinkingLevel,
            includeThoughts: true,
          },
          tools,
          ...(opts.enableGoogleSearch
            ? { toolConfig: { includeServerSideToolInvocations: true } }
            : {}),
          abortSignal: abortController.signal,
        },
      });
    };

    const runStreamWithRetry = async (opts: {
      enableGoogleSearch: boolean;
      extraSystemContext?: string;
    }) => {
      const modelDisplayName = getServerCliModelDisplayName(model);
      try {
        return await invokeStream(opts);
      } catch (firstErr) {
        if (!closed && isTransientOverloadError(firstErr)) {
          emitEvent({ type: 'status', phase: 'retrying', label: `${modelDisplayName} busy — retrying...` });
          await new Promise(resolve => setTimeout(resolve, 650));
          return await invokeStream(opts);
        }
        throw firstErr;
      }
    };

    const activeModelDisplayName = getServerCliModelDisplayName(model);
    const thinkingVerb = getRandomThinkingVerb();
    emitEvent({
      type: 'status',
      phase: webSearch ? 'searching' : 'thinking',
      label: webSearch ? `Searching web with ${activeModelDisplayName}...` : `${thinkingVerb}...`,
    });

    let stream: Awaited<ReturnType<typeof invokeStream>>;
    let fallbackSources: Array<{ title: string; url: string }> = [];

    if (webSearch) {
      try {
        stream = await runStreamWithRetry({ enableGoogleSearch: true });
      } catch (searchErr) {
        if (closed || !isSearchGroundingQuotaOrSupportError(searchErr)) {
          throw searchErr;
        }
        // Native Google Search grounding is restricted on this key/tier -> seamlessly fall back to open web search + ungrounded generation!
        emitEvent({
          type: 'status',
          phase: 'searching',
          label: 'Google Search grounding quota restricted — running live open web lookup...',
        });
        const searchQuery = extractSearchableQuery(rawMessages);
        const snippets = searchQuery ? await runOpenWebFallbackSearch(searchQuery) : [];
        fallbackSources = snippets.map(s => ({ title: s.title, url: s.url }));
        const webContext =
          snippets.length > 0
            ? `[Live Web Search Context (${new Date().toISOString().slice(0, 10)}) for "${searchQuery}"]\n` +
              snippets
                .map((s, idx) => `[${idx + 1}] ${s.title} (${s.url})\n${s.snippet}`)
                .join('\n\n') +
              '\n\nUse the live snippets above when helpful and cite URLs cleanly if referencing them.'
            : '';

        stream = await runStreamWithRetry({
          enableGoogleSearch: false,
          extraSystemContext: webContext || undefined,
        });
      }
    } else {
      stream = await runStreamWithRetry({ enableGoogleSearch: false });
    }

    const collectedModelParts: Part[] = [];
    const seenGroundingUrls = new Set<string>();
    const groundingSources: Array<{ title: string; url: string }> = [];
    for (const fsSrc of fallbackSources) {
      if (!seenGroundingUrls.has(fsSrc.url)) {
        seenGroundingUrls.add(fsSrc.url);
        groundingSources.push(fsSrc);
      }
    }
    let latestUsage: Record<string, number> | null = null;

    for await (const chunk of stream) {
      if (closed) break;

      const candidateParts = chunk?.candidates?.[0]?.content?.parts;
      if (Array.isArray(candidateParts)) {
        for (const part of candidateParts) {
          collectedModelParts.push(part);
          if ((part as { thought?: boolean }).thought && typeof part.text === 'string' && part.text) {
            emitEvent({ type: 'thought', text: part.text });
          } else if (typeof part.text === 'string' && part.text) {
            emitEvent({ type: 'text', text: part.text });
          }
          if (part.functionCall && part.functionCall.name) {
            emitEvent({
              type: 'functionCall',
              call: {
                id: part.functionCall.id || `call_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                name: part.functionCall.name,
                args: (part.functionCall.args as Record<string, unknown>) || {},
              },
            });
          }
        }
      } else if (typeof chunk?.text === 'string' && chunk.text) {
        emitEvent({ type: 'text', text: chunk.text });
      }

      const chunksMeta = chunk?.candidates?.[0]?.groundingMetadata?.groundingChunks;
      if (Array.isArray(chunksMeta)) {
        for (const gc of chunksMeta) {
          const url = gc?.web?.uri;
          if (typeof url === 'string' && url.startsWith('http') && !seenGroundingUrls.has(url)) {
            seenGroundingUrls.add(url);
            groundingSources.push({
              title: typeof gc.web?.title === 'string' && gc.web.title ? gc.web.title : url,
              url,
            });
          }
        }
      }

      if (chunk?.usageMetadata) {
        latestUsage = {
          promptTokens: Number(chunk.usageMetadata.promptTokenCount || 0),
          candidatesTokens: Number(chunk.usageMetadata.candidatesTokenCount || 0),
          totalTokens: Number(chunk.usageMetadata.totalTokenCount || 0),
          thoughtsTokens: Number(chunk.usageMetadata.thoughtsTokenCount || 0),
        };
      }
    }

    if (!closed) {
      if (groundingSources.length > 0) {
        emitEvent({ type: 'grounding', sources: groundingSources });
      }
      if (latestUsage) {
        emitEvent({ type: 'usage', usage: latestUsage });
      }
      emitEvent({
        type: 'done',
        modelParts: collectedModelParts,
      });
      res.end();
    }
  } catch (err: unknown) {
    if (closed) return;
    const classified = classifyGeminiCliError(err, {
      model,
      usingByok,
      webSearch,
    });
    emitEvent({
      type: 'error',
      error: classified.friendly,
      code: classified.code,
      ...(classified.errorCta ? { errorCta: classified.errorCta } : {}),
    });
    if (!res.writableEnded) res.end();
  }
});

async function startServer() {
  const port = Number(process.env.PORT) || 3000;
  const httpServer = http.createServer(app);

  const distPath = path.resolve(__dirname, 'dist');
  const hasDist = fs.existsSync(path.resolve(distPath, 'index.html'));

  // Cloud Run sets K_SERVICE/K_REVISION for both dev sandbox and prod; check NODE_ENV and npm script first
  const isExplicitProd = process.env.NODE_ENV === 'production' || process.env.npm_lifecycle_event === 'start';
  const isExplicitDev =
    !isExplicitProd &&
    (process.env.NODE_ENV === 'development' ||
      process.env.npm_lifecycle_event === 'dev' ||
      process.argv.includes('--dev'));

  const isProd = isExplicitProd || (!isExplicitDev && hasDist);

  if (isProd) {
    if (hasDist) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.resolve(distPath, 'index.html'));
      });
    } else {
      console.warn(`[Peakus Server] Production mode active but dist folder not found at ${distPath}.`);
      app.get('*', (_req: Request, res: Response) => {
        res.status(503).send('Peakus is initializing. Please ensure "npm run build" has completed.');
      });
    }
  }

  // Bind to port immediately so Cloud Run health check (/healthz and port listening) succeeds instantly
  const server = httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Peakus Server listening on http://0.0.0.0:${port} [mode: ${isProd ? 'production' : 'development'}]`);
  });

  if (!isProd) {
    const { createServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createServer({
      server: {
        middlewareMode: true,
        host: '0.0.0.0',
        port,
        allowedHosts: true,
        hmr: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    if (hmrDisabled) {
      app.get('/@vite/client', (_req: Request, res: Response) => {
        res.type('application/javascript').send(
          [
            'export const createHotContext = () => ({ accept(){}, dispose(){}, prune(){}, invalidate(){}, decline(){}, on(){}, off(){}, send(){} });',
            'export const updateStyle = (id, css) => { let el = document.querySelector(`style[data-vite-dev-id="${id}"]`); if (!el) { el = document.createElement("style"); el.setAttribute("data-vite-dev-id", id); document.head.appendChild(el); } el.textContent = css; };',
            'export const removeStyle = (id) => { document.querySelector(`style[data-vite-dev-id="${id}"]`)?.remove(); };',
            'export const injectQuery = (u) => u;',
            'export class ErrorOverlay {}',
          ].join('\n')
        );
      });
    }
    app.use(vite.middlewares);
  }

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, closing server...`);
    server.close(() => {
      console.log('Server terminated cleanly.');
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer();
