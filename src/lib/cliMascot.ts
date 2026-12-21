export type CliMascotState = 'idle' | 'listening' | 'thinking' | 'done' | 'error';

export const CLI_MASCOT_LISTENING_TIMEOUT_MS = 1500;
export const CLI_MASCOT_ERROR_TIMEOUT_MS = 3000;
export const CLI_MASCOT_DONE_TIMEOUT_MS = 2800;

export const CLI_MASCOT_GIFS: Record<CliMascotState, string> = {
  idle: 'https://files.catbox.moe/bqvmpa.gif',
  listening: 'https://files.catbox.moe/yrithk.gif',
  thinking: 'https://files.catbox.moe/kruj25.gif',
  done: 'https://files.catbox.moe/ak4sp9.gif',
  error: 'https://files.catbox.moe/nwiyd4.gif',
};

export const CLI_MASCOT_META: Record<CliMascotState, { label: string; ariaLabel: string }> = {
  idle: {
    label: 'idle',
    ariaLabel: 'CLI mascot is idle and waiting for input',
  },
  listening: {
    label: 'listening',
    ariaLabel: 'CLI mascot is listening while you type',
  },
  thinking: {
    label: 'thinking',
    ariaLabel: 'CLI mascot is thinking while generating a response',
  },
  done: {
    label: 'done',
    ariaLabel: 'CLI mascot finished generating the response',
  },
  error: {
    label: 'error',
    ariaLabel: 'CLI mascot detected an error or invalid command',
  },
};

export function getMascotResetDelayMs(state: CliMascotState): number | null {
  switch (state) {
    case 'listening':
      return CLI_MASCOT_LISTENING_TIMEOUT_MS;
    case 'error':
      return CLI_MASCOT_ERROR_TIMEOUT_MS;
    case 'done':
      return CLI_MASCOT_DONE_TIMEOUT_MS;
    case 'idle':
    case 'thinking':
    default:
      return null;
  }
}

export function getAllMascotGifUrls(): string[] {
  return Object.values(CLI_MASCOT_GIFS);
}
