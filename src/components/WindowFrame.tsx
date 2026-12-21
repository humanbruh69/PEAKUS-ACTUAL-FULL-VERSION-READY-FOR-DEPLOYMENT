import React, { useLayoutEffect, useRef } from 'react';
import { Rnd } from 'react-rnd';
import { animate, motion } from 'framer-motion';
import {
  detectSnapZone,
  type SnapZone,
  type ToolWindowId,
  type WindowBounds,
  type WindowState,
} from '../lib/windowManager';

interface WindowFrameProps {
  windowState: WindowState;
  title: string;
  iconName: string;
  badge?: string;
  headerExtra?: React.ReactNode;
  minWidth: number;
  minHeight: number;
  zIndex: number;
  isFocused: boolean;
  isMobile: boolean;
  isMobileActive: boolean;
  viewportW: number;
  animationsDisabled?: boolean;
  onFocus: (id: ToolWindowId) => void;
  onMinimize: (id: ToolWindowId) => void;
  onToggleMaximize: (id: ToolWindowId) => void;
  onClose: (id: ToolWindowId) => void;
  onSnapPreviewChange: (zone: SnapZone) => void;
  onDragStopCommit: (id: ToolWindowId, x: number, y: number, snapZone: SnapZone) => void;
  onResizeStopCommit: (id: ToolWindowId, bounds: WindowBounds) => void;
  framelessCli?: boolean;
  className?: string;
  children: React.ReactNode;
}

const WINDOW_SPRING = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 28,
  mass: 0.85,
};

function extractClientCoords(e: unknown): { clientX: number; clientY: number } | null {
  if (!e || typeof e !== 'object') return null;
  const ev = e as {
    clientX?: number;
    clientY?: number;
    touches?: ArrayLike<{ clientX: number; clientY: number }>;
    changedTouches?: ArrayLike<{ clientX: number; clientY: number }>;
  };
  if (typeof ev.clientX === 'number' && typeof ev.clientY === 'number') {
    return { clientX: ev.clientX, clientY: ev.clientY };
  }
  if (ev.touches && ev.touches.length > 0) {
    return { clientX: ev.touches[0].clientX, clientY: ev.touches[0].clientY };
  }
  if (ev.changedTouches && ev.changedTouches.length > 0) {
    return { clientX: ev.changedTouches[0].clientX, clientY: ev.changedTouches[0].clientY };
  }
  return null;
}

export const WindowFrame: React.FC<WindowFrameProps> = ({
  windowState,
  title,
  badge,
  headerExtra,
  minWidth,
  minHeight,
  zIndex,
  isFocused,
  isMobile,
  isMobileActive,
  viewportW,
  animationsDisabled = false,
  onFocus,
  onMinimize,
  onToggleMaximize,
  onClose,
  onSnapPreviewChange,
  onDragStopCommit,
  onResizeStopCommit,
  framelessCli = false,
  className = '',
  children,
}) => {
  const dragStartOriginRef = useRef<{ x: number; y: number } | null>(null);
  const hasDraggedRef = useRef(false);
  const lastSnapZoneRef = useRef<SnapZone>(null);
  const frameRef = useRef<HTMLElement | null>(null);
  const prevSnapshotRef = useRef<{
    snapZone: SnapZone;
    isMaximized: boolean;
    bounds: WindowBounds;
  }>({
    snapZone: windowState.snapZone,
    isMaximized: windowState.isMaximized,
    bounds: windowState.bounds,
  });

  // Animate edge-snaps and maximize/restore transitions using Framer Motion spring (420 / 28)
  useLayoutEffect(() => {
    const prev = prevSnapshotRef.current;
    const snapOrMaxChanged =
      prev.snapZone !== windowState.snapZone || prev.isMaximized !== windowState.isMaximized;

    if (snapOrMaxChanged && frameRef.current && !animationsDisabled && !isMobile) {
      const dx = prev.bounds.x - windowState.bounds.x;
      const dy = prev.bounds.y - windowState.bounds.y;
      const offsetX = Math.max(-160, Math.min(160, dx * 0.35));
      const offsetY = Math.max(-120, Math.min(120, dy * 0.35));

      const controls = animate(
        frameRef.current,
        {
          x: [offsetX, 0],
          y: [offsetY, 0],
          scale: [0.955, 1],
        },
        WINDOW_SPRING
      );

      prevSnapshotRef.current = {
        snapZone: windowState.snapZone,
        isMaximized: windowState.isMaximized,
        bounds: windowState.bounds,
      };
      return () => controls.stop();
    }

    prevSnapshotRef.current = {
      snapZone: windowState.snapZone,
      isMaximized: windowState.isMaximized,
      bounds: windowState.bounds,
    };
  }, [
    windowState.snapZone,
    windowState.isMaximized,
    windowState.bounds,
    animationsDisabled,
    isMobile,
  ]);

  if (!windowState.isOpen || windowState.isMinimized) return null;

  // Peakus CLI always opens in full screen irrespective of desktop, tablet, or mobile
  if (framelessCli) {
    if (isMobile && !isMobileActive) return null;

    return (
      <motion.section
        ref={frameRef}
        className={`${isMobile ? 'mobile-window-panel ' : ''}cli-fullscreen-panel window-frame ${
          isFocused ? 'is-focused' : ''
        } is-cli-frameless ${className}`.trim()}
        data-testid={`window-${windowState.id}`}
        data-window-id={windowState.id}
        data-focused={isFocused ? 'true' : 'false'}
        data-fullscreen="true"
        role="dialog"
        aria-label={title}
        style={{ zIndex: isMobile ? 30 : zIndex }}
        initial={animationsDisabled ? false : { opacity: 0, scale: 0.985, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={animationsDisabled ? undefined : { opacity: 0, scale: 0.985, y: 10 }}
        transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.85 }}
        onMouseDown={() => onFocus(windowState.id)}
      >
        <div
          className={`window-titlebar ${isMobile ? 'is-mobile ' : ''}is-cli-frameless`}
          data-testid={`windowTitlebar-${windowState.id}`}
        >
          <span className="cli-frameless-brand">{title}</span>
          <div className="window-titlebar-right window-no-drag">
            <div className="win-dots-controls">
              <button
                type="button"
                className="win-dot-btn is-min"
                data-testid={`windowMin-${windowState.id}`}
                aria-label={`Minimize ${title}`}
                title={isMobile ? 'Minimize' : 'Minimize to dock'}
                onClick={e => {
                  e.stopPropagation();
                  onMinimize(windowState.id);
                }}
              />
              <button
                type="button"
                className="win-dot-btn is-close"
                data-testid={`windowClose-${windowState.id}`}
                aria-label={`Close ${title}`}
                title={isMobile ? 'Close' : 'Close (Esc)'}
                onClick={e => {
                  e.stopPropagation();
                  onClose(windowState.id);
                }}
              />
            </div>
          </div>
        </div>

        <div className="window-content-host">{children}</div>
      </motion.section>
    );
  }

  // On mobile, only the currently selected active non-minimized tab panel is visible
  if (isMobile) {
    if (!isMobileActive) return null;

    return (
      <motion.section
        className={`mobile-window-panel window-frame is-focused ${className}`.trim()}
        data-testid={`window-${windowState.id}`}
        data-window-id={windowState.id}
        role="dialog"
        aria-label={title}
        style={{ zIndex }}
        initial={animationsDisabled ? false : { opacity: 0, y: 20, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={animationsDisabled ? undefined : { opacity: 0, y: 18, scale: 0.96 }}
        transition={WINDOW_SPRING}
        onMouseDown={() => onFocus(windowState.id)}
      >
        <div
          className="window-titlebar is-mobile is-slim"
          data-testid={`windowTitlebar-${windowState.id}`}
        >
          <div className="win-dots-controls window-no-drag">
            <button
              type="button"
              className="win-dot-btn is-close"
              data-testid={`windowClose-${windowState.id}`}
              aria-label={`Close ${title}`}
              title="Close"
              onClick={e => {
                e.stopPropagation();
                onClose(windowState.id);
              }}
            />
            <button
              type="button"
              className="win-dot-btn is-min"
              data-testid={`windowMin-${windowState.id}`}
              aria-label={`Minimize ${title}`}
              title="Minimize"
              onClick={e => {
                e.stopPropagation();
                onMinimize(windowState.id);
              }}
            />
          </div>

          <div className="win-slim-center" aria-hidden="true">
            <span className="win-slim-title">{title}</span>
            {badge && <span className="win-slim-badge">{badge}</span>}
          </div>

          <div className="window-titlebar-right window-no-drag">
            {headerExtra && <div className="window-header-extra">{headerExtra}</div>}
          </div>
        </div>

        <div className="window-content-host">{children}</div>
      </motion.section>
    );
  }

  const { bounds, isMaximized } = windowState;

  return (
    <Rnd
      size={{ width: bounds.width, height: bounds.height }}
      position={{ x: bounds.x, y: bounds.y }}
      minWidth={minWidth}
      minHeight={minHeight}
      bounds="window"
      dragHandleClassName="window-titlebar"
      cancel=".window-no-drag, button, input, textarea, select, [contenteditable='true']"
      disableDragging={isMaximized}
      enableResizing={framelessCli ? false : !isMaximized}
      style={{
        zIndex,
        display: 'flex',
        flexDirection: 'column',
      }}
      onMouseDown={() => onFocus(windowState.id)}
      onDragStart={(_e, d) => {
        onFocus(windowState.id);
        dragStartOriginRef.current = { x: d.x, y: d.y };
        hasDraggedRef.current = false;
        lastSnapZoneRef.current = null;
        onSnapPreviewChange(null);
      }}
      onDrag={(e, d) => {
        const origin = dragStartOriginRef.current;
        if (origin && (Math.abs(d.x - origin.x) > 3 || Math.abs(d.y - origin.y) > 3)) {
          hasDraggedRef.current = true;
        }
        const coords = extractClientCoords(e);
        if (!coords) return;
        const zone = hasDraggedRef.current
          ? detectSnapZone(coords.clientX, coords.clientY, viewportW)
          : null;
        if (zone !== lastSnapZoneRef.current) {
          lastSnapZoneRef.current = zone;
          onSnapPreviewChange(zone);
        }
      }}
      onDragStop={(e, d) => {
        const coords = extractClientCoords(e);
        const zone = hasDraggedRef.current
          ? coords
            ? detectSnapZone(coords.clientX, coords.clientY, viewportW)
            : lastSnapZoneRef.current
          : null;
        dragStartOriginRef.current = null;
        hasDraggedRef.current = false;
        lastSnapZoneRef.current = null;
        onSnapPreviewChange(null);
        onDragStopCommit(windowState.id, d.x, d.y, zone);
      }}
      onResizeStart={() => {
        onFocus(windowState.id);
      }}
      onResizeStop={(_e, _direction, ref, _delta, position) => {
        onResizeStopCommit(windowState.id, {
          x: position.x,
          y: position.y,
          width: ref.offsetWidth,
          height: ref.offsetHeight,
        });
      }}
    >
      <motion.section
        ref={frameRef}
        className={`window-frame ${isFocused ? 'is-focused' : ''} ${
          isMaximized ? 'is-maximized' : ''
        } ${windowState.snapZone ? `is-snapped-${windowState.snapZone}` : ''} ${
          framelessCli ? 'is-cli-frameless' : ''
        } ${className}`.trim()}
        data-testid={`window-${windowState.id}`}
        data-window-id={windowState.id}
        data-focused={isFocused ? 'true' : 'false'}
        data-snap-zone={windowState.snapZone || 'none'}
        role="dialog"
        aria-label={title}
        initial={animationsDisabled ? false : { opacity: 0, scale: 0.88, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={animationsDisabled ? undefined : { opacity: 0, scale: 0.88, y: 16 }}
        transition={WINDOW_SPRING}
      >
        {framelessCli ? (
          <div
            className="window-titlebar is-cli-frameless"
            data-testid={`windowTitlebar-${windowState.id}`}
          >
            <span className="cli-frameless-brand">{title}</span>
            <div className="window-titlebar-right window-no-drag">
              <div className="win-dots-controls">
                <button
                  type="button"
                  className="win-dot-btn is-min"
                  data-testid={`windowMin-${windowState.id}`}
                  aria-label={`Minimize ${title}`}
                  title="Minimize to dock"
                  onClick={e => {
                    e.stopPropagation();
                    onMinimize(windowState.id);
                  }}
                />
                <button
                  type="button"
                  className="win-dot-btn is-close"
                  data-testid={`windowClose-${windowState.id}`}
                  aria-label={`Close ${title}`}
                  title="Close (Esc)"
                  onClick={e => {
                    e.stopPropagation();
                    onClose(windowState.id);
                  }}
                />
              </div>
            </div>
          </div>
        ) : (
          <div
            className="window-titlebar is-slim"
            data-testid={`windowTitlebar-${windowState.id}`}
            onDoubleClick={e => {
              if ((e.target as HTMLElement)?.closest('.window-no-drag')) return;
              onToggleMaximize(windowState.id);
            }}
          >
            <div className="win-dots-controls window-no-drag">
              <button
                type="button"
                className="win-dot-btn is-close"
                data-testid={`windowClose-${windowState.id}`}
                aria-label={`Close ${title}`}
                title="Close (Esc)"
                onClick={e => {
                  e.stopPropagation();
                  onClose(windowState.id);
                }}
              />
              <button
                type="button"
                className="win-dot-btn is-min"
                data-testid={`windowMin-${windowState.id}`}
                aria-label={`Minimize ${title}`}
                title="Minimize to dock"
                onClick={e => {
                  e.stopPropagation();
                  onMinimize(windowState.id);
                }}
              />
              <button
                type="button"
                className="win-dot-btn is-max"
                data-testid={`windowMax-${windowState.id}`}
                aria-label={isMaximized ? `Restore ${title}` : `Maximize ${title}`}
                title={isMaximized ? 'Restore window' : 'Maximize window'}
                onClick={e => {
                  e.stopPropagation();
                  onToggleMaximize(windowState.id);
                }}
              />
            </div>

            <div className="win-slim-center" aria-hidden="true">
              <span className="win-slim-title">{title}</span>
              {badge && <span className="win-slim-badge">{badge}</span>}
            </div>

            <div className="window-titlebar-right window-no-drag">
              {headerExtra && <div className="window-header-extra">{headerExtra}</div>}
            </div>
          </div>
        )}

        <div className="window-content-host">{children}</div>
      </motion.section>
    </Rnd>
  );
};
