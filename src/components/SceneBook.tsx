import React from 'react';
import {BookMenuItems,type BookMenuItem,type ResolvedBookMenu} from './menuKit/BookMenuItems';

/** Renders the current Scene book page inside the Scene panel's existing shared shell. */
export interface SceneBookProps {
  resolved:ResolvedBookMenu;
  items?:BookMenuItem[];
  onAction:(action:string,value:unknown,item:BookMenuItem,extra?:unknown)=>void;
  onNavigate:(go:string,item:BookMenuItem)=>void;
  renderWidget?:(item:BookMenuItem,resolved:ResolvedBookMenu)=>React.ReactNode;
}

export const SceneBook:React.FC<SceneBookProps>=({resolved,items=resolved.items,onAction,onNavigate,renderWidget})=>
  <BookMenuItems items={items} resolved={resolved} onAction={onAction} onNavigate={onNavigate} renderWidget={renderWidget}/>;
