import React, {useEffect, useMemo, useRef} from 'react';
import type {StudioEngine} from '../core/studioEngine';
import {useMenuPlace} from '../shell/menuPlace';
import {useDismissibleSurface} from '../hooks/useDismissibleSurface';
import {BookMenuItems, type BookMenuItem, type ResolvedBookMenu} from './menuKit/BookMenuItems';
import {MENU_BOOK} from './menuKit/book';
import {MenuFrame} from './menuKit/MenuFrame';
import {useStudioLightControls} from './useStudioLightControls';

interface SimpleSceneIlluminationModalProps {
  engine: StudioEngine | null;
  isOpen: boolean;
  onClose: () => void;
  theme?: 'light' | 'dark';
  onResolvedChange?: (resolved: ResolvedBookMenu) => void;
}

const initialMenu = MENU_BOOK.getState('studio-lights');
if (!initialMenu) throw new Error('SimpleSceneIlluminationModal: missing studio-lights menu book state.');

export const SimpleSceneIlluminationModal: React.FC<SimpleSceneIlluminationModalProps> = ({
  engine, isOpen, onClose, theme = 'dark', onResolvedChange,
}) => {
  const surfaceRef = useRef<HTMLElement>(null);
  const light = useStudioLightControls(engine, isOpen);
  const {intensity,shadowSoftness,color,direction,preset} = light.values;
  // Owner 2026-11-17: with a sky on, this lamp is the sky's sun (studioEngine.ts isSkySunLinked); a one-line note says so.
  const skyOn = Boolean(isOpen && engine && engine.getSkySavedState().preset !== 'off');

  const resolved = useMemo<ResolvedBookMenu>(() => {
    const result = MENU_BOOK.getState('studio-lights', {intensity,shadowSoftness,color,direction,preset,skyOn});
    if (!result) throw new Error('SimpleSceneIlluminationModal: missing studio-lights menu book state.');
    return result;
  },[intensity,shadowSoftness,color,direction,preset,skyOn]);

  useEffect(()=>{onResolvedChange?.(resolved);},[onResolvedChange,resolved]);
  useMenuPlace(surfaceRef,isOpen);
  useDismissibleSurface({isOpen,onClose,surfaceRef,ignoreSelector:'[data-shell-trigger],[data-pro-rail-button],[data-bottom-dock-button],.zd-applayout-bar,[data-keep-panels]'});

  const onAction=(action:string,value:unknown,item:BookMenuItem)=>{
    if(!engine)return;
    if(!light.onAction(action,value))throw new Error(`SimpleSceneIlluminationModal: no handler for ${action} (${item.bookId}).`);
  };
  const renderWidget=(item:BookMenuItem)=>{
    if(item.widget!=='light-direction')throw new Error(`SimpleSceneIlluminationModal: unsupported widget "${item.widget}".`);
    return light.renderLightBall(item);
  };

  if(!isOpen)return null;
  const items=resolved.items.map(item=>({...item,widget:item.id==='light-direction'?'light-direction':item.widget,disabled:!engine}));
  return <MenuFrame ref={surfaceRef} bookId={resolved.id} menuId={resolved.menuId} testId="panel-studio-lights"
    bookValues={resolved.values} title={resolved.title} icon={resolved.icon} surface={resolved.surface} onClose={onClose}>
    <div className="m-content" data-theme={theme}>
      <BookMenuItems items={items} resolved={resolved} onAction={onAction}
        onNavigate={go=>{throw new Error(`SimpleSceneIlluminationModal: unexpected navigation "${go}".`);}}
        renderWidget={renderWidget}/>
    </div>
  </MenuFrame>;
};
