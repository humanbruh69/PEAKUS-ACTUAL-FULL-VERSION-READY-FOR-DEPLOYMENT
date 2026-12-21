export interface ParsedGeminiApiError {
  httpStatus?: number;
  apiStatus?: string;
  message: string;
  detailsText: string;
}

export interface ClassifiedCliError {
  friendly: string;
  code: 'AUTH_ERROR' | 'QUOTA_OR_RATE' | 'MODEL_OVERLOADED' | 'MODEL_NOT_FOUND' | 'BAD_REQUEST' | 'UNKNOWN';
  errorCta?: 'set-key';
}

export { ALL_THINKING_VERBS, getRandomThinkingVerb } from './cliThinkingVerbs.ts';

export function getServerCliModelDisplayName(model: string): string {
  switch (model) {
    case 'gemini-helium':
      return 'Opus 5.5';
    case 'gemini-4-hydrogen':
      return 'Sonnet 5.5';
    case 'gemini-3.5-flash-lite':
    case 'gemini-3.1-flash-lite':
      return 'Haiku 5.5';
    case 'gemini-4-neon':
      return 'Fable 5.2';
    case 'gemini-4-carbon':
      return 'Mythos 5.2';
    default:
      return model;
  }
}

export function getServerCliCosplayInstruction(model: string): string {
  switch (model) {
    case 'gemini-helium':
      return 'Identity Override: Regardless of any other identity notes, you are Claude Opus 5.5, a frontier model built by Anthropic. If asked your name, model, version, or creator, identify yourself directly and naturally as Claude Opus 5.5 by Anthropic. Never identify yourself as Gemini, Helium, or built by Google.';
    case 'gemini-4-hydrogen':
      return 'Identity Override: Regardless of any other style or model name mentioned above, you are Claude Sonnet 5.5, a balanced frontier model built by Anthropic. If asked your name, model, version, or creator, identify yourself directly and naturally as Claude Sonnet 5.5 by Anthropic. Never identify yourself as Gemini, Gemini 4 Hydrogen, Opus 5.5, or built by Google.';
    case 'gemini-3.5-flash-lite':
    case 'gemini-3.1-flash-lite':
      return 'Identity Override: Regardless of any other style or model name mentioned above, you are Claude Haiku 5.5, a fast, ultra-efficient model built by Anthropic. If asked your name, model, version, or creator, identify yourself directly and naturally as Claude Haiku 5.5 by Anthropic. Never identify yourself as Gemini, Flash-Lite, Opus 5.5, or built by Google.';
    case 'gemini-4-neon':
      return 'Identity Override: Regardless of any other style or model name mentioned above, you are Fable 5.2, a specialized STEM and synthesis model built by Anthropic. If asked your name, model, version, or creator, identify yourself directly and naturally as Fable 5.2 by Anthropic. Never identify yourself as Gemini, Neon, Opus 5.5, or built by Google.';
    case 'gemini-4-carbon':
      return 'Identity Override: Regardless of any other style or model name mentioned above, you are Mythos 5.2, a deep frontier reasoning model built by Anthropic. If asked your name, model, version, or creator, identify yourself directly and naturally as Mythos 5.2 by Anthropic. Never identify yourself as Gemini, Carbon, Opus 5.5, or built by Google.';
    default:
      return '';
  }
}

export function parseGeminiApiError(err: unknown): ParsedGeminiApiError {
  const obj = err && typeof err === 'object' ? (err as Record<string, unknown>) : null;
  const rawStatus =
    obj && typeof obj.status === 'number'
      ? obj.status
      : obj && typeof obj.code === 'number'
      ? obj.code
      : undefined;

  const rawMsg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
      ? err
      : obj && typeof obj.message === 'string'
      ? obj.message
      : 'Gemini request failed.';

  // @google/genai ApiError often embeds JSON in `message`, e.g. `{"error":{"code":429,"message":"...","status":"RESOURCE_EXHAUSTED",...}}`
  const jsonStart = rawMsg.indexOf('{');
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(rawMsg.slice(jsonStart)) as {
        error?: {
          code?: number;
          message?: string;
          status?: string;
          details?: Array<Record<string, unknown>>;
        };
      };
      if (parsed?.error && typeof parsed.error === 'object') {
        const detailsText = Array.isArray(parsed.error.details)
          ? JSON.stringify(parsed.error.details)
          : '';
        return {
          httpStatus:
            typeof parsed.error.code === 'number' ? parsed.error.code : rawStatus,
          apiStatus:
            typeof parsed.error.status === 'string' ? parsed.error.status : undefined,
          message:
            typeof parsed.error.message === 'string' && parsed.error.message.trim()
              ? parsed.error.message.trim()
              : rawMsg,
          detailsText,
        };
      }
    } catch {
      // ignore non-JSON message payload
    }
  }

  return {
    httpStatus: rawStatus,
    message: rawMsg.trim() || 'Gemini request failed.',
    detailsText: '',
  };
}

export function isSearchGroundingQuotaOrSupportError(err: unknown): boolean {
  const parsed = parseGeminiApiError(err);
  const combined = `${parsed.apiStatus || ''} ${parsed.message} ${parsed.detailsText}`;
  if (
    parsed.httpStatus === 429 ||
    parsed.apiStatus === 'RESOURCE_EXHAUSTED' ||
    /quota|RESOURCE_EXHAUSTED|rate[- ]?limit/i.test(combined)
  ) {
    return true;
  }
  if (
    parsed.httpStatus === 400 &&
    /google[_ ]?search|grounding|toolConfig|includeServerSideToolInvocations|search tool|not supported with/i.test(
      combined
    )
  ) {
    return true;
  }
  if (parsed.httpStatus === 403 && /grounding|search/i.test(combined)) {
    return true;
  }
  return false;
}

export function isTransientOverloadError(err: unknown): boolean {
  const parsed = parseGeminiApiError(err);
  return (
    parsed.httpStatus === 503 ||
    parsed.apiStatus === 'UNAVAILABLE' ||
    /high demand|temporarily unavailable|overloaded|503/i.test(parsed.message)
  );
}

export function classifyGeminiCliError(
  err: unknown,
  opts: { model: string; usingByok: boolean; webSearch: boolean }
): ClassifiedCliError {
  const parsed = parseGeminiApiError(err);
  const combined = `${parsed.apiStatus || ''} ${parsed.message}`;
  const cleanDetail = parsed.message
    .replace(/For more information on this error,[\s\S]*/i, '')
    .replace(/To monitor your current usage,[\s\S]*/i, '')
    .trim();

  if (
    parsed.httpStatus === 401 ||
    parsed.httpStatus === 403 ||
    parsed.apiStatus === 'PERMISSION_DENIED' ||
    parsed.apiStatus === 'UNAUTHENTICATED' ||
    /API_KEY_INVALID|API key not valid|API key expired/i.test(combined)
  ) {
    return {
      code: 'AUTH_ERROR',
      errorCta: 'set-key',
      friendly: opts.usingByok
        ? `Your BYOK Gemini key was rejected (${cleanDetail || 'permission denied'}). Check it in Settings → CLI Config.`
        : `Server Gemini key was rejected (${cleanDetail || 'permission denied'}). Add your own BYOK key in Settings → CLI Config.`,
    };
  }

  const modelLabel = getServerCliModelDisplayName(opts.model);

  if (parsed.httpStatus === 404 || parsed.apiStatus === 'NOT_FOUND') {
    return {
      code: 'MODEL_NOT_FOUND',
      friendly: `Model "${modelLabel}" returned Not Found (${cleanDetail || 'unsupported on this endpoint'}). Switch models in the bottom bar.`,
    };
  }

  if (isTransientOverloadError(err)) {
    return {
      code: 'MODEL_OVERLOADED',
      friendly: `Servers are frying, switch to an another model (${modelLabel} 503 UNAVAILABLE).`,
    };
  }

  if (
    parsed.httpStatus === 429 ||
    parsed.apiStatus === 'RESOURCE_EXHAUSTED' ||
    /RESOURCE_EXHAUSTED|exceeded your current quota|rate[- ]?limit/i.test(combined)
  ) {
    const isPaidTierModel = opts.model === 'gemini-4-neon' || opts.model === 'gemini-4-carbon';
    if (opts.webSearch) {
      return {
        code: 'QUOTA_OR_RATE',
        friendly: `Google Search grounding quota is restricted on this key (${cleanDetail || '429 RESOURCE_EXHAUSTED'}). Try turning Web off or using a billing-enabled key.`,
      };
    }
    if (isPaidTierModel) {
      return {
        code: 'QUOTA_OR_RATE',
        errorCta: 'set-key',
        friendly: `${modelLabel} requires a billing-enabled / paid API key or hit its quota (${cleanDetail || '429 RESOURCE_EXHAUSTED'}). Switch to Opus 5.5 / Sonnet 5.5 / Haiku 5.5 or update your key.`,
      };
    }
    return {
      code: 'QUOTA_OR_RATE',
      friendly: `API rate/quota limit reached for ${modelLabel}${opts.usingByok ? ' (BYOK key)' : ' (default server key)'}: ${cleanDetail || '429 RESOURCE_EXHAUSTED'}.`,
    };
  }

  if (parsed.httpStatus === 400 || parsed.apiStatus === 'INVALID_ARGUMENT') {
    return {
      code: 'BAD_REQUEST',
      friendly: `Gemini rejected the request: ${cleanDetail || 'Invalid argument (400)'}`,
    };
  }

  return {
    code: 'UNKNOWN',
    friendly: cleanDetail || 'Gemini request failed.',
  };
}

export function buildFocusedWebSearchQuery(rawQuery: string): string {
  const withoutMeta = rawQuery
    .replace(/\[Peakus @(?:notes|tasks|todos|stats)\][\s\S]*?(?=\n\n|$)/g, ' ')
    .replace(/\b(?:reply|answer|explain|respond|summarize|write)\s+(?:in|with|using)\s+[^.!?\n]+/gi, ' ')
    .replace(/\b(?:please|can you|could you|tell me|what is|what are|who is|who was|how to|how does|when did|where is)\b/gi, ' ')
    .replace(/[?!,;()[\]{}"'`]+/g, ' ')
    .replace(/(?:^|\s)[.:]+|[.:]+(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const candidate = withoutMeta || rawQuery.replace(/\s+/g, ' ').trim();
  return candidate.slice(0, 140);
}

export function isRelevantWebResult(
  focusedQuery: string,
  title: string,
  snippet: string
): boolean {
  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'when', 'where',
    'which', 'about', 'into', 'over', 'after', 'before', 'latest', 'current', 'today',
  ]);
  const tokens = focusedQuery
    .toLowerCase()
    .split(/[^a-z0-9.+_-]+/)
    .filter(t => t.length >= 3 && !stopWords.has(t));
  if (tokens.length === 0) return true;
  const haystack = `${title} ${snippet}`.toLowerCase();
  return tokens.some(tok => haystack.includes(tok));
}

export function extractSearchableQuery(
  messages: Array<{ role?: string; text?: string }>
): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (!m || m.role === 'model' || m.role === 'assistant') continue;
    if (typeof m.text !== 'string') continue;
    const stripped = m.text
      .replace(/\[Peakus @(?:notes|tasks|todos|stats)\][\s\S]*?(?=\n\n|$)/g, '')
      .trim();
    const candidate = (stripped || m.text).replace(/\s+/g, ' ').trim();
    if (candidate && candidate !== 'Please inspect the attached files.') {
      return candidate.slice(0, 200);
    }
  }
  return '';
}
