import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLI_MODELS,
  CLI_SYSTEM_PRESETS,
  DEFAULT_CLI_SYSTEM_INSTRUCTION,
  LEGACY_DEFAULT_CLI_INSTRUCTION,
  MAX_CLI_SESSIONS,
  MAX_SAVED_CLI_INSTRUCTIONS,
  MAX_SAVED_CLI_KEYS,
  buildWorkspaceContextBlock,
  classifyUploadedFile,
  deleteSavedCliKey,
  deleteSavedInstruction,
  exportSessionToMarkdown,
  getMentionSuggestions,
  getSlashSuggestions,
  getSupportedThinkLevels,
  insertMentionToken,
  isPlausibleGeminiKey,
  maskGeminiKey,
  parseSlashCommand,
  parseTerminalBlocks,
  resolveModelAlias,
  sanitizeCliGlobalConfig,
  sanitizeCliWorkspaceState,
  sanitizeSavedCliKeys,
  sanitizeThinkLevel,
  selectSavedCliKey,
  selectSavedInstruction,
  upsertSavedCliKey,
  upsertSavedInstruction,
  createDefaultCliSession,
} from './cliEngine';
import {
  CLI_MASCOT_ERROR_TIMEOUT_MS,
  CLI_MASCOT_GIFS,
  CLI_MASCOT_LISTENING_TIMEOUT_MS,
  getAllMascotGifUrls,
  getMascotResetDelayMs,
} from './cliMascot';
import {
  buildFocusedWebSearchQuery,
  classifyGeminiCliError,
  extractSearchableQuery,
  getServerCliCosplayInstruction,
  getServerCliModelDisplayName,
  isRelevantWebResult,
  isSearchGroundingQuotaOrSupportError,
  isTransientOverloadError,
  parseGeminiApiError,
} from './cliServerHelpers';
import {
  buildFastfetchData,
  formatFastfetchPlainText,
  sanitizeCliHandle,
} from './cliFastfetch';
import { DEFAULTS } from './constants';

test('think level matrix allows MINIMAL on Helium/Flash-Lite and forbids XHIGH on Carbon/Flash-Lite', () => {
  assert.deepEqual(getSupportedThinkLevels('gemini-helium'), ['MINIMAL', 'LOW', 'MEDIUM', 'HIGH', 'XHIGH']);
  assert.deepEqual(getSupportedThinkLevels('gemini-4-hydrogen'), ['LOW', 'MEDIUM', 'HIGH', 'XHIGH']);
  assert.deepEqual(getSupportedThinkLevels('gemini-3.5-flash-lite'), ['MINIMAL', 'LOW', 'MEDIUM', 'HIGH']);
  assert.deepEqual(getSupportedThinkLevels('gemini-4-neon'), ['LOW', 'MEDIUM', 'HIGH', 'XHIGH']);
  assert.deepEqual(getSupportedThinkLevels('gemini-4-carbon'), ['LOW', 'MEDIUM', 'HIGH']);

  assert.equal(sanitizeThinkLevel('gemini-helium', 'MINIMAL'), 'MINIMAL');
  assert.equal(sanitizeThinkLevel('gemini-helium', 'minimal'), 'MINIMAL');
  assert.equal(sanitizeThinkLevel('gemini-helium', 'xhigh'), 'XHIGH');
  assert.equal(sanitizeThinkLevel('gemini-helium', 'nonsense'), 'MEDIUM');
  assert.equal(sanitizeThinkLevel('gemini-4-hydrogen', 'MINIMAL'), 'LOW');
  assert.equal(sanitizeThinkLevel('gemini-4-neon', 'MINIMAL'), 'LOW');
  assert.equal(sanitizeThinkLevel('gemini-4-carbon', 'MINIMAL'), 'LOW');
  assert.equal(sanitizeThinkLevel('gemini-4-carbon', 'XHIGH'), 'HIGH');
  assert.equal(sanitizeThinkLevel('gemini-3.5-flash-lite', 'XHIGH'), 'HIGH');
  assert.equal(sanitizeThinkLevel('gemini-3.5-flash-lite', 'minimal'), 'MINIMAL');
  assert.equal(sanitizeThinkLevel('gemini-4-hydrogen', 'xhigh'), 'XHIGH');
  assert.equal(sanitizeThinkLevel('gemini-4-hydrogen', 'nonsense'), 'MEDIUM');
  assert.equal(CLI_MODELS.length, 5);
});

test('model aliases and slash commands parse accurately', () => {
  assert.equal(resolveModelAlias('helium'), 'gemini-helium');
  assert.equal(resolveModelAlias('opus'), 'gemini-helium');
  assert.equal(resolveModelAlias('Opus 5.5'), 'gemini-helium');
  assert.equal(resolveModelAlias('hydrogen'), 'gemini-4-hydrogen');
  assert.equal(resolveModelAlias('sonnet'), 'gemini-4-hydrogen');
  assert.equal(resolveModelAlias('Sonnet 5.5'), 'gemini-4-hydrogen');
  assert.equal(resolveModelAlias('default'), 'gemini-4-hydrogen');
  assert.equal(resolveModelAlias('lite'), 'gemini-3.5-flash-lite');
  assert.equal(resolveModelAlias('flash'), 'gemini-3.5-flash-lite');
  assert.equal(resolveModelAlias('flash-lite'), 'gemini-3.5-flash-lite');
  assert.equal(resolveModelAlias('3.1-flash-lite'), 'gemini-3.5-flash-lite');
  assert.equal(resolveModelAlias('haiku'), 'gemini-3.5-flash-lite');
  assert.equal(resolveModelAlias('Haiku 5.5'), 'gemini-3.5-flash-lite');
  assert.equal(resolveModelAlias('neon'), 'gemini-4-neon');
  assert.equal(resolveModelAlias('fable5.2'), 'gemini-4-neon');
  assert.equal(resolveModelAlias('Fable 5.2'), 'gemini-4-neon');
  assert.equal(resolveModelAlias('carbon'), 'gemini-4-carbon');
  assert.equal(resolveModelAlias('mythos 5.2'), 'gemini-4-carbon');
  assert.equal(resolveModelAlias('unknown-model'), null);

  assert.deepEqual(parseSlashCommand('/model neon'), { command: '/model', args: 'neon' });
  assert.deepEqual(parseSlashCommand('  /KEY   AIzaTestKey123  '), { command: '/key', args: 'AIzaTestKey123' });
  assert.deepEqual(parseSlashCommand('/home'), { command: '/home', args: '' });
  assert.equal(parseSlashCommand('hello world'), null);

  const suggestions = getSlashSuggestions('/mo');
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].command, '/model');

  const homeSuggestions = getSlashSuggestions('/ho');
  assert.equal(homeSuggestions.length, 1);
  assert.equal(homeSuggestions[0].command, '/home');
});

test('@ context mentions autocomplete and inject live workspace data cleanly', () => {
  assert.equal(getMentionSuggestions('summarize @no').length, 1);
  assert.equal(getMentionSuggestions('summarize @no')[0].tag, '@notes');
  assert.equal(insertMentionToken('review @ta', '@tasks'), 'review @tasks ');

  const { contextPrefix, attachedMentions } = buildWorkspaceContextBlock(
    'Compare @tasks with @stats and @notes',
    {
      notes: 'Binary search invariant: lo <= hi',
      tasks: [
        {
          id: 't1',
          title: 'Solve LeetCode Trees',
          done: false,
          createdAt: 1,
          updatedAt: 1,
          estimate: 45,
          subtasks: [],
        },
      ],
      todos: [],
      todayFocusMs: 90 * 60000,
      streakCount: 7,
      timerSettings: DEFAULTS.timer,
    }
  );

  assert.deepEqual(attachedMentions, ['@notes', '@tasks', '@stats']);
  assert.match(contextPrefix, /Binary search invariant/);
  assert.match(contextPrefix, /Solve LeetCode Trees \(~45m\)/);
  assert.match(contextPrefix, /Today focus: 90 min \| Daily streak: 7 days/);
});

test('key masking, validation, markdown block parsing, and session sanitization behave safely', () => {
  assert.equal(maskGeminiKey(''), 'not set');
  assert.equal(maskGeminiKey('AIzaSyABCDEFG1234567890WXYZ'), 'AIzaSy••••WXYZ');
  assert.equal(isPlausibleGeminiKey('AIzaSyABCDEFG1234567890WXYZ'), true);
  assert.equal(isPlausibleGeminiKey('short'), false);
  assert.equal(isPlausibleGeminiKey('AIza space in key 123456'), false);

  const blocks = parseTerminalBlocks('Here is code:\n```ts\nconst x = 1;\n```\nDone!');
  assert.equal(blocks.length, 3);
  assert.deepEqual(blocks[1], { type: 'code', language: 'ts', content: 'const x = 1;' });

  const sanitized = sanitizeCliWorkspaceState({
    sessions: [
      {
        id: 's1',
        title: 'Debug',
        modelId: 'gemini-4-carbon',
        thinkLevel: 'XHIGH', // invalid on carbon -> clamps to HIGH
        systemPresetId: 'code_reviewer',
        customSystemPrompt: 'Be strict.',
        webSearchEnabled: true,
        messages: [{ role: 'user', text: 'check this', createdAt: 10 }],
      },
    ],
    activeSessionId: 'missing-id',
  });

  assert.equal(sanitized.sessions[0].thinkLevel, 'HIGH');
  assert.equal(sanitized.activeSessionId, 's1');

  assert.equal(classifyUploadedFile({ name: 'diagram.png', type: 'image/png', size: 120 }), 'image');
  assert.equal(classifyUploadedFile({ name: 'notes.pdf', type: 'application/pdf', size: 120 }), 'pdf');
  assert.equal(classifyUploadedFile({ name: 'app.tsx', type: '', size: 120 }), 'text');

  const sample = createDefaultCliSession(1);
  sample.messages.push({ id: 'm1', role: 'user', text: 'ping', createdAt: 1 });
  sample.messages.push({ id: 'm2', role: 'assistant', text: 'pong', modelId: 'gemini-4-hydrogen', createdAt: 2 });
  assert.match(exportSessionToMarkdown(sample), /# Peakus CLI Transcript/);
  assert.match(exportSessionToMarkdown(sample), /pong/);

  const migratedCfg = sanitizeCliGlobalConfig({ systemPresetId: 'claude_code' });
  assert.equal(migratedCfg.systemPresetId, 'concise');
  assert.match(migratedCfg.customSystemPrompt, /first-principles thinking partner/i);
  assert.match(migratedCfg.customSystemPrompt, /Claude Opus 5\.5 style/);

  const defaultCfg = sanitizeCliGlobalConfig(null);
  assert.equal(defaultCfg.systemPresetId, 'concise');
  assert.match(defaultCfg.customSystemPrompt, /Answer First:/);
  assert.equal(CLI_SYSTEM_PRESETS[0].prompt, defaultCfg.customSystemPrompt);

  const upgradedLegacyCfg = sanitizeCliGlobalConfig({
    systemPresetId: 'concise',
    customSystemPrompt: LEGACY_DEFAULT_CLI_INSTRUCTION,
  });
  assert.equal(upgradedLegacyCfg.customSystemPrompt, DEFAULT_CLI_SYSTEM_INSTRUCTION);

  const preservedCustomCfg = sanitizeCliGlobalConfig({
    systemPresetId: 'custom',
    customSystemPrompt: 'My personal prompt',
  });
  assert.equal(preservedCustomCfg.customSystemPrompt, 'My personal prompt');

  assert.equal(getServerCliModelDisplayName('gemini-helium'), 'Opus 5.5');
  assert.equal(getServerCliModelDisplayName('gemini-4-hydrogen'), 'Sonnet 5.5');
  assert.equal(getServerCliModelDisplayName('gemini-3.5-flash-lite'), 'Haiku 5.5');
  assert.equal(getServerCliModelDisplayName('gemini-3.1-flash-lite'), 'Haiku 5.5');
  assert.equal(getServerCliModelDisplayName('gemini-4-neon'), 'Fable 5.2');
  assert.equal(getServerCliModelDisplayName('gemini-4-carbon'), 'Mythos 5.2');

  assert.match(getServerCliCosplayInstruction('gemini-helium'), /Claude Opus 5\.5.*Anthropic/);
  assert.match(getServerCliCosplayInstruction('gemini-4-hydrogen'), /Claude Sonnet 5\.5.*Anthropic/);
  assert.match(getServerCliCosplayInstruction('gemini-3.5-flash-lite'), /Claude Haiku 5\.5.*Anthropic/);
  assert.match(getServerCliCosplayInstruction('gemini-4-neon'), /Fable 5\.2.*Anthropic/);
  assert.match(getServerCliCosplayInstruction('gemini-4-carbon'), /Mythos 5\.2.*Anthropic/);
  assert.match(getServerCliCosplayInstruction('gemini-helium'), /Never identify yourself as Gemini/);
  assert.match(getServerCliCosplayInstruction('gemini-4-hydrogen'), /Never identify yourself as Gemini/);
});

test('Gemini CLI server helpers parse structured errors, detect grounding fallback, and classify accurately', () => {
  const err429 = new Error(
    JSON.stringify({
      error: {
        code: 429,
        message: 'You exceeded your current quota, please check your plan and billing details.',
        status: 'RESOURCE_EXHAUSTED',
      },
    })
  );
  const parsed429 = parseGeminiApiError(err429);
  assert.equal(parsed429.httpStatus, 429);
  assert.equal(parsed429.apiStatus, 'RESOURCE_EXHAUSTED');
  assert.equal(isSearchGroundingQuotaOrSupportError(err429), true);
  assert.equal(isTransientOverloadError(err429), false);

  const classifiedWeb429 = classifyGeminiCliError(err429, {
    model: 'gemini-3.5-flash-lite',
    usingByok: true,
    webSearch: true,
  });
  assert.equal(classifiedWeb429.code, 'QUOTA_OR_RATE');
  assert.match(classifiedWeb429.friendly, /Google Search grounding/i);

  const err503 = new Error(
    JSON.stringify({
      error: {
        code: 503,
        message: 'This model is currently experiencing high demand.',
        status: 'UNAVAILABLE',
      },
    })
  );
  assert.equal(isTransientOverloadError(err503), true);
  assert.equal(isSearchGroundingQuotaOrSupportError(err503), false);
  const classified503 = classifyGeminiCliError(err503, {
    model: 'gemini-4-hydrogen',
    usingByok: false,
    webSearch: false,
  });
  assert.equal(classified503.code, 'MODEL_OVERLOADED');
  assert.match(classified503.friendly, /503 UNAVAILABLE/);
  assert.match(classified503.friendly, /servers are frying, switch to an another model/i);

  const err403 = new Error(
    JSON.stringify({ error: { code: 403, message: 'API key not valid.', status: 'PERMISSION_DENIED' } })
  );
  const classified403 = classifyGeminiCliError(err403, {
    model: 'gemini-4-hydrogen',
    usingByok: true,
    webSearch: false,
  });
  assert.equal(classified403.code, 'AUTH_ERROR');
  assert.equal(classified403.errorCta, 'set-key');

  const query = extractSearchableQuery([
    { role: 'user', text: 'first prompt' },
    { role: 'model', text: 'reply' },
    { role: 'user', text: '[Peakus @notes]\nsome notes\n\nWhat is the latest Node.js LTS release?' },
  ]);
  assert.equal(query, 'What is the latest Node.js LTS release?');
  assert.equal(buildFocusedWebSearchQuery('What is Node.js? Reply in one sentence.'), 'Node.js');
  assert.equal(isRelevantWebResult('Node.js', 'Node.js — Wikipedia', 'JavaScript runtime'), true);
  assert.equal(isRelevantWebResult('Node.js', 'Digoxin — Wikipedia', 'Cardiac glycoside'), false);
});

test('Peakus CLI fastfetch builder formats live workspace specs and handle cleanly', () => {
  assert.equal(sanitizeCliHandle('Kamal @ Dev!'), 'kamal-dev');
  assert.equal(sanitizeCliHandle('   '), 'focus');

  const ff = buildFastfetchData({
    userName: 'Kamal',
    sessionTitle: 'session-1',
    modelId: 'gemini-3.5-flash-lite',
    thinkLevel: 'LOW',
    webSearchEnabled: true,
    systemPresetId: 'code_reviewer',
    apiKey: 'sample-secret-value-1234',
    serverKeyConfigured: true,
    notes: 'Line 1\nLine 2',
    tasks: [
      { id: 't1', title: 'Task A', done: false, createdAt: 1, updatedAt: 1, subtasks: [] },
      { id: 't2', title: 'Task B', done: true, createdAt: 1, updatedAt: 1, subtasks: [] },
    ],
    todos: [{ id: 'td1', title: 'Todo 1', done: false, remindAt: null, createdAt: 1, updatedAt: 1, priority: 'high' }],
    todayFocusMs: 75 * 60000,
    streakCount: 5,
    timerSettings: DEFAULTS.timer,
    bounty: 348_000_000,
    bountyTier: 'Warlord',
    themeLabel: 'focus / cafe',
  });

  assert.equal(ff.handle, 'kamal');
  assert.equal(ff.host, 'peakus');
  assert.equal(ff.asciiLines.length, 8);
  assert.equal(ff.normalColors.length, 8);
  assert.equal(ff.brightColors.length, 8);

  const modelRow = ff.rows.find(r => r.key === 'model');
  assert.equal(modelRow?.value, 'Haiku 5.5 · think:low');
  const tasksRow = ff.rows.find(r => r.key === 'tasks');
  assert.equal(tasksRow?.value, '1 focus · 1 done · 1 todo');
  const keyRow = ff.rows.find(r => r.key === 'key');
  assert.equal(keyRow?.value, 'BYOK (sample••••1234)');
  const bountyRow = ff.rows.find(r => r.key === 'bounty');
  assert.equal(bountyRow?.value, '฿ 348,000,000 (Warlord)');

  const plain = formatFastfetchPlainText(ff);
  assert.match(plain, /kamal@peakus/);
  assert.match(plain, /Haiku 5\.5 · think:low/);

  const customFf = buildFastfetchData({
    userName: 'Kamal',
    sessionTitle: 'session-1',
    modelId: 'gemini-helium',
    thinkLevel: 'MEDIUM',
    webSearchEnabled: false,
    systemPresetId: 'custom',
    activeInstructionName: 'Rust Mentor',
    apiKey: '',
    serverKeyConfigured: false,
    notes: '',
    tasks: [],
    todos: [],
    todayFocusMs: 0,
    streakCount: 0,
    timerSettings: DEFAULTS.timer,
  });
  assert.equal(customFf.rows.find(r => r.key === 'preset')?.value, 'Custom · Rust Mentor');
});

test('CLI mascot GIF states and timers match spec and saved instructions cap cleanly at 6', () => {
  assert.equal(CLI_MASCOT_GIFS.idle, 'https://files.catbox.moe/bqvmpa.gif');
  assert.equal(CLI_MASCOT_GIFS.listening, 'https://files.catbox.moe/yrithk.gif');
  assert.equal(CLI_MASCOT_GIFS.thinking, 'https://files.catbox.moe/kruj25.gif');
  assert.equal(CLI_MASCOT_GIFS.done, 'https://files.catbox.moe/ak4sp9.gif');
  assert.equal(CLI_MASCOT_GIFS.error, 'https://files.catbox.moe/nwiyd4.gif');
  assert.equal(getAllMascotGifUrls().length, 5);
  assert.equal(CLI_MASCOT_LISTENING_TIMEOUT_MS, 1500);
  assert.equal(CLI_MASCOT_ERROR_TIMEOUT_MS, 3000);
  assert.equal(getMascotResetDelayMs('listening'), 1500);
  assert.equal(getMascotResetDelayMs('error'), 3000);
  assert.equal(getMascotResetDelayMs('idle'), null);
  assert.equal(getMascotResetDelayMs('thinking'), null);

  assert.equal(MAX_SAVED_CLI_INSTRUCTIONS, 6);
  let cfg = sanitizeCliGlobalConfig(null);

  for (let i = 1; i <= 6; i++) {
    const res = upsertSavedInstruction(cfg, {
      name: `Mode ${i}`,
      prompt: `System prompt number ${i}`,
    });
    assert.ok(res.saved);
    cfg = res.config;
  }
  assert.equal(cfg.savedInstructions?.length, 6);
  assert.equal(cfg.systemPresetId, 'custom');

  // 7th slot should be rejected cleanly
  const overflow = upsertSavedInstruction(cfg, {
    name: 'Mode 7',
    prompt: 'Should not fit',
  });
  assert.equal(overflow.saved, null);
  assert.match(overflow.error || '', /6 saved instructions/i);
  assert.equal(overflow.config.savedInstructions?.length, 6);

  // Updating an existing slot works even when 6/6 slots are occupied
  const targetId = cfg.savedInstructions![2].id;
  const updated = upsertSavedInstruction(cfg, {
    id: targetId,
    name: 'Mode 3 Edited',
    prompt: 'Updated prompt 3',
  });
  assert.equal(updated.saved?.name, 'Mode 3 Edited');
  assert.equal(updated.config.savedInstructions?.length, 6);
  assert.equal(updated.config.activeSavedInstructionId, targetId);

  // Selecting and deleting slots updates active state cleanly
  const firstId = updated.config.savedInstructions![0].id;
  const selected = selectSavedInstruction(updated.config, firstId);
  assert.equal(selected.activeSavedInstructionId, firstId);
  assert.equal(selected.customSystemPrompt, 'System prompt number 1');

  const deleted = deleteSavedInstruction(selected, firstId);
  assert.equal(deleted.savedInstructions?.length, 5);
  assert.equal(deleted.activeSavedInstructionId, null);
});

test('CLI workspace state retains up to 50 chat sessions and caps overflow cleanly', () => {
  assert.equal(MAX_CLI_SESSIONS, 50);
  const rawSessions = Array.from({ length: 55 }, (_, i) => ({
    id: `sess-${i + 1}`,
    title: `Chat ${i + 1}`,
    modelId: 'gemini-4-hydrogen',
    thinkLevel: 'MEDIUM',
    systemPresetId: 'concise',
    customSystemPrompt: '',
    webSearchEnabled: false,
    messages: [{ id: `m-${i}`, role: 'user', text: `hello ${i + 1}`, createdAt: i + 1 }],
    createdAt: i + 1,
    updatedAt: i + 1,
  }));
  const sanitized = sanitizeCliWorkspaceState({
    sessions: rawSessions,
    activeSessionId: 'sess-50',
  });
  assert.equal(sanitized.sessions.length, 50);
  assert.equal(sanitized.activeSessionId, 'sess-50');
});

test('ALL_THINKING_VERBS includes requested thinking, chaotic, and kitchen verbs', async () => {
  const { ALL_THINKING_VERBS, getRandomThinkingVerb, THINKING_VERBS_BY_CATEGORY } = await import(
    './cliThinkingVerbs'
  );

  // Thinking & building
  assert.ok(THINKING_VERBS_BY_CATEGORY.thinkingAndBuilding.includes('Cogitating'));
  assert.ok(THINKING_VERBS_BY_CATEGORY.thinkingAndBuilding.includes('Synthesizing'));
  assert.ok(THINKING_VERBS_BY_CATEGORY.thinkingAndBuilding.includes('Clauding'));

  // Chaotic & whimsical
  assert.ok(THINKING_VERBS_BY_CATEGORY.chaoticAndWhimsical.includes('Hullaballooing'));
  assert.ok(THINKING_VERBS_BY_CATEGORY.chaoticAndWhimsical.includes('Boondoggling'));
  assert.ok(THINKING_VERBS_BY_CATEGORY.chaoticAndWhimsical.includes('Bloviating'));

  // Kitchen, motion & misc
  assert.ok(THINKING_VERBS_BY_CATEGORY.kitchenMotionAndMisc.includes('Sautéing'));
  assert.ok(THINKING_VERBS_BY_CATEGORY.kitchenMotionAndMisc.includes('Caramelizing'));
  assert.ok(THINKING_VERBS_BY_CATEGORY.kitchenMotionAndMisc.includes('Zigzagging'));

  // Random picker returns valid verb and respects exclude
  const verb = getRandomThinkingVerb();
  assert.ok(ALL_THINKING_VERBS.includes(verb));
  const excluded = getRandomThinkingVerb(verb);
  assert.notEqual(excluded, verb);
});

test('saved BYOK API key vault supports multiple keys, dedupe, switching, deletion, and cap', () => {
  let vault = sanitizeSavedCliKeys(null);
  assert.equal(vault.keys.length, 0);
  assert.equal(vault.activeKeyId, null);

  for (let i = 1; i <= MAX_SAVED_CLI_KEYS; i++) {
    const fakeKey = `test-placeholder-key-00000${i}`;
    const res = upsertSavedCliKey(vault, { label: `Profile ${i}`, key: fakeKey });
    assert.ok(res.saved);
    vault = res.state;
  }
  assert.equal(vault.keys.length, MAX_SAVED_CLI_KEYS);

  // Exceeding cap fails cleanly
  const over = upsertSavedCliKey(vault, { label: 'Extra', key: 'test-placeholder-key-overflow' });
  assert.equal(over.saved, null);
  assert.match(over.error || '', /Maximum of 8/);

  // Re-adding an existing key activates/renames instead of duplicating
  const existingKey = vault.keys[0].key;
  const dupe = upsertSavedCliKey(vault, { label: 'Renamed Primary', key: existingKey });
  assert.ok(dupe.saved);
  assert.equal(dupe.state.keys.length, MAX_SAVED_CLI_KEYS);
  assert.equal(dupe.state.activeKeyId, vault.keys[0].id);
  assert.equal(dupe.saved.label, 'Renamed Primary');

  // Switching to server key keeps saved keys intact
  const off = selectSavedCliKey(dupe.state, null);
  assert.equal(off.activeKeyId, null);
  assert.equal(off.keys.length, MAX_SAVED_CLI_KEYS);

  // Deleting active key clears activeKeyId
  const removed = deleteSavedCliKey(dupe.state, vault.keys[0].id);
  assert.equal(removed.keys.length, MAX_SAVED_CLI_KEYS - 1);
  assert.equal(removed.activeKeyId, null);
});


