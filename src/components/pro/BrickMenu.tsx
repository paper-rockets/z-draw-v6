import React, { useRef } from 'react';
import { useMenuPlace } from '../../shell/menuPlace';
import { BookMenuItems, type BookMenuItem, type ResolvedBookMenu } from '../menuKit/BookMenuItems';
import { MenuFrame } from '../menuKit/MenuFrame';

interface BrickMenuProps {
  menu: ResolvedBookMenu;
  testId?: string;
  closeTestId?: string;
  onClose: () => void;
  onAction: (action: string, value: unknown, item: BookMenuItem) => void;
  onNavigate: (go: string, item: BookMenuItem) => void;
}

/** A small menu that opens beside a placed toolbar brick (Tools list, Where you draw): shared frame, placed by the shared menu placer. */
export const BrickMenu: React.FC<BrickMenuProps> = ({ menu, testId, closeTestId, onClose, onAction, onNavigate }) => {
  const ref = useRef<HTMLElement>(null);
  useMenuPlace(ref, true);
  return (
    <MenuFrame ref={ref} bookId={menu.id} menuId={menu.menuId} title={menu.title} icon={menu.icon} surface={menu.surface}
      bookValues={menu.values} testId={testId} closeTestId={closeTestId} onClose={onClose}>
      <div className="m-content">
        <BookMenuItems items={menu.items} resolved={menu} onAction={onAction} onNavigate={onNavigate} />
      </div>
    </MenuFrame>
  );
};
