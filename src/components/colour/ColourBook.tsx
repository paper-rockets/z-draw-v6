import React, {useEffect, useMemo, useRef} from 'react';
import {BookMenuItems, type BookMenuItem, type ResolvedBookMenu} from '../menuKit/BookMenuItems';
import {MENU_BOOK} from '../menuKit/book';

export type ColourBookAction =
  | 'colour.apply'
  | 'colour.sample.screen'
  | 'colour.palette.previous' | 'colour.palette.next' | 'colour.favourite.toggle'
  | 'colour.finish' | 'colour.shine' | 'colour.metal' | 'colour.rocket_material'
  | 'colour.glow' | 'colour.glow.quality'
  | 'colour.model' | 'colour.oklch.lightness' | 'colour.oklch.chroma' | 'colour.oklch.hue'
  | 'colour.hsb.hue' | 'colour.hsb.saturation' | 'colour.hsb.brightness' | 'colour.hex' | 'colour.revert' | 'colour.copy.hex'
  | 'colour.looks.collection' | 'colour.looks.group' | 'look.line_shadows.toggle' | 'colour.looks.previous' | 'colour.looks.next'
  | 'colour.look.apply' | 'colour.look.favourite.toggle' | 'colour.look.target'
  | 'colour.brush3d.apply' | 'colour.brush3d.colour_set' | 'colour.brush3d.flight_speed'
  | 'colour.brush3d.wing_speed' | 'colour.brush3d.fullness' | 'colour.brush3d.grow_speed' | 'colour.brush3d.look' | 'colour.brush3d.water' | 'colour.brush3d.bank' | 'colour.brush3d.group'
  | 'colour.brush3d.wind_strength' | 'colour.brush3d.wind_direction' | 'colour.brush3d.sunlight.toggle'
  | 'colour.pattern' | 'colour.pattern.intensity' | 'colour.pattern.angle' | 'colour.pattern.contrast';

export type ColourBookDestination = 'colour' | 'colour-more' | 'precise' | 'material' | 'brushes' | 'pattern' | 'wind-light';
export type ColourBookWidget = 'ColourPicker' | 'colour-preview';

export interface ColourBookProps {
  /** A source state id such as colour, colour-precise-hsb, colour-material, or colour-3d-wind-light. */
  stateId: string;
  /** Live app/brush values merged over that state, keyed exactly as in the menu book. */
  values: Record<string, unknown>;
  /** Must route every book action to its real colour/material/brush implementation. */
  onAction: (action: ColourBookAction, value: unknown, item: BookMenuItem, extra?: unknown) => void;
  /** Must move to the requested page state; the caller owns navigation/back lifecycle. */
  onNavigate: (destination: ColourBookDestination, item: BookMenuItem) => void;
  /** Must render the existing real picker/preview widget. No synthetic widget fallback is provided. */
  renderWidget: (
    widget: ColourBookWidget,
    item: BookMenuItem,
    resolved: ResolvedBookMenu,
    dispatch: ColourBookProps['onAction'],
  ) => React.ReactNode;
  onExpandedChange?: (id: string, expanded: boolean) => void;
  /** Notifies the parent when the resolved book state/value signature changes. */
  onResolvedChange?: (resolved: ResolvedBookMenu) => void;
}

const ACTIONS = new Set<ColourBookAction>([
  'colour.apply','colour.sample.screen','colour.palette.previous','colour.palette.next','colour.favourite.toggle',
  'colour.finish','colour.shine','colour.metal','colour.rocket_material','colour.glow','colour.glow.quality',
  'colour.model','colour.oklch.lightness','colour.oklch.chroma','colour.oklch.hue','colour.hsb.hue',
  'colour.hsb.saturation','colour.hsb.brightness','colour.hex','colour.revert','colour.copy.hex','colour.looks.collection','colour.looks.group','look.line_shadows.toggle','colour.looks.previous',
  'colour.looks.next','colour.look.apply','colour.look.favourite.toggle','colour.look.target',
  'colour.brush3d.apply','colour.brush3d.colour_set','colour.brush3d.flight_speed',
  'colour.brush3d.wing_speed','colour.brush3d.fullness','colour.brush3d.grow_speed','colour.brush3d.look','colour.brush3d.water','colour.brush3d.bank','colour.brush3d.group','colour.brush3d.wind_strength',
  'colour.brush3d.wind_direction','colour.brush3d.sunlight.toggle','colour.pattern','colour.pattern.intensity',
  'colour.pattern.angle','colour.pattern.contrast',
]);
const DESTINATIONS = new Set<ColourBookDestination>(['colour','colour-more','precise','material','brushes','pattern','wind-light']);
const WIDGETS = new Set<ColourBookWidget>(['ColourPicker','colour-preview']);

export function resolveColourBook(stateId: string, values: Record<string, unknown> = {}): ResolvedBookMenu {
  const resolved = MENU_BOOK.getState(stateId, values);
  if (!resolved) throw new Error(`ColourBook: unknown menu-book state "${stateId}".`);
  return resolved as ResolvedBookMenu;
}

/** Renders only the selected book state's blocks; the host owns the shared frame and page lifecycle. */
export function ColourBook({
  stateId, values, onAction, onNavigate, renderWidget, onExpandedChange, onResolvedChange,
}: ColourBookProps): React.ReactElement {
  const resolved = useMemo(() => resolveColourBook(stateId, values), [stateId, values]);
  const lastSignature = useRef<string>();
  const lastCallback = useRef<ColourBookProps['onResolvedChange']>();
  const signature = JSON.stringify({id:resolved.id,menuId:resolved.menuId,values:resolved.values,items:resolved.items.map(item=>item.bookId)});

  useEffect(()=>{
    if(onResolvedChange&&(signature!==lastSignature.current||onResolvedChange!==lastCallback.current))onResolvedChange(resolved);
    lastSignature.current=signature;lastCallback.current=onResolvedChange;
  },[onResolvedChange,resolved,signature]);

  const handleAction=(action:string,value:unknown,item:BookMenuItem,extra?:unknown)=>{
    if(!ACTIONS.has(action as ColourBookAction))throw new Error(`ColourBook: no declared callback contract for action "${action}" (${item.bookId}).`);
    onAction(action as ColourBookAction,value,item,extra);
  };
  const handleNavigate=(destination:string,item:BookMenuItem)=>{
    if(!DESTINATIONS.has(destination as ColourBookDestination))throw new Error(`ColourBook: unsupported page destination "${destination}" (${item.bookId}).`);
    onNavigate(destination as ColourBookDestination,item);
  };
  const handleWidget=(item:BookMenuItem,menu:ResolvedBookMenu)=>{
    if(!item.widget||!WIDGETS.has(item.widget as ColourBookWidget))throw new Error(`ColourBook: unsupported required widget "${item.widget}" (${item.bookId}).`);
    return renderWidget(item.widget as ColourBookWidget,item,menu,onAction);
  };

  return <BookMenuItems items={resolved.items} resolved={resolved} onAction={handleAction} onNavigate={handleNavigate}
    renderWidget={handleWidget} onExpandedChange={onExpandedChange}/>;
}
