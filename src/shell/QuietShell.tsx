import React from 'react';
import './layout-quiet.css';
import './layout-quiet-bottom.css';
import './layout-quiet-view.css';
import '@fontsource-variable/geist';
import './layout-quiet-look.css';
import './layout-quiet-strip.css';
import './layout-quiet-layers.css';
import './layout-quiet-mobile.css';
import './layout-quiet-v17.css';
import './menu-tokens.css';
import './menu-revamp.css';
import './interface-consistency.css';
import './menu-sizes.css';
import './menu-family.css';
import './selected-marks.css';
import './left-column-1030.css';
import './menu-notes-1021.css';
import './menu-system.css';
import './menu-frame.css';
import './bars-side.css';
import './menu-editor-colours.css';
import './barsSide';
import { useInterfaceConsistency } from './useInterfaceConsistency';

/** The sole main-screen shell. Shared styles and menu tokens load here. */
export const QuietShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  useInterfaceConsistency();
  return (
  <div className="zd-quiet-shell" data-testid="quiet-shell">
    {children}
  </div>
  );
};
