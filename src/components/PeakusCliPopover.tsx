import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import 'katex/dist/katex.min.css';
import type { Task, TimerSettings, TodoItem } from '../types';
import { Icon } from './Icons';
import { CliFastfetchHome } from './CliFastfetchHome';
import { CliMascot } from './CliMascot';
import { renderCliMarkdownText } from '../lib/cliMarkdown';
import { getRandomThinkingVerb } from '../lib/cliThinkingVerbs';
import {
  CLI_MASCOT_DONE_TIMEOUT_MS,
  CLI_MASCOT_ERROR_TIMEOUT_MS,
  CLI_MASCOT_LISTENING_TIMEOUT_MS,
  type CliMascotState,
} from '../lib/cliMascot';
import { buildFastfetchData } from '../lib/cliFastfetch';
import { getServerCliCosplayInstruction } from '../lib/cliServerHelpers';
import {
  ALL_THINK_LEVELS,
  CLI_CONFIG_UPDATED_EVENT,
  CLI_MODELS,
  CLI_SLASH_COMMANDS,
  CLI_SYSTEM_PRESETS,
  THINK_LEVEL_LABELS,
  buildWorkspaceContextBlock,
  classifyUploadedFile,
  clearCliApiKey,
  createCliId,
  createDefaultCliSession,
  exportSessionToMarkdown,
  getCliModelMeta,
  getMentionSuggestions,
  getSlashSuggestions,
  getSupportedThinkLevels,
  insertMentionToken,
  isPlausibleGeminiKey,
  loadCliApiKey,
  loadCliConfig,
  loadCliSavedKeysState,
  loadCliWorkspaceState,
  maskGeminiKey,
  parseSlashCommand,
  parseTerminalBlocks,
  resolveEffectiveSystemPrompt,
  resolveModelAlias,
  sanitizeThinkLevel,
  saveCliApiKey,
  saveCliConfig,
  saveCliSavedKeysState,
  saveCliWorkspaceState,
  selectSavedCliKey,
  selectSavedInstruction,
  upsertSavedCliKey,
  type CliAttachment,
  type CliMessage,
  type CliModelId,
  type CliSession,
  type CliThinkLevel,
  type CliToolCall,
  type CliWorkspaceState,
} from '../lib/cliEngine';

import type {
  ControlPomodoroArgs,
  PeakusStateSnapshot,
  UpdateFocusTaskArgs,
  UpdateTodoItemArgs,
} from '../lib/cliAppTools';

export interface PeakusCliActionHandlers {
  onAddFocusTask: (title: string, estimateMinutes?: number) => string;
  onCreateTodoItem: (title: string, priority?: 'low' | 'medium' | 'high', note?: string) => string;
  onAppendToNotes: (text: string) => void;
  onConfigurePomodoro: (opts: {
    focusMinutes?: number;
    shortBreakMinutes?: number;
    longBreakMinutes?: number;
    label?: string;
  }) => string;
  onGetPeakusState: () => PeakusStateSnapshot;
  onUpdateTodoItem: (args: UpdateTodoItemArgs) => string;
  onDeleteTodoItem: (args: { id?: string; matchTitle?: string }) => string;
  onUpdateFocusTask: (args: UpdateFocusTaskArgs) => string;
  onDeleteFocusTask: (args: { id?: string; matchTitle?: string }) => string;
  onReplaceNotes: (text: string) => string;
  onControlPomodoro: (args: ControlPomodoroArgs) => string;
}

interface PeakusCliPopoverProps {
  open: boolean;
  isFocused?: boolean;
  animationsDisabled?: boolean;
  onClose: () => void;
  onOpenCliConfig?: () => void;
  userName?: string;
  bounty?: number;
  bountyTier?: string;
  themeLabel?: string;
  notes: string;
  tasks: Task[];
  todos: TodoItem[];
  todayFocusMs: number;
  streakCount: number;
  timerSettings: TimerSettings;
  actions: PeakusCliActionHandlers;
  onToast: (msg: string, type?: 'err' | '') => void;
}

const MAX_ATTACHMENT_BYTES = 12 * 1024 * 1024;
const BRAILLE_SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function renderTextSegment(text: string): React.ReactNode {
  return renderCliMarkdownText(text);
}

export const PeakusCliPopover: React.FC<PeakusCliPopoverProps> = ({
  open,
  isFocused = true,
  animationsDisabled = false,
  onOpenCliConfig,
  userName,
  bounty,
  bountyTier,
  themeLabel,
  notes,
  tasks,
  todos,
  todayFocusMs,
  streakCount,
  timerSettings,
  actions,
  onToast,
}) => {
  const [workspace, setWorkspace] = useState<CliWorkspaceState>(() => loadCliWorkspaceState());
  const [apiKey, setApiKey] = useState<string>(() => loadCliApiKey());
  const [serverKeyConfigured, setServerKeyConfigured] = useState<boolean>(false);
  const [modelMenuOpen, setModelMenuOpen] = useState<boolean>(false);
  const [thinkMenuOpen, setThinkMenuOpen] = useState<boolean>(false);
  const [isInputFocused, setIsInputFocused] = useState<boolean>(false);
  const [isTyping, setIsTyping] = useState<boolean>(false);
  const [keystrokeSeq, setKeystrokeSeq] = useState<number>(0);

  const [inputValue, setInputValue] = useState<string>('');
  const [attachments, setAttachments] = useState<CliAttachment[]>([]);
  const [historyCursor, setHistoryCursor] = useState<number>(-1);
  const [autocompleteIdx, setAutocompleteIdx] = useState<number>(0);

  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [streamPhaseLabel, setStreamPhaseLabel] = useState<string>('');
  const [thinkingVerb, setThinkingVerb] = useState<string>(() => getRandomThinkingVerb());
  const [spinnerIdx, setSpinnerIdx] = useState<number>(0);
  const [streamThought, setStreamThought] = useState<string>('');
  const [streamText, setStreamText] = useState<string>('');
  const [expandedThoughts, setExpandedThoughts] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [savedNoteKey, setSavedNoteKey] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState<boolean>(false);
  const [mascotState, setMascotState] = useState<CliMascotState>('idle');
  const [launchPulseActive, setLaunchPulseActive] = useState<boolean>(false);
  const [modelSwitchedActive, setModelSwitchedActive] = useState<boolean>(false);
  const [webFlippedActive, setWebFlippedActive] = useState<boolean>(false);
  const [clearSweepSeq, setClearSweepSeq] = useState<number>(0);
  const [fastfetchReplayKey, setFastfetchReplayKey] = useState<number>(0);
  const [activeInstructionName, setActiveInstructionName] = useState<string>(() => {
    const cfg = loadCliConfig();
    return cfg.savedInstructions?.find(s => s.id === cfg.activeSavedInstructionId)?.name || '';
  });

  const rawModelPartsMapRef = useRef<Map<string, unknown[]>>(new Map());
  const attachmentsMapRef = useRef<Map<string, CliAttachment[]>>(new Map());
  const abortControllerRef = useRef<AbortController | null>(null);
  const mascotTimerRef = useRef<number | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const pulseTimersRef = useRef<number[]>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const modelWrapRef = useRef<HTMLDivElement | null>(null);
  const thinkWrapRef = useRef<HTMLDivElement | null>(null);
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  const fireBriefPulse = useCallback((setter: React.Dispatch<React.SetStateAction<boolean>>, ms = 420) => {
    if (animationsDisabled) return;
    setter(false);
    const raf = window.requestAnimationFrame(() => {
      setter(true);
      const t = window.setTimeout(() => setter(false), ms);
      pulseTimersRef.current.push(t);
    });
    pulseTimersRef.current.push(raf);
  }, [animationsDisabled]);

  useEffect(() => {
    return () => {
      pulseTimersRef.current.forEach(id => {
        window.clearTimeout(id);
        window.cancelAnimationFrame(id);
      });
      pulseTimersRef.current = [];
      if (typingTimerRef.current !== null) {
        window.clearTimeout(typingTimerRef.current);
      }
    };
  }, []);

  const clearMascotTimer = useCallback(() => {
    if (mascotTimerRef.current !== null) {
      window.clearTimeout(mascotTimerRef.current);
      mascotTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearMascotTimer(), [clearMascotTimer]);

  const resetMascotIdle = useCallback(() => {
    clearMascotTimer();
    setMascotState('idle');
  }, [clearMascotTimer]);

  const triggerMascotListening = useCallback(() => {
    if (isStreaming) return;
    clearMascotTimer();
    setMascotState('listening');
    mascotTimerRef.current = window.setTimeout(() => {
      setMascotState('idle');
      mascotTimerRef.current = null;
    }, CLI_MASCOT_LISTENING_TIMEOUT_MS);
  }, [clearMascotTimer, isStreaming]);

  const triggerMascotThinking = useCallback(() => {
    clearMascotTimer();
    setMascotState('thinking');
  }, [clearMascotTimer]);

  const triggerMascotDone = useCallback(() => {
    clearMascotTimer();
    setMascotState('done');
    mascotTimerRef.current = window.setTimeout(() => {
      setMascotState('idle');
      mascotTimerRef.current = null;
    }, CLI_MASCOT_DONE_TIMEOUT_MS);
  }, [clearMascotTimer]);

  const triggerMascotError = useCallback(() => {
    clearMascotTimer();
    setMascotState('error');
    mascotTimerRef.current = window.setTimeout(() => {
      setMascotState('idle');
      mascotTimerRef.current = null;
    }, CLI_MASCOT_ERROR_TIMEOUT_MS);
  }, [clearMascotTimer]);

  useEffect(() => {
    if (!isStreaming || animationsDisabled) return;
    const id = window.setInterval(() => {
      setSpinnerIdx(i => (i + 1) % BRAILLE_SPINNER_FRAMES.length);
    }, 85);
    return () => window.clearInterval(id);
  }, [isStreaming, animationsDisabled]);

  useEffect(() => {
    if (!isStreaming) return;
    setThinkingVerb(getRandomThinkingVerb());
    const id = window.setInterval(() => {
      setThinkingVerb(prev => getRandomThinkingVerb(prev));
    }, 2800);
    return () => window.clearInterval(id);
  }, [isStreaming]);

  const activeSession = useMemo(() => {
    return workspace.sessions.find(s => s.id === workspace.activeSessionId) || workspace.sessions[0];
  }, [workspace]);

  const activeModelMeta = useMemo(() => getCliModelMeta(activeSession.modelId), [activeSession.modelId]);
  const supportedThinkLevels = useMemo(
    () => getSupportedThinkLevels(activeSession.modelId),
    [activeSession.modelId]
  );

  const fastfetchData = useMemo(
    () =>
      buildFastfetchData({
        userName,
        sessionTitle: activeSession.title,
        modelId: activeSession.modelId,
        thinkLevel: activeSession.thinkLevel,
        webSearchEnabled: activeSession.webSearchEnabled,
        systemPresetId: activeSession.systemPresetId,
        activeInstructionName,
        apiKey,
        serverKeyConfigured,
        notes,
        tasks,
        todos,
        todayFocusMs,
        streakCount,
        timerSettings,
        bounty,
        bountyTier,
        themeLabel,
      }),
    [
      userName,
      activeSession.title,
      activeSession.modelId,
      activeSession.thinkLevel,
      activeSession.webSearchEnabled,
      activeSession.systemPresetId,
      activeInstructionName,
      apiKey,
      serverKeyConfigured,
      notes,
      tasks,
      todos,
      todayFocusMs,
      streakCount,
      timerSettings,
      bounty,
      bountyTier,
      themeLabel,
    ]
  );

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch('/api/cli/status')
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (active && data && typeof data.serverKeyConfigured === 'boolean') {
          setServerKeyConfigured(data.serverKeyConfigured);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open]);

  // Listen for BYOK key or System Instructions updates from Settings -> CLI Config
  useEffect(() => {
    const syncFromSettings = () => {
      setApiKey(loadCliApiKey());
      const cfg = loadCliConfig();
      const activeSlot = cfg.savedInstructions?.find(s => s.id === cfg.activeSavedInstructionId);
      setActiveInstructionName(
        cfg.systemPresetId === 'custom' && activeSlot ? activeSlot.name : ''
      );
      setWorkspace(prev => {
        const changed = prev.sessions.some(
          s =>
            s.systemPresetId !== cfg.systemPresetId ||
            s.customSystemPrompt !== cfg.customSystemPrompt
        );
        if (!changed) return prev;
        return {
          ...prev,
          sessions: prev.sessions.map(s => ({
            ...s,
            systemPresetId: cfg.systemPresetId,
            customSystemPrompt: cfg.customSystemPrompt,
          })),
        };
      });
    };
    window.addEventListener(CLI_CONFIG_UPDATED_EVENT, syncFromSettings);
    return () => window.removeEventListener(CLI_CONFIG_UPDATED_EVENT, syncFromSettings);
  }, []);

  // Close model & think chooser popovers when clicking outside
  useEffect(() => {
    if (!modelMenuOpen && !thinkMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (modelMenuOpen && modelWrapRef.current && !modelWrapRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
      if (thinkMenuOpen && thinkWrapRef.current && !thinkWrapRef.current.contains(e.target as Node)) {
        setThinkMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [modelMenuOpen, thinkMenuOpen]);

  useEffect(() => {
    saveCliWorkspaceState(workspace);
  }, [workspace]);

  useEffect(() => {
    if (open && isFocused) {
      const timer = setTimeout(() => {
        inputRef.current?.focus({ preventScroll: true });
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [open, isFocused]);

  const isNearBottomRef = useRef(true);
  const [showScrollJump, setShowScrollJump] = useState(false);

  const handleTranscriptScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = distance < 80;
    setShowScrollJump(distance > 120 && activeSession.messages.length > 0);
  }, [activeSession.messages.length]);

  const scrollToBottomSmooth = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    isNearBottomRef.current = true;
    setShowScrollJump(false);
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (activeSession.messages.length === 0 && !isStreaming) {
      el.scrollTop = 0;
      isNearBottomRef.current = true;
      setShowScrollJump(false);
      const raf = window.requestAnimationFrame(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = 0;
      });
      return () => window.cancelAnimationFrame(raf);
    } else {
      el.scrollTop = el.scrollHeight;
      isNearBottomRef.current = true;
      setShowScrollJump(false);
    }
  }, [open, activeSession.id, activeSession.messages.length]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !isStreaming || !isNearBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [streamText, streamThought, isStreaming]);

  const updateActiveSession = useCallback((updater: (sess: CliSession) => CliSession) => {
    setWorkspace(prev => ({
      ...prev,
      sessions: prev.sessions.map(s => (s.id === prev.activeSessionId ? updater(s) : s)),
    }));
  }, []);

  const appendSystemMessage = useCallback(
    (text: string, opts?: { isError?: boolean; errorCta?: 'set-key' }) => {
      if (opts?.isError) {
        triggerMascotError();
      }
      const msg: CliMessage = {
        id: createCliId('sys'),
        role: 'system',
        text,
        isError: opts?.isError,
        errorCta: opts?.errorCta,
        createdAt: Date.now(),
      };
      updateActiveSession(sess => ({
        ...sess,
        updatedAt: Date.now(),
        messages: [...sess.messages, msg],
      }));
    },
    [triggerMascotError, updateActiveSession]
  );

  const handleSelectModel = useCallback(
    (modelId: CliModelId) => {
      updateActiveSession(sess => ({
        ...sess,
        modelId,
        thinkLevel: sanitizeThinkLevel(modelId, sess.thinkLevel),
        updatedAt: Date.now(),
      }));
      setModelMenuOpen(false);
      fireBriefPulse(setModelSwitchedActive, 460);
    },
    [fireBriefPulse, updateActiveSession]
  );

  const handleSelectThinkLevel = useCallback(
    (level: CliThinkLevel) => {
      updateActiveSession(sess => ({
        ...sess,
        thinkLevel: sanitizeThinkLevel(sess.modelId, level),
        updatedAt: Date.now(),
      }));
      setThinkMenuOpen(false);
    },
    [updateActiveSession]
  );

  const handleClearTranscript = useCallback(() => {
    updateActiveSession(sess => ({ ...sess, messages: [], updatedAt: Date.now() }));
    setFastfetchReplayKey(k => k + 1);
    if (!animationsDisabled) {
      setClearSweepSeq(s => s + 1);
    }
  }, [animationsDisabled, updateActiveSession]);

  const handleToggleWebSearch = useCallback(
    (explicitVal?: boolean): boolean => {
      let nextResult = !activeSession.webSearchEnabled;
      updateActiveSession(sess => {
        nextResult = explicitVal !== undefined ? explicitVal : !sess.webSearchEnabled;
        return { ...sess, webSearchEnabled: nextResult, updatedAt: Date.now() };
      });
      fireBriefPulse(setWebFlippedActive, 460);
      return nextResult;
    },
    [activeSession.webSearchEnabled, fireBriefPulse, updateActiveSession]
  );

  const handleCreateSession = useCallback(() => {
    if (isStreaming) return;
    setWorkspace(prev => {
      if (prev.sessions.length >= 50) {
        onToast('Max 50 saved chats reached. Delete an older chat to start a new one.', 'err');
        return prev;
      }
      const next = createDefaultCliSession(prev.sessions.length + 1);
      const cur = prev.sessions.find(s => s.id === prev.activeSessionId);
      if (cur) {
        next.modelId = cur.modelId;
        next.thinkLevel = cur.thinkLevel;
        next.systemPresetId = cur.systemPresetId;
        next.customSystemPrompt = cur.customSystemPrompt;
      }
      return {
        sessions: [...prev.sessions, next],
        activeSessionId: next.id,
      };
    });
  }, [isStreaming, onToast]);

  const handleCloseSession = useCallback(
    (sessionId: string) => {
      if (isStreaming) return;
      setWorkspace(prev => {
        if (prev.sessions.length <= 1) return prev;
        const filtered = prev.sessions.filter(s => s.id !== sessionId);
        const nextActive =
          prev.activeSessionId === sessionId ? filtered[filtered.length - 1].id : prev.activeSessionId;
        return { sessions: filtered, activeSessionId: nextActive };
      });
    },
    [isStreaming]
  );

  const handleExportTranscript = useCallback(
    (destination: 'download' | 'notes') => {
      const md = exportSessionToMarkdown(activeSession);
      if (destination === 'notes') {
        actions.onAppendToNotes(md);
        appendSystemMessage('Exported transcript into Peakus Quick Notes.');
        onToast('CLI transcript appended to Quick Notes');
        return;
      }
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeSession.title.replace(/[^a-z0-9_-]/gi, '-')}.md`;
      a.click();
      URL.revokeObjectURL(url);
      appendSystemMessage('Downloaded Markdown transcript.');
    },
    [activeSession, actions, appendSystemMessage, onToast]
  );

  const processFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      for (const file of files.slice(0, 6)) {
        if (file.size > MAX_ATTACHMENT_BYTES) {
          onToast(`"${file.name}" exceeds 12 MB limit.`, 'err');
          continue;
        }
        const kind = classifyUploadedFile(file);
        const mimeType =
          file.type ||
          (kind === 'pdf'
            ? 'application/pdf'
            : kind === 'image'
            ? 'image/png'
            : kind === 'audio'
            ? 'audio/mpeg'
            : 'text/plain');

        if (kind === 'text') {
          const textContent = await file.text();
          setAttachments(prev => [
            ...prev.slice(0, 5),
            {
              id: createCliId('att'),
              name: file.name,
              mimeType: 'text/plain',
              size: file.size,
              kind,
              textContent: textContent.slice(0, 40000),
            },
          ]);
        } else {
          const base64Data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              const res = typeof reader.result === 'string' ? reader.result : '';
              const comma = res.indexOf(',');
              resolve(comma >= 0 ? res.slice(comma + 1) : res);
            };
            reader.onerror = () => reject(new Error('Failed to read file'));
            reader.readAsDataURL(file);
          });
          setAttachments(prev => [
            ...prev.slice(0, 5),
            {
              id: createCliId('att'),
              name: file.name,
              mimeType,
              size: file.size,
              kind,
              base64Data,
            },
          ]);
        }
      }
    },
    [onToast]
  );

  const handleCopyCode = useCallback(async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(cur => (cur === key ? null : cur)), 1500);
    } catch {
      // clipboard denied
    }
  }, []);

  const buildPayloadHistory = useCallback((sess: CliSession, extraUserMsg?: {
    text: string;
    attachments: CliAttachment[];
  }, continuation?: {
    assistantMsgId: string;
    toolResults: Array<{ id?: string; name: string; response: Record<string, unknown> }>;
  }) => {
    const out: Array<{
      role: string;
      text?: string;
      attachments?: Array<{ mimeType?: string; base64Data?: string; textContent?: string; name?: string }>;
      rawModelParts?: unknown[];
      toolResults?: Array<{ id?: string; name: string; response: Record<string, unknown> }>;
    }> = [];

    for (const msg of sess.messages) {
      if (msg.role === 'system') continue;
      if (msg.role === 'user') {
        const memAtts = attachmentsMapRef.current.get(msg.id);
        out.push({
          role: 'user',
          text: msg.text,
          attachments: memAtts?.map(a => ({
            mimeType: a.mimeType,
            base64Data: a.base64Data,
            textContent: a.textContent,
            name: a.name,
          })),
        });
      } else if (msg.role === 'assistant') {
        const rawParts = rawModelPartsMapRef.current.get(msg.id);
        if (continuation && msg.id === continuation.assistantMsgId && rawParts && rawParts.length > 0) {
          out.push({ role: 'model', rawModelParts: rawParts });
        } else if (msg.text.trim()) {
          out.push({ role: 'model', text: msg.text });
        }
      }
    }

    if (continuation) {
      out.push({ role: 'user', toolResults: continuation.toolResults });
    } else if (extraUserMsg) {
      out.push({
        role: 'user',
        text: extraUserMsg.text,
        attachments: extraUserMsg.attachments.map(a => ({
          mimeType: a.mimeType,
          base64Data: a.base64Data,
          textContent: a.textContent,
          name: a.name,
        })),
      });
    }
    return out;
  }, []);

  const streamGeminiTurn = useCallback(
    async (
      sessionSnapshot: CliSession,
      payloadMessages: Array<{
        role: string;
        text?: string;
        attachments?: Array<{ mimeType?: string; base64Data?: string; textContent?: string; name?: string }>;
        rawModelParts?: unknown[];
        toolResults?: Array<{ id?: string; name: string; response: Record<string, unknown> }>;
      }>,
      autoToolDepth = 0
    ) => {
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsStreaming(true);
      triggerMascotThinking();
      const initialVerb = getRandomThinkingVerb();
      setThinkingVerb(initialVerb);
      setStreamPhaseLabel(
        sessionSnapshot.webSearchEnabled
          ? `Searching web with ${getCliModelMeta(sessionSnapshot.modelId).shortLabel}...`
          : `${initialVerb}...`
      );
      setStreamThought('');
      setStreamText('');

      const startedAt = performance.now();
      let accThought = '';
      let accText = '';
      let accGrounding: CliMessage['groundingSources'] = undefined;
      let accUsage: CliMessage['usage'] = undefined;
      let accToolCalls: CliToolCall[] = [];
      let rawModelParts: unknown[] = [];
      let hadStreamError = false;
      let wasAborted = false;
      let didAutoContinue = false;

      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (apiKey.trim()) {
          headers['x-gemini-api-key'] = apiKey.trim();
        }

        const response = await fetch('/api/cli/chat', {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            model: sessionSnapshot.modelId,
            thinkingLevel: sessionSnapshot.thinkLevel,
            systemInstruction: [
              resolveEffectiveSystemPrompt(sessionSnapshot),
              getServerCliCosplayInstruction(sessionSnapshot.modelId),
            ]
              .filter(Boolean)
              .join('\n\n'),
            webSearch: sessionSnapshot.webSearchEnabled,
            messages: payloadMessages,
          }),
        });

        if (!response.ok) {
          hadStreamError = true;
          const errBody = await response.json().catch(() => ({}));
          const isMissingKey = errBody?.code === 'MISSING_API_KEY';
          appendSystemMessage(
            errBody?.error || `Request failed (${response.status}).`,
            { isError: true, errorCta: isMissingKey ? 'set-key' : undefined }
          );
          return;
        }

        if (!response.body) {
          hadStreamError = true;
          appendSystemMessage('Streaming response was empty.', { isError: true });
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split('\n\n');
          buffer = lines.pop() || '';

          for (const frame of lines) {
            const dataLine = frame
              .split('\n')
              .find(l => l.startsWith('data: '));
            if (!dataLine) continue;
            try {
              const evt = JSON.parse(dataLine.slice(6));
              if (evt.type === 'status' && typeof evt.label === 'string') {
                setStreamPhaseLabel(evt.label);
              } else if (evt.type === 'thought' && typeof evt.text === 'string') {
                accThought += evt.text;
                setStreamThought(accThought);
              } else if (evt.type === 'text' && typeof evt.text === 'string') {
                accText += evt.text;
                setStreamText(accText);
              } else if (evt.type === 'functionCall' && evt.call) {
                accToolCalls = [
                  ...accToolCalls,
                  {
                    id: String(evt.call.id || createCliId('call')),
                    name: String(evt.call.name),
                    args: (evt.call.args as Record<string, unknown>) || {},
                    status: 'pending',
                  },
                ];
              } else if (evt.type === 'grounding' && Array.isArray(evt.sources)) {
                accGrounding = evt.sources;
              } else if (evt.type === 'usage' && evt.usage) {
                accUsage = evt.usage;
              } else if (evt.type === 'done' && Array.isArray(evt.modelParts)) {
                rawModelParts = evt.modelParts;
              } else if (evt.type === 'error') {
                hadStreamError = true;
                appendSystemMessage(String(evt.error || 'Gemini error occurred.'), {
                  isError: true,
                  errorCta: evt.errorCta === 'set-key' ? 'set-key' : undefined,
                });
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }

        // Auto-execute read-only state inspection tools without prompting the user
        if (accToolCalls.length > 0) {
          accToolCalls = accToolCalls.map(tc => {
            if (tc.name !== 'get_peakus_state') return tc;
            try {
              const snapshot = actionsRef.current.onGetPeakusState();
              const activeCount = snapshot.focusTasks.filter(t => !t.done).length;
              const openTodoCount = snapshot.todos.filter(t => !t.completed).length;
              return {
                ...tc,
                status: 'approved' as const,
                resultSummary: `Read Peakus state (${activeCount} active task${activeCount === 1 ? '' : 's'}, ${openTodoCount} open to-do${openTodoCount === 1 ? '' : 's'}, ${snapshot.stats.todayFocusMinutes}m today).`,
                responsePayload: { executed: true, state: snapshot },
              };
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Failed to read Peakus state.';
              return {
                ...tc,
                status: 'error' as const,
                resultSummary: msg,
                responsePayload: { executed: false, error: msg },
              };
            }
          });
        }

        const latencyMs = Math.round(performance.now() - startedAt);
        if (accText.trim() || accThought.trim() || accToolCalls.length > 0) {
          const assistantMsg: CliMessage = {
            id: createCliId('ast'),
            role: 'assistant',
            text: accText,
            thoughtText: accThought || undefined,
            groundingSources: accGrounding,
            toolCalls: accToolCalls.length > 0 ? accToolCalls : undefined,
            modelId: sessionSnapshot.modelId,
            thinkLevel: sessionSnapshot.thinkLevel,
            latencyMs,
            usage: accUsage,
            createdAt: Date.now(),
          };
          if (rawModelParts.length > 0) {
            rawModelPartsMapRef.current.set(assistantMsg.id, rawModelParts);
          }
          const nextSess: CliSession = {
            ...sessionSnapshot,
            updatedAt: Date.now(),
            messages: [...sessionSnapshot.messages, assistantMsg],
          };
          updateActiveSession(sess => ({
            ...sess,
            updatedAt: nextSess.updatedAt,
            messages: [...sess.messages, assistantMsg],
          }));

          if (
            accToolCalls.length > 0 &&
            accToolCalls.every(tc => tc.status !== 'pending') &&
            rawModelParts.length > 0 &&
            autoToolDepth < 4
          ) {
            didAutoContinue = true;
            const nextPayload = buildPayloadHistory(nextSess, undefined, {
              assistantMsgId: assistantMsg.id,
              toolResults: accToolCalls.map(tc => ({
                id: tc.id,
                name: tc.name,
                response: tc.responsePayload || { executed: true },
              })),
            });
            await streamGeminiTurn(nextSess, nextPayload, autoToolDepth + 1);
          }
        }
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === 'AbortError') {
          wasAborted = true;
          if (accText.trim() || accThought.trim()) {
            const abortedMsg: CliMessage = {
              id: createCliId('ast'),
              role: 'assistant',
              text: `${accText}\n\n_[Interrupted via Ctrl+C]_`,
              thoughtText: accThought || undefined,
              modelId: sessionSnapshot.modelId,
              thinkLevel: sessionSnapshot.thinkLevel,
              latencyMs: Math.round(performance.now() - startedAt),
              createdAt: Date.now(),
            };
            updateActiveSession(sess => ({
              ...sess,
              updatedAt: Date.now(),
              messages: [...sess.messages, abortedMsg],
            }));
          } else {
            appendSystemMessage('Generation interrupted (Ctrl+C).');
          }
        } else {
          hadStreamError = true;
          appendSystemMessage('Network error while contacting Peakus CLI backend.', { isError: true });
        }
      } finally {
        if (!didAutoContinue) {
          abortControllerRef.current = null;
          setIsStreaming(false);
          setStreamPhaseLabel('');
          setStreamThought('');
          setStreamText('');
          if (hadStreamError) {
            triggerMascotError();
          } else if (wasAborted) {
            resetMascotIdle();
          } else {
            triggerMascotDone();
          }
        }
      }
    },
    [
      apiKey,
      appendSystemMessage,
      buildPayloadHistory,
      resetMascotIdle,
      triggerMascotDone,
      triggerMascotError,
      triggerMascotThinking,
      updateActiveSession,
    ]
  );

  const handleResolveToolCall = useCallback(
    async (msgId: string, call: CliToolCall, decision: 'approved' | 'rejected') => {
      if (isStreaming || call.status !== 'pending') return;

      let nextStatus: CliToolCall['status'] = decision;
      let resultPayload: Record<string, unknown> = { executed: false, reason: 'User denied action.' };
      let summary = 'Denied by user.';

      if (decision === 'approved') {
        try {
          const curActions = actionsRef.current;
          if (call.name === 'get_peakus_state') {
            const snapshot = curActions.onGetPeakusState();
            const activeCount = snapshot.focusTasks.filter(t => !t.done).length;
            const openTodoCount = snapshot.todos.filter(t => !t.completed).length;
            summary = `Read Peakus state (${activeCount} active tasks, ${openTodoCount} open to-dos, ${snapshot.stats.todayFocusMinutes}m today).`;
            resultPayload = { executed: true, state: snapshot };
          } else if (call.name === 'add_focus_task') {
            const title = String(call.args.title || 'Untitled focus task');
            const est =
              typeof call.args.estimateMinutes === 'number' ? call.args.estimateMinutes : undefined;
            summary = curActions.onAddFocusTask(title, est);
            resultPayload = { executed: true, summary };
          } else if (call.name === 'create_todo_item') {
            const title = String(call.args.title || 'Untitled todo');
            const priRaw = String(call.args.priority || 'medium').toLowerCase();
            const priority =
              priRaw === 'high' || priRaw === 'low' || priRaw === 'medium' ? priRaw : 'medium';
            const note = typeof call.args.note === 'string' ? call.args.note : undefined;
            summary = curActions.onCreateTodoItem(title, priority, note);
            resultPayload = { executed: true, summary };
          } else if (call.name === 'append_to_notes') {
            const text = String(call.args.text || '');
            curActions.onAppendToNotes(text);
            summary = 'Appended snippet to Quick Notes.';
            resultPayload = { executed: true, summary };
          } else if (call.name === 'configure_pomodoro_timer') {
            summary = curActions.onConfigurePomodoro({
              focusMinutes:
                typeof call.args.focusMinutes === 'number' ? call.args.focusMinutes : undefined,
              shortBreakMinutes:
                typeof call.args.shortBreakMinutes === 'number'
                  ? call.args.shortBreakMinutes
                  : undefined,
              longBreakMinutes:
                typeof call.args.longBreakMinutes === 'number'
                  ? call.args.longBreakMinutes
                  : undefined,
              label: typeof call.args.label === 'string' ? call.args.label : undefined,
            });
            resultPayload = { executed: true, summary };
          } else if (call.name === 'update_todo_item') {
            summary = curActions.onUpdateTodoItem({
              id: typeof call.args.id === 'string' ? call.args.id : undefined,
              matchTitle: typeof call.args.matchTitle === 'string' ? call.args.matchTitle : undefined,
              completed: typeof call.args.completed === 'boolean' ? call.args.completed : undefined,
              toggleCompleted:
                typeof call.args.toggleCompleted === 'boolean' ? call.args.toggleCompleted : undefined,
              title: typeof call.args.title === 'string' ? call.args.title : undefined,
              priority: typeof call.args.priority === 'string' ? call.args.priority : undefined,
              note: typeof call.args.note === 'string' ? call.args.note : undefined,
            });
            resultPayload = { executed: true, summary };
          } else if (call.name === 'delete_todo_item') {
            summary = curActions.onDeleteTodoItem({
              id: typeof call.args.id === 'string' ? call.args.id : undefined,
              matchTitle: typeof call.args.matchTitle === 'string' ? call.args.matchTitle : undefined,
            });
            resultPayload = { executed: true, summary };
          } else if (call.name === 'update_focus_task') {
            summary = curActions.onUpdateFocusTask({
              id: typeof call.args.id === 'string' ? call.args.id : undefined,
              matchTitle: typeof call.args.matchTitle === 'string' ? call.args.matchTitle : undefined,
              completed: typeof call.args.completed === 'boolean' ? call.args.completed : undefined,
              toggleCompleted:
                typeof call.args.toggleCompleted === 'boolean' ? call.args.toggleCompleted : undefined,
              title: typeof call.args.title === 'string' ? call.args.title : undefined,
              estimateMinutes:
                call.args.estimateMinutes === null
                  ? null
                  : typeof call.args.estimateMinutes === 'number'
                  ? call.args.estimateMinutes
                  : undefined,
            });
            resultPayload = { executed: true, summary };
          } else if (call.name === 'delete_focus_task') {
            summary = curActions.onDeleteFocusTask({
              id: typeof call.args.id === 'string' ? call.args.id : undefined,
              matchTitle: typeof call.args.matchTitle === 'string' ? call.args.matchTitle : undefined,
            });
            resultPayload = { executed: true, summary };
          } else if (call.name === 'replace_notes') {
            const text = typeof call.args.text === 'string' ? call.args.text : '';
            summary = curActions.onReplaceNotes(text);
            resultPayload = { executed: true, summary };
          } else if (call.name === 'control_pomodoro_timer') {
            summary = curActions.onControlPomodoro({
              action: String(call.args.action || ''),
              mode: typeof call.args.mode === 'string' ? call.args.mode : undefined,
            });
            resultPayload = { executed: true, summary };
          } else {
            nextStatus = 'error';
            summary = `Unsupported tool: ${call.name}`;
            resultPayload = { executed: false, error: summary };
          }
        } catch (err) {
          nextStatus = 'error';
          summary = err instanceof Error ? err.message : 'Tool execution error';
          resultPayload = { executed: false, error: summary };
        }
      }

      const updatedSess: CliSession = {
        ...activeSession,
        updatedAt: Date.now(),
        messages: activeSession.messages.map(m =>
          m.id !== msgId
            ? m
            : {
                ...m,
                toolCalls: m.toolCalls?.map(tc =>
                  tc.id === call.id
                    ? { ...tc, status: nextStatus, resultSummary: summary, responsePayload: resultPayload }
                    : tc
                ),
              }
        ),
      };

      setWorkspace(prev => ({
        ...prev,
        sessions: prev.sessions.map(s => (s.id === updatedSess.id ? updatedSess : s)),
      }));

      const resolvedMsg = updatedSess.messages.find(m => m.id === msgId);
      const allResolved =
        resolvedMsg?.toolCalls && resolvedMsg.toolCalls.every(tc => tc.status !== 'pending');

      if (allResolved && rawModelPartsMapRef.current.has(msgId)) {
        const payload = buildPayloadHistory(updatedSess, undefined, {
          assistantMsgId: msgId,
          toolResults: (resolvedMsg.toolCalls || []).map(tc => ({
            id: tc.id,
            name: tc.name,
            response: tc.responsePayload || { executed: false, reason: tc.resultSummary || 'Resolved.' },
          })),
        });
        await streamGeminiTurn(updatedSess, payload);
      }
    },
    [activeSession, buildPayloadHistory, isStreaming, streamGeminiTurn]
  );

  const handleSlashExecution = useCallback(
    (rawInput: string): boolean => {
      const parsed = parseSlashCommand(rawInput);
      if (!parsed) return false;
      const { command, args } = parsed;

      if (command === '/help') {
        const lines = [
          '### Peakus CLI Reference',
          ...CLI_SLASH_COMMANDS.map(c => `- \`${c.usage}\` — ${c.description}`),
          '',
          'Context mentions: `@notes`, `@tasks`, `@todos`, `@stats`',
          'Shortcuts: `↑/↓` history · `Ctrl+C` abort stream · `Ctrl+L` clear · `Ctrl+V` paste image',
        ];
        appendSystemMessage(lines.join('\n'));
        return true;
      }

      if (command === '/clear' || command === '/home') {
        handleClearTranscript();
        return true;
      }

      if (command === '/new') {
        handleCreateSession();
        return true;
      }

      if (command === '/attach') {
        fileInputRef.current?.click();
        return true;
      }

      if (command === '/key') {
        if (!args) {
          onOpenCliConfig?.();
          appendSystemMessage('Opened **Settings → CLI Config** to manage your saved BYOK Gemini keys.');
          return true;
        }
        const lower = args.toLowerCase();
        if (lower === 'list' || lower === 'ls') {
          const vault = loadCliSavedKeysState();
          if (vault.keys.length === 0) {
            appendSystemMessage('No saved BYOK keys yet. Run `/key <label> <api_key>` or open **Settings → CLI Config**.');
            return true;
          }
          const lines = vault.keys.map((k, idx) => {
            const mark = vault.activeKeyId === k.id ? ' *(active)*' : '';
            return `- **${idx + 1}. ${k.label}** — \`${maskGeminiKey(k.key)}\`${mark}`;
          });
          appendSystemMessage(`Saved local BYOK keys (${vault.keys.length}):\n${lines.join('\n')}`);
          return true;
        }
        if (lower.startsWith('use ')) {
          const target = args.slice(4).trim();
          const vault = loadCliSavedKeysState();
          if (target.toLowerCase() === 'server' || target.toLowerCase() === 'none' || target.toLowerCase() === 'off') {
            saveCliSavedKeysState(selectSavedCliKey(vault, null));
            setApiKey('');
            appendSystemMessage('Switched to default server key (saved keys kept locally).');
            return true;
          }
          const num = Number(target);
          const match =
            Number.isInteger(num) && num >= 1 && num <= vault.keys.length
              ? vault.keys[num - 1]
              : vault.keys.find(k => k.label.toLowerCase() === target.toLowerCase());
          if (!match) {
            appendSystemMessage(`No saved key matching "${target}". Run \`/key list\` to see saved keys.`, {
              isError: true,
            });
            return true;
          }
          saveCliSavedKeysState(selectSavedCliKey(vault, match.id));
          setApiKey(match.key);
          appendSystemMessage(`Activated saved key **${match.label}** (\`${maskGeminiKey(match.key)}\`).`);
          return true;
        }
        if (lower === 'clear' || lower === 'reset' || lower === 'off') {
          clearCliApiKey();
          setApiKey('');
          appendSystemMessage('Switched back to server key. Saved keys remain in **Settings → CLI Config**.');
          return true;
        }
        const parts = args.split(/\s+/);
        const rawKey = parts.length >= 2 ? parts[parts.length - 1] : args;
        const label = parts.length >= 2 ? parts.slice(0, -1).join(' ') : undefined;
        if (!isPlausibleGeminiKey(rawKey)) {
          appendSystemMessage('That key looks malformed (expected 20+ non-whitespace characters).', {
            isError: true,
          });
          return true;
        }
        const vault = loadCliSavedKeysState();
        const res = upsertSavedCliKey(vault, { label, key: rawKey });
        if (!res.saved) {
          appendSystemMessage(res.error || 'Unable to save API key.', { isError: true });
          return true;
        }
        saveCliSavedKeysState(res.state);
        setApiKey(res.saved.key);
        appendSystemMessage(
          `Saved BYOK Gemini key **${res.saved.label}** locally (\`${maskGeminiKey(res.saved.key)}\`). Never synced to cloud.`
        );
        return true;
      }

      if (command === '/model') {
        if (!args) {
          setModelMenuOpen(prev => !prev);
          return true;
        }
        const resolved = resolveModelAlias(args);
        if (!resolved) {
          appendSystemMessage(
            `Unknown model "${args}". Available: ${CLI_MODELS.map(m => m.label).join(', ')}`,
            { isError: true }
          );
          return true;
        }
        handleSelectModel(resolved);
        appendSystemMessage(`Switched model to \`${getCliModelMeta(resolved).label}\`.`);
        return true;
      }

      if (command === '/think') {
        const upper = args.toUpperCase();
        if (!args) {
          appendSystemMessage(
            `Supported think levels for \`${activeModelMeta.label}\`: ${supportedThinkLevels.join(', ')}`
          );
          return true;
        }
        const sanitized = sanitizeThinkLevel(activeSession.modelId, upper);
        handleSelectThinkLevel(sanitized);
        if (sanitized !== upper) {
          appendSystemMessage(
            `\`${upper}\` is unsupported on \`${activeModelMeta.label}\`; clamped to \`${sanitized}\`.`
          );
        } else {
          appendSystemMessage(`Think level set to \`${sanitized}\`.`);
        }
        return true;
      }

      if (command === '/system') {
        if (!args) {
          onOpenCliConfig?.();
          appendSystemMessage('Opened **Settings → CLI Config** to customize system instructions.');
          return true;
        }
        const curCfg = loadCliConfig();
        const savedMatch = (curCfg.savedInstructions || []).find(
          s => s.name.toLowerCase() === args.toLowerCase()
        );
        if (savedMatch) {
          saveCliConfig(selectSavedInstruction(curCfg, savedMatch.id));
          appendSystemMessage(`Activated saved instruction **${savedMatch.name}**.`);
          return true;
        }
        const presetMatch = CLI_SYSTEM_PRESETS.find(
          p => p.id.toLowerCase() === args.toLowerCase() || p.label.toLowerCase() === args.toLowerCase()
        );
        if (presetMatch && presetMatch.id !== 'custom') {
          saveCliConfig({
            ...curCfg,
            systemPresetId: presetMatch.id,
            activeSavedInstructionId: null,
            customSystemPrompt: presetMatch.prompt,
          });
          appendSystemMessage(`System instruction preset set to **${presetMatch.label}**.`);
        } else {
          saveCliConfig({
            ...curCfg,
            systemPresetId: 'custom',
            activeSavedInstructionId: null,
            customSystemPrompt: args,
          });
          appendSystemMessage('Updated custom system instruction.');
        }
        return true;
      }

      if (command === '/web') {
        const explicit =
          args.toLowerCase() === 'on'
            ? true
            : args.toLowerCase() === 'off'
            ? false
            : undefined;
        const nextVal = handleToggleWebSearch(explicit);
        appendSystemMessage(`Google Search grounding **${nextVal ? 'ON' : 'OFF'}**.`);
        return true;
      }

      if (command === '/export') {
        handleExportTranscript(args.toLowerCase() === 'notes' ? 'notes' : 'download');
        return true;
      }

      appendSystemMessage(`Unknown command \`${command}\`. Run \`/help\` for valid commands.`, {
        isError: true,
      });
      return true;
    },
    [
      activeSession.modelId,
      appendSystemMessage,
      handleClearTranscript,
      handleCreateSession,
      handleExportTranscript,
      handleSelectModel,
      handleSelectThinkLevel,
      handleToggleWebSearch,
      onOpenCliConfig,
      supportedThinkLevels,
      updateActiveSession,
    ]
  );

  const handleSubmitPrompt = useCallback(
    async (explicitPrompt?: string) => {
      if (isStreaming) return;
      const raw = (explicitPrompt !== undefined ? explicitPrompt : inputValue).trim();
      if (!raw && attachments.length === 0) return;

      fireBriefPulse(setLaunchPulseActive, 440);
      if (explicitPrompt === undefined) {
        setInputValue('');
      }
      setHistoryCursor(-1);
      setAutocompleteIdx(0);

      if (raw.startsWith('/') && attachments.length === 0) {
        resetMascotIdle();
        const handled = handleSlashExecution(raw);
        if (handled) {
          updateActiveSession(sess => ({
            ...sess,
            history: [raw, ...sess.history.filter(h => h !== raw)].slice(0, 50),
          }));
          return;
        }
      }

      const { contextPrefix, attachedMentions } = buildWorkspaceContextBlock(raw, {
        notes,
        tasks,
        todos,
        todayFocusMs,
        streakCount,
        timerSettings,
      });

      const currentAtts = [...attachments];
      setAttachments([]);

      const userMsgId = createCliId('usr');
      const userMsg: CliMessage = {
        id: userMsgId,
        role: 'user',
        text: raw || `(Sent ${currentAtts.length} attachment${currentAtts.length > 1 ? 's' : ''})`,
        attachments: currentAtts.map(({ base64Data: _omit, ...meta }) => meta),
        mentions: attachedMentions.length > 0 ? attachedMentions : undefined,
        createdAt: Date.now(),
      };
      if (currentAtts.length > 0) {
        attachmentsMapRef.current.set(userMsgId, currentAtts);
      }

      const nextSession: CliSession = {
        ...activeSession,
        updatedAt: Date.now(),
        title:
          activeSession.messages.length === 0 && raw
            ? raw.slice(0, 22).trim() || activeSession.title
            : activeSession.title,
        history: raw
          ? [raw, ...activeSession.history.filter(h => h !== raw)].slice(0, 50)
          : activeSession.history,
        messages: [...activeSession.messages, userMsg],
      };

      setWorkspace(prev => ({
        ...prev,
        sessions: prev.sessions.map(s => (s.id === nextSession.id ? nextSession : s)),
      }));

      const fullPromptText = `${contextPrefix}${raw || 'Please inspect the attached files.'}`;
      const payload = buildPayloadHistory(activeSession, {
        text: fullPromptText,
        attachments: currentAtts,
      });
      await streamGeminiTurn(nextSession, payload);
    },
    [
      activeSession,
      attachments,
      buildPayloadHistory,
      handleSlashExecution,
      inputValue,
      isStreaming,
      notes,
      resetMascotIdle,
      streakCount,
      streamGeminiTurn,
      tasks,
      timerSettings,
      todayFocusMs,
      todos,
      updateActiveSession,
    ]
  );

  const handleRetryLastTurn = useCallback(async () => {
    if (isStreaming) return;
    const msgs = activeSession.messages;
    let lastUserIdx = -1;
    for (let i = msgs.length - 1; i >= 0; i -= 1) {
      if (msgs[i].role === 'user') {
        lastUserIdx = i;
        break;
      }
    }
    if (lastUserIdx < 0) return;

    const lastUserMsg = msgs[lastUserIdx];
    const priorMessages = msgs.slice(0, lastUserIdx);
    const trimmedMessages = msgs.slice(0, lastUserIdx + 1);
    const cachedAtts = attachmentsMapRef.current.get(lastUserMsg.id) || [];

    fireBriefPulse(setLaunchPulseActive, 440);

    const { contextPrefix } = buildWorkspaceContextBlock(lastUserMsg.text, {
      notes,
      tasks,
      todos,
      todayFocusMs,
      streakCount,
      timerSettings,
    });

    const priorSession: CliSession = {
      ...activeSession,
      messages: priorMessages,
    };
    const nextSession: CliSession = {
      ...activeSession,
      updatedAt: Date.now(),
      messages: trimmedMessages,
    };

    setWorkspace(prev => ({
      ...prev,
      sessions: prev.sessions.map(s => (s.id === nextSession.id ? nextSession : s)),
    }));

    const fullPromptText = `${contextPrefix}${lastUserMsg.text || 'Please inspect the attached files.'}`;
    const payload = buildPayloadHistory(priorSession, {
      text: fullPromptText,
      attachments: cachedAtts,
    });
    await streamGeminiTurn(nextSession, payload);
  }, [
    activeSession,
    buildPayloadHistory,
    isStreaming,
    notes,
    streakCount,
    streamGeminiTurn,
    tasks,
    timerSettings,
    todayFocusMs,
    todos,
  ]);

  const slashSuggestions = useMemo(() => getSlashSuggestions(inputValue), [inputValue]);
  const mentionSuggestions = useMemo(() => getMentionSuggestions(inputValue), [inputValue]);
  const activeAutocompleteMode =
    slashSuggestions.length > 0 ? 'slash' : mentionSuggestions.length > 0 ? 'mention' : null;

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && isStreaming) {
      e.preventDefault();
      abortControllerRef.current?.abort();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      handleClearTranscript();
      return;
    }

    if (activeAutocompleteMode === 'slash') {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAutocompleteIdx(i => (i + 1) % slashSuggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAutocompleteIdx(i => (i - 1 + slashSuggestions.length) % slashSuggestions.length);
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        const picked = slashSuggestions[autocompleteIdx % slashSuggestions.length];
        if (picked) setInputValue(`${picked.command} `);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setInputValue('');
        return;
      }
    }

    if (activeAutocompleteMode === 'mention') {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAutocompleteIdx(i => (i + 1) % mentionSuggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAutocompleteIdx(i => (i - 1 + mentionSuggestions.length) % mentionSuggestions.length);
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        const picked = mentionSuggestions[autocompleteIdx % mentionSuggestions.length];
        if (picked) setInputValue(prev => insertMentionToken(prev, picked.tag));
        return;
      }
    }

    if (e.key === 'ArrowUp' && !inputValue.includes('\n')) {
      const nextIdx = historyCursor + 1;
      if (nextIdx < activeSession.history.length) {
        e.preventDefault();
        setHistoryCursor(nextIdx);
        setInputValue(activeSession.history[nextIdx]);
      }
      return;
    }

    if (e.key === 'ArrowDown' && !inputValue.includes('\n') && historyCursor >= 0) {
      e.preventDefault();
      const nextIdx = historyCursor - 1;
      setHistoryCursor(nextIdx);
      setInputValue(nextIdx < 0 ? '' : activeSession.history[nextIdx]);
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmitPrompt();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const files: File[] = [];
    for (const item of items) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      processFiles(files);
    }
  };

  const latestMetrics = useMemo(() => {
    for (let i = activeSession.messages.length - 1; i >= 0; i--) {
      const m = activeSession.messages[i];
      if (m.role === 'assistant' && (m.usage || m.latencyMs)) {
        return { usage: m.usage, latencyMs: m.latencyMs };
      }
    }
    return { usage: undefined, latencyMs: undefined };
  }, [activeSession.messages]);

  return (
    <div
      id="peakusCliPopover"
      data-testid="peakusCliWindowContent"
      className={`cli-shell ${isDraggingFiles ? 'is-drag-over' : ''} ${animationsDisabled ? 'no-anim' : ''}`}
      onDragOver={e => {
        e.preventDefault();
        setIsDraggingFiles(true);
      }}
      onDragLeave={() => setIsDraggingFiles(false)}
      onDrop={e => {
        e.preventDefault();
        setIsDraggingFiles(false);
        if (e.dataTransfer?.files?.length) {
          processFiles(e.dataTransfer.files);
        }
      }}
    >
      {!animationsDisabled && <span className="cli-boot-scan" aria-hidden="true" />}

      <AnimatePresence>
        {isDraggingFiles && (
          <motion.div
            key="cli-drop-overlay"
            className="cli-drop-overlay"
            initial={animationsDisabled ? false : { opacity: 0, scale: 0.985 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={animationsDisabled ? undefined : { opacity: 0, scale: 0.985 }}
            transition={{ duration: 0.16 }}
            aria-hidden="true"
          >
            <div className="cli-drop-overlay-inner">
              <Icon name="paperclip" />
              <span>Drop images, PDFs, audio, or source files to attach</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Minimal Header Bar: Recent activity + small New chat button + utilities */}
      <div className="cli-tabs-bar cli-top-bar" aria-label="CLI actions">
        <div className="cli-top-left">
          {activeSession.messages.length > 0 && (
            <button
              type="button"
              className="cli-ghost-btn cli-back-btn"
              aria-label="Back to recent activity"
              title="Back to welcome & recent activity"
              onClick={handleCreateSession}
            >
              ‹ Recent
            </button>
          )}
          <button
            type="button"
            className="cli-new-btn"
            aria-label="New chat"
            title="New chat (/new)"
            onClick={handleCreateSession}
          >
            <Icon name="plus" />
            <span>New</span>
          </button>
          {activeSession.messages.length > 0 && (
            <span className="cli-active-chat-label" title={activeSession.title}>
              {activeSession.title}
            </span>
          )}
        </div>

        <div className="cli-top-utils">
          <button
            type="button"
            className="cli-ghost-btn"
            aria-label="Clear transcript"
            title="Clear transcript (Ctrl+L)"
            onClick={handleClearTranscript}
          >
            Clear
          </button>
          <button
            type="button"
            className="cli-ghost-btn"
            aria-label="Export transcript to Markdown"
            title="Export Markdown (/export)"
            onClick={() => handleExportTranscript('download')}
          >
            Export
          </button>
          {onOpenCliConfig && (
            <button
              type="button"
              data-testid="cliOpenConfigBtn"
              className="cli-ghost-btn"
              aria-label="Open CLI Config in Settings"
              title="Open CLI Config in Settings"
              onClick={onOpenCliConfig}
            >
              Config
            </button>
          )}
        </div>
      </div>

      {/* Terminal Output Transcript */}
      <div ref={scrollRef} className="cli-transcript" role="log" aria-live="polite" onScroll={handleTranscriptScroll}>
        {clearSweepSeq > 0 && !animationsDisabled && (
          <span key={`sweep-${clearSweepSeq}`} className="cli-clear-sweep" aria-hidden="true" />
        )}
        <AnimatePresence initial={false}>
          {activeSession.messages.length === 0 && !isStreaming ? (
            <CliFastfetchHome
              key={`cli-welcome-home-${activeSession.id}-${fastfetchReplayKey}`}
              data={fastfetchData}
              animationsDisabled={animationsDisabled}
              needsKeySetup={!apiKey && !serverKeyConfigured}
              sessions={workspace.sessions}
              activeSessionId={activeSession.id}
              onSelectSession={id => {
                if (!isStreaming) {
                  setWorkspace(prev => ({ ...prev, activeSessionId: id }));
                }
              }}
              onDeleteSession={id => {
                if (!isStreaming) {
                  handleCloseSession(id);
                }
              }}
              onRunSlash={cmd => handleSlashExecution(cmd)}
              onPrefillPrompt={promptText => {
                setInputValue(promptText);
                inputRef.current?.focus({ preventScroll: true });
              }}
              onOpenCliConfig={onOpenCliConfig}
              onAttachFile={() => fileInputRef.current?.click()}
            />
          ) : null}

          {activeSession.messages.map(msg => {
            const entryMotion = animationsDisabled
              ? {}
              : msg.role === 'user'
              ? {
                  initial: { opacity: 0, x: -10, y: 4 },
                  animate: { opacity: 1, x: 0, y: 0 },
                  transition: { duration: 0.2, ease: [0.22, 1, 0.36, 1] as const },
                }
              : {
                  initial: { opacity: 0, y: 10 },
                  animate: { opacity: 1, y: 0 },
                  transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const },
                };

            if (msg.role === 'system') {
              if (msg.kind === 'fastfetch') {
                return null;
              }
              return (
                <motion.div
                  key={msg.id}
                  {...entryMotion}
                  className={`cli-entry cli-entry-system ${msg.isError ? 'is-error' : ''}`}
                >
                  <span className="cli-sys-sigil" aria-hidden="true">
                    {msg.isError ? '!' : '#'}
                  </span>
                  <div className="cli-entry-body">
                    {renderTextSegment(msg.text)}
                    {msg.errorCta === 'set-key' && onOpenCliConfig && (
                      <button
                        type="button"
                        className="cli-inline-cta"
                        onClick={onOpenCliConfig}
                      >
                        Open Settings → CLI Config
                      </button>
                    )}
                  </div>
                </motion.div>
              );
            }

            if (msg.role === 'user') {
              return (
                <motion.div key={msg.id} {...entryMotion} className="cli-entry cli-entry-user">
                  <span className="cli-prompt-sigil" aria-hidden="true">
                    ›
                  </span>
                  <div className="cli-entry-body">
                    <div className="cli-user-text">{msg.text}</div>
                    {((msg.attachments && msg.attachments.length > 0) ||
                      (msg.mentions && msg.mentions.length > 0)) && (
                      <div className="cli-msg-meta-row">
                        {msg.mentions?.map(tag => (
                          <span key={tag} className="cli-meta-tag">
                            {tag}
                          </span>
                        ))}
                        {msg.attachments?.map(att => (
                          <span key={att.id} className="cli-meta-tag is-file">
                            {att.name} ({formatBytes(att.size)})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            }

            const blocks = parseTerminalBlocks(msg.text);
            const thoughtOpen = Boolean(expandedThoughts[msg.id]);

            return (
              <motion.div key={msg.id} {...entryMotion} className="cli-entry cli-entry-assistant">
                <span className="cli-ast-sigil" aria-hidden="true">
                  ◆
                </span>
                <div className="cli-entry-body">
                  {msg.thoughtText && (
                    <div className="cli-thought-box">
                      <button
                        type="button"
                        className="cli-thought-toggle"
                        aria-expanded={thoughtOpen}
                        onClick={() =>
                          setExpandedThoughts(prev => ({ ...prev, [msg.id]: !thoughtOpen }))
                        }
                      >
                        <span>
                          <span className={`cli-thought-caret ${thoughtOpen ? 'is-open' : ''}`}>▸</span>{' '}
                          Thinking trace
                        </span>
                        {msg.usage?.thoughtsTokens ? (
                          <span className="cli-thought-tokens">{msg.usage.thoughtsTokens} tok</span>
                        ) : null}
                      </button>
                      <AnimatePresence initial={false}>
                        {thoughtOpen && (
                          <motion.pre
                            className="cli-thought-pre"
                            initial={animationsDisabled ? false : { opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={animationsDisabled ? undefined : { opacity: 0, height: 0 }}
                            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                          >
                            {msg.thoughtText}
                          </motion.pre>
                        )}
                      </AnimatePresence>
                    </div>
                  )}

                  {blocks.map((blk, bIdx) => {
                    if (blk.type === 'text') {
                      return <React.Fragment key={bIdx}>{renderTextSegment(blk.content)}</React.Fragment>;
                    }
                    const copyId = `${msg.id}-${bIdx}`;
                    const isCopied = copiedKey === copyId;
                    const isSavedNote = savedNoteKey === copyId;
                    return (
                      <div key={bIdx} className={`cli-code-card ${isCopied ? 'is-copied' : ''} ${isSavedNote ? 'is-saved-note' : ''}`}>
                        <div className="cli-code-head">
                          <span className="cli-code-lang">{blk.language || 'code'}</span>
                          <div className="cli-code-actions">
                            <button
                              type="button"
                              className={`cli-code-btn ${isCopied ? 'is-copied' : ''}`}
                              onClick={() => handleCopyCode(copyId, blk.content)}
                            >
                              {isCopied ? '✓ Copied' : 'Copy'}
                            </button>
                            <button
                              type="button"
                              className={`cli-code-btn ${isSavedNote ? 'is-saved' : ''}`}
                              onClick={() => {
                                actions.onAppendToNotes(`\`\`\`${blk.language}\n${blk.content}\n\`\`\``);
                                setSavedNoteKey(copyId);
                                setTimeout(() => setSavedNoteKey(cur => (cur === copyId ? null : cur)), 1600);
                                onToast('Snippet saved to Quick Notes');
                              }}
                            >
                              {isSavedNote ? '✓ Saved' : 'Save to Notes'}
                            </button>
                          </div>
                        </div>
                        <pre className="cli-code-pre">
                          <code>{blk.content}</code>
                        </pre>
                      </div>
                    );
                  })}

                  {msg.toolCalls && msg.toolCalls.length > 0 && (
                    <div className="cli-tool-list">
                      {msg.toolCalls.map(call => (
                        <motion.div
                          key={call.id}
                          initial={animationsDisabled ? false : { opacity: 0, scale: 0.98, y: 6 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          transition={{ duration: 0.2 }}
                          className={`cli-tool-card is-${call.status}`}
                        >
                          <div className="cli-tool-head">
                            <span className="cli-tool-name">Action: {call.name}</span>
                            <span className={`cli-tool-status is-${call.status}`}>
                              {call.status}
                            </span>
                          </div>
                          {call.args && Object.keys(call.args).length > 0 && (
                            <pre className="cli-tool-args">{JSON.stringify(call.args, null, 2)}</pre>
                          )}
                          {call.status === 'pending' ? (
                            <div className="cli-tool-confirm-row">
                              <span className="cli-tool-prompt">Allow Peakus workspace change?</span>
                              <button
                                type="button"
                                className="cli-primary-btn"
                                disabled={isStreaming}
                                onClick={() => handleResolveToolCall(msg.id, call, 'approved')}
                              >
                                Allow (y)
                              </button>
                              <button
                                type="button"
                                className="cli-util-btn"
                                disabled={isStreaming}
                                onClick={() => handleResolveToolCall(msg.id, call, 'rejected')}
                              >
                                Deny (n)
                              </button>
                            </div>
                          ) : call.resultSummary ? (
                            <div className="cli-tool-result">{call.resultSummary}</div>
                          ) : null}
                        </motion.div>
                      ))}
                    </div>
                  )}

                  {msg.groundingSources && msg.groundingSources.length > 0 && (
                    <motion.div
                      initial={animationsDisabled ? false : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2 }}
                      className="cli-sources-box"
                    >
                      <span className="cli-sources-label">Sources</span>
                      <div className="cli-sources-list">
                        {msg.groundingSources.map((src, sIdx) => (
                          <motion.a
                            key={sIdx}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="cli-source-link"
                            initial={animationsDisabled ? false : { opacity: 0, x: -4 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ duration: 0.16, delay: animationsDisabled ? 0 : sIdx * 0.04 }}
                          >
                            [{sIdx + 1}] {src.title}
                          </motion.a>
                        ))}
                      </div>
                    </motion.div>
                  )}

                  {!isStreaming &&
                    msg.role === 'assistant' &&
                    msg.id === activeSession.messages[activeSession.messages.length - 1]?.id && (
                      <span className="cli-cursor is-resting" aria-hidden="true" />
                    )}

                  {msg.role === 'assistant' && msg.text && !isStreaming && (
                    <div className="cli-msg-actions">
                      <button
                        type="button"
                        className={`cli-msg-act-btn ${copiedKey === `msg-${msg.id}` ? 'is-done' : ''}`}
                        aria-label="Copy response"
                        title={copiedKey === `msg-${msg.id}` ? 'Copied' : 'Copy'}
                        onClick={() => handleCopyCode(`msg-${msg.id}`, msg.text)}
                      >
                        {copiedKey === `msg-${msg.id}` ? (
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        ) : (
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                          </svg>
                        )}
                      </button>
                      <button
                        type="button"
                        className={`cli-msg-act-btn ${savedNoteKey === `msg-${msg.id}` ? 'is-done' : ''}`}
                        aria-label="Save response to Quick Notes"
                        title={savedNoteKey === `msg-${msg.id}` ? 'Saved to Notes' : 'Save to Notes'}
                        onClick={() => {
                          actions.onAppendToNotes(msg.text);
                          setSavedNoteKey(`msg-${msg.id}`);
                          setTimeout(() => setSavedNoteKey(cur => (cur === `msg-${msg.id}` ? null : cur)), 1600);
                          onToast('Response saved to Quick Notes');
                        }}
                      >
                        {savedNoteKey === `msg-${msg.id}` ? (
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        ) : (
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <polyline points="14 2 14 8 20 8" />
                            <line x1="12" y1="18" x2="12" y2="12" />
                            <line x1="9" y1="15" x2="15" y2="15" />
                          </svg>
                        )}
                      </button>
                      {msg.id === activeSession.messages[activeSession.messages.length - 1]?.id &&
                        activeSession.messages.some(m => m.role === 'user') && (
                          <button
                            type="button"
                            className="cli-msg-act-btn"
                            aria-label="Regenerate response"
                            title="Retry"
                            onClick={() => handleRetryLastTurn()}
                          >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                              <polyline points="3 3 3 8 8 8" />
                            </svg>
                          </button>
                        )}
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })}

          {isStreaming && (
            <motion.div
              key="cli-streaming-live"
              initial={animationsDisabled ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
              className="cli-entry cli-entry-assistant is-streaming"
            >
              <span className="cli-ast-sigil is-pulsing" aria-hidden="true">
                ◆
              </span>
              <div className="cli-entry-body">
                {streamThought && (
                  <div className="cli-thought-box is-live">
                    <div className="cli-thought-toggle">
                      <span>
                        <span className="cli-spinner-glyph" aria-hidden="true">
                          {BRAILLE_SPINNER_FRAMES[spinnerIdx]}
                        </span>{' '}
                        {thinkingVerb}...
                      </span>
                    </div>
                    <pre className="cli-thought-pre">{streamThought}</pre>
                  </div>
                )}
                {streamText ? (
                  <div className="cli-stream-live-text">
                    {renderTextSegment(streamText)}
                    <span className="cli-cursor is-inline" aria-hidden="true" />
                  </div>
                ) : (
                  <div className="cli-streaming-wait">
                    <span className="cli-spinner-glyph" aria-hidden="true">
                      {BRAILLE_SPINNER_FRAMES[spinnerIdx]}
                    </span>
                    <span className="cli-streaming-shimmer">
                      {streamPhaseLabel || `${thinkingVerb}...`}
                    </span>
                    {activeSession.webSearchEnabled && (
                      <span className="cli-radar-dots" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </span>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {showScrollJump && (
            <motion.div
              className="cli-scroll-jump-wrap"
              initial={animationsDisabled ? false : { opacity: 0, y: 8, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={animationsDisabled ? undefined : { opacity: 0, y: 6, scale: 0.9 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            >
              <button
                type="button"
                className="cli-scroll-jump-btn"
                aria-label="Scroll to latest message"
                title="Jump to latest"
                onClick={scrollToBottomSmooth}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <polyline points="19 12 12 19 5 12" />
                </svg>
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Pending Attachments Strip */}
      <AnimatePresence>
        {attachments.length > 0 && (
          <motion.div
            className="cli-att-strip"
            data-testid="cliAttachmentStrip"
            initial={animationsDisabled ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={animationsDisabled ? undefined : { opacity: 0, height: 0 }}
            transition={{ duration: 0.16 }}
          >
            <AnimatePresence>
              {attachments.map(att => (
                <motion.div
                  key={att.id}
                  layout={!animationsDisabled}
                  initial={animationsDisabled ? false : { opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={animationsDisabled ? undefined : { opacity: 0, scale: 0.85 }}
                  transition={{ duration: 0.15 }}
                  className="cli-att-chip"
                >
                  <span>{att.name}</span>
                  <span className="cli-att-size">{formatBytes(att.size)}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${att.name}`}
                    onClick={() => setAttachments(prev => prev.filter(a => a.id !== att.id))}
                  >
                    ×
                  </button>
                </motion.div>
              ))}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Composer + Integrated Bottom Control Dock */}
      <div className="cli-composer-wrap">
        <AnimatePresence>
          {activeAutocompleteMode === 'slash' && (
            <motion.div
              key="ac-slash"
              initial={animationsDisabled ? false : { opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={animationsDisabled ? undefined : { opacity: 0, y: 6, scale: 0.98 }}
              transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
              className="cli-autocomplete"
              role="listbox"
              aria-label="Slash command suggestions"
            >
              {slashSuggestions.map((item, idx) => (
                <button
                  key={item.command}
                  type="button"
                  role="option"
                  aria-selected={idx === autocompleteIdx % slashSuggestions.length}
                  className={`cli-ac-item ${idx === autocompleteIdx % slashSuggestions.length ? 'is-active' : ''}`}
                  onClick={() => {
                    setInputValue(`${item.command} `);
                    inputRef.current?.focus();
                  }}
                >
                  <span className="cli-ac-cmd">{item.usage}</span>
                  <span className="cli-ac-desc">{item.description}</span>
                </button>
              ))}
            </motion.div>
          )}

          {activeAutocompleteMode === 'mention' && (
            <motion.div
              key="ac-mention"
              initial={animationsDisabled ? false : { opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={animationsDisabled ? undefined : { opacity: 0, y: 6, scale: 0.98 }}
              transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
              className="cli-autocomplete"
              role="listbox"
              aria-label="Context mention suggestions"
            >
              {mentionSuggestions.map((item, idx) => (
                <button
                  key={item.tag}
                  type="button"
                  role="option"
                  aria-selected={idx === autocompleteIdx % mentionSuggestions.length}
                  className={`cli-ac-item ${idx === autocompleteIdx % mentionSuggestions.length ? 'is-active' : ''}`}
                  onClick={() => {
                    setInputValue(prev => insertMentionToken(prev, item.tag));
                    inputRef.current?.focus();
                  }}
                >
                  <span className="cli-ac-cmd">{item.tag}</span>
                  <span className="cli-ac-desc">{item.description}</span>
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        <div className="cli-composer-row">
          <CliMascot state={mascotState} animationsDisabled={animationsDisabled} />

          <div
            className={`cli-composer-card ${isStreaming ? 'is-streaming' : ''} ${
              isTyping ? 'is-typing' : ''
            } ${isInputFocused ? 'is-focused' : ''} ${
              launchPulseActive ? 'is-launching' : ''
            }`}
          >
            <div className="cli-composer-box">
              <span className="cli-sigil-slot" aria-hidden="true">
                {keystrokeSeq > 0 && !animationsDisabled && (
                  <span key={`rip-${keystrokeSeq}`} className="cli-sigil-ripple" />
                )}
                <span
                  key={animationsDisabled ? 'sigil' : `sigil-${keystrokeSeq}`}
                  className={`cli-prompt-sigil ${isStreaming ? 'is-streaming' : ''} ${
                    keystrokeSeq > 0 && isTyping ? 'is-keystroke' : ''
                  } ${launchPulseActive ? 'is-launching' : ''}`}
                >
                  ›
                </span>
              </span>
              <div className="cli-input-wrap">
                <textarea
                  ref={inputRef}
                  data-testid="cliPromptInput"
                  value={inputValue}
                  onFocus={() => setIsInputFocused(true)}
                  onBlur={() => setIsInputFocused(false)}
                  onChange={e => {
                    setInputValue(e.target.value);
                    setAutocompleteIdx(0);
                    triggerMascotListening();
                    if (!animationsDisabled) {
                      setIsTyping(true);
                      setKeystrokeSeq(n => n + 1);
                      if (typingTimerRef.current !== null) {
                        window.clearTimeout(typingTimerRef.current);
                      }
                      typingTimerRef.current = window.setTimeout(() => {
                        setIsTyping(false);
                        typingTimerRef.current = null;
                      }, 420);
                    }
                  }}
                  onKeyDown={handleInputKeyDown}
                  onPaste={handlePaste}
                  placeholder="Ask anything, /help, or @notes @tasks..."
                  rows={1}
                  className="cli-input"
                  aria-label="Peakus CLI prompt"
                />
                {keystrokeSeq > 0 && isTyping && !animationsDisabled && (
                  <span
                    key={`trace-${keystrokeSeq}`}
                    className="cli-keystroke-trace"
                    aria-hidden="true"
                  />
                )}
              </div>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              accept="image/*,.pdf,.txt,.md,.json,.csv,.ts,.tsx,.js,.jsx,.py,.java,.cpp,.c,.rs,.go,.html,.css,audio/*"
              onChange={e => {
                if (e.target.files?.length) {
                  processFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />

            <div className="cli-composer-actions">
              <button
                type="button"
                data-testid="cliAttachBtn"
                className="cli-icon-btn"
                aria-label="Attach file"
                title="Attach image, PDF, audio, or code (/attach)"
                onClick={() => fileInputRef.current?.click()}
              >
                <Icon name="paperclip" />
              </button>
              {isStreaming ? (
                <button
                  type="button"
                  data-testid="cliStopBtn"
                  className="cli-danger-btn"
                  onClick={() => abortControllerRef.current?.abort()}
                >
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="cliSendBtn"
                  className={`cli-primary-btn ${inputValue.trim() ? 'is-ready' : ''}`}
                  onClick={() => handleSubmitPrompt()}
                >
                  Run ↵
                </button>
              )}
            </div>
          </div>

          {/* Favourable Bottom Control Bar: Model Switcher, Think Modes, Web Search */}
          <div className="cli-composer-dock" data-testid="cliComposerDock">
            <div className="cli-model-wrap" ref={modelWrapRef}>
              <button
                type="button"
                data-testid="cliModelButton"
                className={`cli-ctrl-btn ${modelMenuOpen ? 'is-open' : ''} ${
                  modelSwitchedActive ? 'is-model-switched' : ''
                }`}
                aria-haspopup="listbox"
                aria-expanded={modelMenuOpen}
                onClick={() => setModelMenuOpen(v => !v)}
              >
                <span className="cli-ctrl-val">{activeModelMeta.shortLabel}</span>
                <span className={`cli-chevron-anim ${modelMenuOpen ? 'is-open' : ''}`}>
                  <Icon name="chevronUp" />
                </span>
              </button>

              <AnimatePresence>
                {modelMenuOpen && (
                  <motion.div
                    initial={animationsDisabled ? false : { opacity: 0, y: 8, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={animationsDisabled ? undefined : { opacity: 0, y: 6, scale: 0.97 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    className="cli-dropdown is-upward"
                    role="listbox"
                    aria-label="Select Model"
                  >
                    {CLI_MODELS.map((m, mIdx) => {
                      const selected = m.id === activeSession.modelId;
                      return (
                        <motion.button
                          key={m.id}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          className={`cli-dropdown-item ${selected ? 'is-selected' : ''}`}
                          initial={animationsDisabled ? false : { opacity: 0, x: -6 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ duration: 0.14, delay: animationsDisabled ? 0 : mIdx * 0.025 }}
                          onClick={() => handleSelectModel(m.id)}
                        >
                          <div className="cli-dropdown-row">
                            <span className="cli-dropdown-name">{m.label}</span>
                            <span className={`cli-dropdown-tag ${m.paidKeyRecommended ? 'is-paid' : ''}`}>
                              {m.badge}
                            </span>
                          </div>
                          <div className="cli-dropdown-desc">{m.description}</div>
                        </motion.button>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="cli-think-wrap" ref={thinkWrapRef}>
              <button
                type="button"
                data-testid="cliThinkTrigger"
                className={`cli-ctrl-btn cli-think-trigger ${thinkMenuOpen ? 'is-open' : ''}`}
                aria-haspopup="listbox"
                aria-expanded={thinkMenuOpen}
                aria-label="Select thinking level"
                onClick={() => setThinkMenuOpen(v => !v)}
              >
                <span className="cli-think-bars is-mini" aria-hidden="true">
                  {[0, 1, 2, 3].map(barIdx => {
                    const activeRank = Math.max(
                      1,
                      Math.min(4, ALL_THINK_LEVELS.indexOf(activeSession.thinkLevel))
                    );
                    return (
                      <span
                        key={barIdx}
                        className={`cli-think-bar b-${barIdx + 1} ${barIdx < activeRank ? 'is-on' : ''}`}
                      />
                    );
                  })}
                </span>
                <span className="cli-ctrl-val">
                  {THINK_LEVEL_LABELS[activeSession.thinkLevel]?.short || activeSession.thinkLevel}
                </span>
                <span className={`cli-chevron-anim ${thinkMenuOpen ? 'is-open' : ''}`}>
                  <Icon name="chevronUp" />
                </span>
              </button>

              <AnimatePresence>
                {thinkMenuOpen && (
                  <motion.div
                    initial={animationsDisabled ? false : { opacity: 0, y: 10, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={animationsDisabled ? undefined : { opacity: 0, y: 8, scale: 0.95 }}
                    transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                    className="cli-think-popover"
                    role="listbox"
                    aria-label="Thinking Level"
                  >
                    <div className="cli-think-pop-head">
                      <span className="cli-think-pop-title">Thinking effort</span>
                      <span className="cli-think-pop-model">{activeModelMeta.shortLabel}</span>
                    </div>
                    <div className="cli-think-pop-list">
                      {ALL_THINK_LEVELS.map((lvl, lIdx) => {
                        const supported = supportedThinkLevels.includes(lvl);
                        const active = activeSession.thinkLevel === lvl;
                        const info = THINK_LEVEL_LABELS[lvl];
                        const barCount = Math.max(1, Math.min(4, lIdx));
                        return (
                          <motion.button
                            key={lvl}
                            type="button"
                            data-testid={`cliThink-${lvl}`}
                            role="option"
                            disabled={!supported}
                            aria-selected={active}
                            className={`cli-think-option ${active ? 'is-selected' : ''} ${
                              !supported ? 'is-disabled' : ''
                            }`}
                            initial={animationsDisabled ? false : { opacity: 0, y: 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.14, delay: animationsDisabled ? 0 : lIdx * 0.025 }}
                            onClick={() => supported && handleSelectThinkLevel(lvl)}
                          >
                            <span className="cli-think-bars" aria-hidden="true">
                              {[0, 1, 2, 3].map(barIdx => (
                                <span
                                  key={barIdx}
                                  className={`cli-think-bar b-${barIdx + 1} ${
                                    supported && barIdx < (lvl === 'MINIMAL' ? 1 : barCount)
                                      ? 'is-on'
                                      : ''
                                  }`}
                                />
                              ))}
                            </span>
                            <span className="cli-think-option-body">
                              <span className="cli-think-option-top">
                                <span className="cli-think-option-name">{info.short}</span>
                                {!supported && <span className="cli-think-na">n/a</span>}
                              </span>
                              <span className="cli-think-option-desc">
                                {supported ? info.hint : `Unavailable on ${activeModelMeta.shortLabel}`}
                              </span>
                            </span>
                            {active && (
                              <span className="cli-think-check" aria-hidden="true">
                                ✓
                              </span>
                            )}
                          </motion.button>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <button
              type="button"
              data-testid="cliWebToggle"
              aria-pressed={activeSession.webSearchEnabled}
              title="Toggle Web Search grounding (/web)"
              className={`cli-ctrl-btn ${activeSession.webSearchEnabled ? 'is-accent is-web-on' : ''} ${
                isStreaming && activeSession.webSearchEnabled ? 'is-web-searching' : ''
              } ${webFlippedActive ? 'is-web-flipped' : ''}`}
              onClick={() => handleToggleWebSearch()}
            >
              <span className="cli-web-globe">
                <Icon name="globe" />
              </span>
              <span>Web</span>
            </button>

            <div className="cli-dock-metrics" data-testid="cliStatusBar">
              <span>
                {latestMetrics.usage?.totalTokens ? `${latestMetrics.usage.totalTokens} tok` : '0 tok'}
              </span>
              {latestMetrics.latencyMs ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{latestMetrics.latencyMs}ms</span>
                </>
              ) : null}
            </div>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
};
