/**
 * ProjectSessionModal — public API preserved for all existing callers.
 *
 * Rendering delegates to ProjectsBookPanel (menu book + MenuFrame kit lifecycle).
 * All real callbacks, file inputs, and storage utilities are preserved.
 * MenuDialog / MenuAction / MenuChoices are no longer used here.
 *
 * Codex integration notes:
 *  - onImportFile must receive handleLoadProject in App.tsx (D03 fix).
 *  - theme prop is accepted but ignored; the kit reads editor colour tokens.
 *  - When Codex adds 'projects' to SheetId in panelStore.ts, ProjectsBookPanel
 *    can be switched to MenuPanel to gain the full panelStore sheet lifecycle.
 */
import React from 'react';
import { ProjectsBookPanel } from './ProjectsBookPanel';
import type { SavedProjectSession } from '../types';
import type { SaveFolderResult } from '../core/platformBridge';

interface ProjectSessionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveSession: (name: string) => Promise<void>;
  onLoadSession: (session: SavedProjectSession) => Promise<void>;
  onSaveToFolder?: (name?: string) => Promise<SaveFolderResult | null>;
  onExportFile: () => void;
  onImportFile: (file: File) => void;
  onOpenRocketFile?: (fileOrSource: File | { url: string; name: string }) => Promise<boolean> | void;
  theme?: 'light' | 'dark';
  activeProjectName: string;
}

export const ProjectSessionModal: React.FC<ProjectSessionModalProps> = ({
  isOpen,
  onClose,
  onSaveSession,
  onLoadSession,
  onSaveToFolder,
  onExportFile,
  onImportFile,
  onOpenRocketFile,
  activeProjectName,
  // theme intentionally unused; kit reads editor colour tokens
}) => (
  <ProjectsBookPanel
    isOpen={isOpen}
    onClose={onClose}
    activeProjectName={activeProjectName}
    onSaveSession={onSaveSession}
    onLoadSession={onLoadSession}
    onSaveToFolder={onSaveToFolder}
    onExportFile={onExportFile}
    onImportFile={onImportFile}
    onOpenRocketFile={onOpenRocketFile}
  />
);
