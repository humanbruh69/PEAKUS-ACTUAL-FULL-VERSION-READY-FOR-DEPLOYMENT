import React, { useEffect, useState } from 'react';
import {
  CLI_MASCOT_GIFS,
  CLI_MASCOT_META,
  getAllMascotGifUrls,
  type CliMascotState,
} from '../lib/cliMascot';

interface CliMascotProps {
  state: CliMascotState;
  animationsDisabled?: boolean;
}

export const CliMascot: React.FC<CliMascotProps> = ({
  state,
  animationsDisabled = false,
}) => {
  const [loadedUrls, setLoadedUrls] = useState<Record<string, boolean>>({});
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});
  const gifUrl = CLI_MASCOT_GIFS[state];
  const meta = CLI_MASCOT_META[state];
  const imgFailed = Boolean(failedUrls[gifUrl]);
  const imgReady = Boolean(loadedUrls[gifUrl]) && !imgFailed;

  useEffect(() => {
    if (typeof Image === 'undefined') return;
    getAllMascotGifUrls().forEach(url => {
      const preloader = new Image();
      preloader.referrerPolicy = 'no-referrer';
      preloader.onload = () => {
        setLoadedUrls(prev => (prev[url] ? prev : { ...prev, [url]: true }));
      };
      preloader.onerror = () => {
        setFailedUrls(prev => (prev[url] ? prev : { ...prev, [url]: true }));
      };
      preloader.src = url;
    });
  }, []);

  return (
    <div
      className={`cli-mascot-stage is-${state} ${animationsDisabled ? 'is-static' : ''}`}
      data-testid="cliMascot"
      data-mascot-state={state}
      role="status"
      aria-live="polite"
      aria-label={meta.ariaLabel}
      title={meta.ariaLabel}
    >
      <div className="cli-mascot-frame">
        {!imgReady && (
          <svg
            viewBox="0 0 32 32"
            className="cli-mascot-fallback"
            aria-hidden="true"
            fill="none"
          >
            <path
              d="M16 4L28 26H4L16 4Z"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <circle cx="13" cy="18" r="1.4" fill="currentColor" />
            <circle cx="19" cy="18" r="1.4" fill="currentColor" />
          </svg>
        )}
        {!imgFailed && (
          <img
            src={gifUrl}
            alt={meta.ariaLabel}
            referrerPolicy="no-referrer"
            className={`cli-mascot-img ${imgReady ? 'is-ready' : 'is-loading'}`}
            draggable={false}
            onLoad={() => setLoadedUrls(prev => (prev[gifUrl] ? prev : { ...prev, [gifUrl]: true }))}
            onError={() => setFailedUrls(prev => (prev[gifUrl] ? prev : { ...prev, [gifUrl]: true }))}
          />
        )}
      </div>
      <span className="cli-mascot-label">{meta.label}</span>
    </div>
  );
};
