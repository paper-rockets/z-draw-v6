import React from 'react';
import {BookMenuItems,type BookMenuItem,type ResolvedBookMenu} from './BookMenuItems';
import {MENU_BOOK} from './book';
export type HelpPage='home'|'shortcuts'|'gestures-touch'|'gestures-mouse';
export const HELP_PAGE_STATE:Record<HelpPage,string>={home:'help',shortcuts:'keyboard-shortcuts','gestures-touch':'gesture-guide-touch','gestures-mouse':'gesture-guide-mouse'};
export function resolveHelpState(page:HelpPage):ResolvedBookMenu {
 const resolved=MENU_BOOK.getState(HELP_PAGE_STATE[page]);
 if(!resolved)throw new Error(`Help book state missing: ${page}`);
 const ids:Record<string,string>={'guided-tour':'help-tour',gestures:'help-gestures',shortcuts:'help-shortcuts'};
 return {...resolved,items:resolved.items.map(item=>({...item,testId:ids[item.id],choices:item.id==='input-tabs'&&item.choices?item.choices.map(choice=>({...choice,testId:`guide-tab-${choice.value}`})):item.choices}))};
}
export interface HelpBookContentProps {
 resolved:ResolvedBookMenu;
 onAction:(action:string,value:unknown,item:BookMenuItem,extra?:unknown)=>void;
 onNavigate:(go:string,item:BookMenuItem)=>void;
}
export const HelpBookContent:React.FC<HelpBookContentProps>=props=><BookMenuItems items={props.resolved.items} {...props}/>;
