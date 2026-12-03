import React, { useState, useEffect, useCallback } from 'react';
import { Check, FileText, Eye, MoreHorizontal, RotateCw, Loader2, LayoutDashboard } from 'lucide-react';
import { ChevronDown, Layers, PenLine } from '../../icons/approvedIcons';
import { CloudCheck as LuCloudCheck, Box } from 'lucide-react';
import { FocusExit } from '../../shell/focusMode';
import { AppIcon } from '../common/AppIcon';
import { toggleSheet, closeSheet, useOpenSheet, openSheetId } from './panelStore';
import { CameraBookPanel } from '../pro/CameraBookPanel';
import { StudioTopLeftMenu } from './StudioTopLeftMenu';
import { AutoSaveStatus } from '../AutoSaveToast';
import type { NavigatorLayout } from '../TransformNavigator/JoystickNavigator';
import { haptics } from '../../utils/haptics';


interface StudioTopStripProps {
  engine?: import('../../core/studioEngine').StudioEngine | null;
  targetScope?: import('../../types').TransformTargetScope;
  /** Starts the guided tour (also in More tools > Help). */
  onOpenTour?: () => void;
  projectName: string;
  autoSaveStatus?: AutoSaveStatus;
  lastSavedTime?: Date | null;
  onRetrySave?: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  theme?: 'light' | 'dark';
  onOpenIllumination?: () => void;
  onOpenSessions?: () => void;
  onSaveProject?: () => void;
  onOpenExport?: () => void;
  onToggleTheme?: () => void;
  showGrid?: boolean;
  onToggleGrid?: () => void;
  showPlane?: boolean;
  onTogglePlane?: () => void;
  navigatorStyle?: NavigatorLayout;
  onNavigatorStyleChange?: (style: NavigatorLayout) => void;
  isGizmoActive?: boolean;
  onToggleGizmo?: () => void;
  onMoreOpenChange?: (open: boolean) => void;
  canvasFormat?: 'portrait' | 'square' | 'landscape' | 'custom';
  onCanvasFormatChange?: (format: 'portrait' | 'square' | 'landscape') => void;
  canvasWidth?: number;
  canvasHeight?: number;
  onCanvasSizeChange?: (width: number, height: number) => void;
  canvasTransparency?: number;
  canvasAppearance?: 'grid' | 'paper';
  onCanvasAppearanceChange?: (appearance: 'grid' | 'paper') => void;
  onCanvasTransparencyChange?: (transparency: number) => void;
  canvasColor?: string;
  onCanvasColorChange?: (color: string) => void;
  onClearCanvas?: () => void;
  /** Pen-only drawing is in force for this session. */
  isStylusDetected?: boolean;
}

export const StudioTopStrip: React.FC<StudioTopStripProps> = ({
  engine,
  targetScope,
  projectName,
  autoSaveStatus,
  lastSavedTime,
  onRetrySave,
  theme = 'dark',
  onOpenSessions,
  onSaveProject,
  onOpenExport,
  showGrid = true,
  onToggleGrid,
  showPlane = false,
  onTogglePlane,
  isGizmoActive,
  onToggleGizmo,
  onMoreOpenChange,
  canvasFormat,
  onCanvasFormatChange,
  canvasWidth,
  canvasHeight,
  onCanvasSizeChange,
  canvasTransparency,
  canvasAppearance,
  onCanvasAppearanceChange,
  onCanvasTransparencyChange,
  canvasColor,
  onCanvasColorChange,
  onClearCanvas,
  isStylusDetected = false,
}) => {
  const openSheet = useOpenSheet();
  

  const isCurrentlyFullscreen = (): boolean => {
    if (typeof document === 'undefined') return false;
    const doc = document as any;
    return Boolean(
      doc.fullscreenElement ||
      doc.webkitFullscreenElement ||
      doc.mozFullScreenElement ||
      doc.msFullscreenElement
    );
  };

  const [isFullscreen, setIsFullscreen] = useState(isCurrentlyFullscreen);
  const [simulatedFs, setSimulatedFs] = useState(false);
  const isFsActive = isFullscreen || simulatedFs;

  useEffect(() => {
    onMoreOpenChange?.(openSheet === 'camera');
  }, [openSheet, onMoreOpenChange]);

  // Full screen hides the phone's status bar, so the top safe area (camera hole) is not needed.
  useEffect(() => {
    const root = document.documentElement;
    if (isFullscreen) root.dataset.fullscreen = 'true';
    else delete root.dataset.fullscreen;
  }, [isFullscreen]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      const isFs = isCurrentlyFullscreen();
      setIsFullscreen(isFs);
      if (isFs) setSimulatedFs(false);
    };
    const events = ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange'];
    events.forEach((ev) => document.addEventListener(ev, handleFullscreenChange));
    return () => {
      events.forEach((ev) => document.removeEventListener(ev, handleFullscreenChange));
    };
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    const doc = document as any;
    const docEl = (document.documentElement || document.body) as any;
    const nativeFs = isCurrentlyFullscreen();

    if (!nativeFs && !simulatedFs) {
      let enteredNative = false;
      try {
        if (docEl.requestFullscreen) {
          await docEl.requestFullscreen({ navigationUI: 'hide' });
          enteredNative = true;
        } else if (docEl.webkitRequestFullscreen) {
          await docEl.webkitRequestFullscreen();
          enteredNative = true;
        } else if (docEl.webkitRequestFullScreen) {
          await docEl.webkitRequestFullScreen();
          enteredNative = true;
        } else if (docEl.mozRequestFullScreen) {
          await docEl.mozRequestFullScreen();
          enteredNative = true;
        } else if (docEl.msRequestFullscreen) {
          await docEl.msRequestFullscreen();
          enteredNative = true;
        }
      } catch (err) {
        console.warn('Native fullscreen request failed, falling back to simulated:', err);
      }
      if (!enteredNative) setSimulatedFs(true);
    } else {
      try {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
        else if (doc.webkitCancelFullScreen) await doc.webkitCancelFullScreen();
        else if (doc.mozCancelFullScreen) await doc.mozCancelFullScreen();
        else if (doc.msExitFullscreen) await doc.msExitFullscreen();
      } catch (err) {
        console.warn('Native fullscreen exit failed:', err);
      }
      setSimulatedFs(false);
    }
  }, [simulatedFs]);

  const tap = (fn: () => void) => () => {
    haptics.trigger('light');
    fn();
  };

  const name = projectName || 'Drawing Canvas';

  return (
    <>
      <FocusExit />
      <header className="zd-header studio-top-strip" data-theme={theme}>
        <div className="zd-header-left">
          {/* Owner 2026-10-30: no house and no project name here ("too much like Feather"). One plain cube
              button opens the Project menu, which now also has the Project board. */}
          <button
            type="button"
            data-testid="top-project"
            data-shell-trigger="true"
            data-active={openSheet === 'project' ? 'true' : 'false'}
            onClick={tap(() => toggleSheet('project'))}
            className="zd-btn zd-qhome zd-qcube"
            aria-expanded={openSheet === 'project'}
            aria-label={`Project menu: ${name}`}
            title={`Project: ${name}`}
          >
            <Box strokeWidth={1.35} />
          </button>

          <div className="zd-status" aria-live="polite">
            {autoSaveStatus === 'saving' && (
              <span key="saving" className="zd-status-item" data-state="saving">
                <Loader2 size={14} strokeWidth={2.2} className="motion-safe:animate-spin" />
                <span className="zd-header-copy">Saving…</span>
              </span>
            )}
            {(autoSaveStatus === 'saved' || autoSaveStatus === 'idle' || !autoSaveStatus) && (
              <span
                key="saved"
                className="zd-status-item"
                data-state="saved"
                title={lastSavedTime ? `All changes saved at ${lastSavedTime.toLocaleTimeString()}` : 'Changes are saved automatically on this device'}
              >
                {(<LuCloudCheck size={16} strokeWidth={1.25} />)}
                <span className="zd-header-copy">{lastSavedTime ? 'Saved' : 'Autosave on'}</span>
              </span>
            )}
            {autoSaveStatus === 'error' && (
              <button
                key="error"
                type="button"
                data-testid="top-retry-save"
                onClick={onRetrySave || onOpenSessions}
                className="zd-btn zd-status-retry zd-status-item"
                aria-live="assertive"
                title="Saving failed. Tap to try again."
              >
                <RotateCw size={14} strokeWidth={2.2} />
                <span className="zd-header-copy">Retry save</span>
              </button>
            )}
          </div>
        </div>

        
      </header>

      <StudioTopLeftMenu
        projectName={projectName}
        onOpenSessions={onOpenSessions}
        onSaveProject={onSaveProject}
        onOpenExport={onOpenExport}
        onClearCanvas={onClearCanvas}
        onOpenSettings={() => openSheetId('settings')}
      />

      {/* Owner 2026-12-02: the View button's menu (Camera and Show tabs) replaced the Display menu. */}
      <CameraBookPanel
        engine={engine ?? null}
        targetScope={targetScope}
        isGizmoActive={isGizmoActive}
        onToggleGizmo={onToggleGizmo}
        showGrid={showGrid}
        onToggleGrid={onToggleGrid}
      />
    </>
  );
};
