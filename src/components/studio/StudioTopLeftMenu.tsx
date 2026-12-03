import React from 'react';
import { closeSheet, openSheetId } from './panelStore';
import { openStudio } from '../../shell/StudioToolsHost';
import { MenuPanel } from '../menuKit/MenuPanel';
import { BookMenuItems, type BookMenuItem, type ResolvedBookMenu } from '../menuKit/BookMenuItems';
import { MENU_BOOK } from '../menuKit/book';

export interface StudioTopLeftMenuProps {
  projectName: string;
  onOpenSessions?: () => void;
  onSaveProject?: () => void;
  onOpenExport?: () => void;
  onClearCanvas?: () => void;
  onOpenSettings?: () => void;
}

/** Main menu (Menu button): Save, Projects, Export, Settings, Help, and Clear drawing on its own row. Replay and Display moved to the View menu (owner 2026-12-02). */
export const StudioTopLeftMenu: React.FC<StudioTopLeftMenuProps> = ({
  projectName,
  onOpenSessions,
  onSaveProject: _onSaveProject,
  onOpenExport,
  onClearCanvas,
  onOpenSettings,
}) => {
  const values: Record<string, unknown> = {
    projectName: projectName || 'Drawing Canvas',
  };

  const base: ResolvedBookMenu | null = MENU_BOOK.getState('project', values);
  if (!base) throw new Error('StudioTopLeftMenu: menu book state "project" is missing.');

  const prepared: ResolvedBookMenu = {
    ...base,
    items: base.items.map(sourceItem => {
      const ids:Record<string,string>={settings:'project-settings',save:'project-save',projects:'project-projects',export:'project-export','clay-studio':'project-clay',help:'project-help','clear-drawing':'project-clear'};
      const item={...sourceItem,testId:ids[sourceItem.id]};
      if (item.id === 'projects' && !onOpenSessions) return { ...item, disabled: true };
      if (item.id === 'export' && !onOpenExport) return { ...item, disabled: true };
      if (item.id === 'clear-drawing' && !onClearCanvas) return { ...item, disabled: true };
      return item;
    }),
  };

  const handleTarget = (target: string, item: BookMenuItem) => {
    switch (target) {
      case 'settings-look':
      case 'project.open_settings':
        if (onOpenSettings) onOpenSettings();
        else openSheetId('settings');
        return;
      case 'project.save':
        closeSheet();
        window.dispatchEvent(new Event('zd:quick-save'));
        return;
      case 'projects':
      case 'project.open_projects':
        if (!onOpenSessions) throw new Error('StudioTopLeftMenu: onOpenSessions callback is unavailable.');
        closeSheet();
        onOpenSessions();
        return;
      case 'export':
      case 'project.open_export':
        if (!onOpenExport) throw new Error('StudioTopLeftMenu: onOpenExport callback is unavailable.');
        closeSheet();
        onOpenExport();
        return;
      case 'clay-bar':
      case 'project.open_clay':
        closeSheet();
        openStudio('clay');
        return;
      case 'help':
      case 'project.open_help':
        openSheetId('help');
        return;
      case 'clear-drawing-alert':
      case 'project.clear_drawing':
        if (!onClearCanvas) throw new Error('StudioTopLeftMenu: onClearCanvas callback is unavailable.');
        closeSheet();
        onClearCanvas();
        return;
      default:
        throw new Error(`StudioTopLeftMenu: unexpected action or destination "${target}" at ${item.bookId}.`);
    }
  };

  return (
    <MenuPanel
      sheetId="project"
      resolved={prepared}
      trigger="top-project"
      onNavigate={go => handleTarget(go, { id: go, bookId: `project.${go}`, kind: 'row', words: '' })}
    >
      <BookMenuItems
        items={prepared.items}
        resolved={prepared}
        onAction={(action, _value, itm) => handleTarget(action, itm)}
        onNavigate={(go, itm) => handleTarget(go, itm)}
      />
    </MenuPanel>
  );
};
