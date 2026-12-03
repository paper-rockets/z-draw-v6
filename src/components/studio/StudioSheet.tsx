import React from 'react';
import { SheetId } from './panelStore';
import { ShellPanel } from '../../shell/ShellPanel';

/**
 * Sheets now share the shell's single panel frame: a floating panel on tablet and
 * desktop, a bottom sheet resting on the dock on phones. Tapping the canvas
 * dismisses without leaving a mark.
 */
interface StudioSheetProps {
  id: Exclude<SheetId, null>;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  theme?: 'light' | 'dark';
  /** Kept for callers; the shell frame sizes itself to the space available. */
  tall?: boolean;
  compact?: boolean;
  anchor?: 'left' | 'right';
}

export const StudioSheet: React.FC<StudioSheetProps> = ({
  id,
  title,
  subtitle,
  children,
  compact = false,
  tall = false,
  anchor = 'left',
}) => (
  <ShellPanel
    id={id}
    title={title}
    subtitle={subtitle}
    anchor={anchor}
    size={compact ? 'standard' : 'wide'}
    short={!tall}
  >
    <div className="zd-legacy">{children}</div>
  </ShellPanel>
);
