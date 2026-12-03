import { Compass, Hand, Hash, Image, Keyboard, Palette, PersonStanding, Sliders, Smartphone, Sun, Waves } from 'lucide-react';
import { Eraser, FlipHorizontal2, Layers3, Shapes, Spline } from '../icons/approvedIcons';
import React,{ useEffect,useState } from 'react';
import { MoreToolId,closeSheet,openSheetId,runTool,setToolRunners,useOpenSheet } from '../components/studio/panelStore';
import { haptics } from '../utils/haptics';
import { openStudio } from './StudioToolsHost';
import { MenuPanel } from '../components/menuKit/MenuPanel';
import { HelpBookContent, resolveHelpState, type HelpPage } from '../components/menuKit/HelpBookContent';
import { GUIDE_OPEN_EVENT } from './GestureGuide';


export interface MoreToolsPanelProps {
  /** True when there are lines to work on (Liquify reshapes lines on the current layer). */
  hasLines: boolean;
  onOpenScaffolding: () => void;
  onOpenBentGuide: () => void;
  onOpenLiquify: () => void;
  onOpenClipboard: () => void;
  onOpenIllumination: () => void;
  onOpenTour: () => void;
  onOpenKeypad: () => void;
  onOpenSmoothLines: () => void;
}

interface ToolRow {
  id: MoreToolId;
  title: string;
  hint: string;
  icon: React.FC<{ className?: string; strokeWidth?: number }>;
  run: () => void;
  /** When set, the row is disabled and shows this reason instead of its hint. */
  needs?: string | null;
}

/**
 * The one shared home for occasional tools. Every older launcher (Add, View,
 * the selected-line bar, radial Custom plane) opens this area.
 */
export const MoreToolsPanel: React.FC<MoreToolsPanelProps> = (props) => {

  // Tools open their own editors; the list closes first so only one panel is up.
  const launch = (fn: () => void) => () => {
    haptics.trigger('light');
    closeSheet();
    fn();
  };

  const sections: Array<{ title: string; rows: ToolRow[] }> = [
    {
      title: 'Line tools',
      rows: [
        {
          id: 'liquify',
          title: 'Push and pull',
          hint: 'Push and pull lines on the current layer, then Compare, Apply or Cancel',
          icon: Waves,
          run: () => {
            haptics.trigger('light');
            props.onOpenLiquify();
            openSheetId('deform');
          },
          needs: props.hasLines ? null : 'Draw some lines first',
        },
        { id: 'smooth', title: 'Smooth lines', hint: 'Reduce points on the current layer', icon: Eraser, run: launch(props.onOpenSmoothLines) },
      ],
    },
    {
      title: 'Drawing aids',
      rows: [
        { id: 'mannequins', title: '3D Forms', hint: 'Figures and forms to draw around', icon: PersonStanding, run: launch(props.onOpenScaffolding) },
        { id: 'guides', title: 'Bend path', hint: 'Curved rails for drawing', icon: Spline, run: launch(props.onOpenBentGuide) },
        { id: 'reference', title: 'Reference board', hint: 'Pin reference pictures beside your work', icon: Image, run: launch(props.onOpenClipboard) },
      ],
    },
    {
      title: 'Scene and output',
      rows: [
        { id: 'lighting', title: 'Studio Lights', hint: 'Light direction, warmth and shadows', icon: Sun, run: launch(props.onOpenIllumination) },
      ],
    },
    {
      title: 'Studios',
      rows: [
        { id: 'clay', title: 'Clay', hint: 'Sculpt clay that melts together', icon: Shapes, run: launch(() => openStudio('clay')) },
        { id: 'harmony', title: 'Colour harmony', hint: 'Matching colours and ready-made palettes', icon: Palette, run: launch(() => openStudio('harmony')) },
      ],
    },
    {
      title: 'Help',
      rows: [
        { id: 'tour', title: 'Guided tour', hint: 'A short walk through every main button', icon: Compass, run: launch(props.onOpenTour) },
        {
          id: 'shortcuts',
          title: 'Shortcuts',
          hint: 'Keyboard keys and quick gestures',
          icon: Keyboard,
          run: () => {
            haptics.trigger('light');
            openSheetId('shortcuts');
          },
        },
        { id: 'keypad', title: 'Exact value', hint: 'Fills the last number box you tapped (or brush size)', icon: Hash, run: launch(props.onOpenKeypad) },
      ],
    },
  ];

  // New layout: no More tools list. Every tool is registered so menus open it directly.
  useEffect(() => {
    
    const runners: Partial<Record<MoreToolId, () => void>> = {};
    sections.forEach((section) => section.rows.forEach((row) => { runners[row.id] = row.run; }));
    setToolRunners(runners);
  });
  useEffect(() => () => setToolRunners(null), []);

  // The old "More tools" list is gone; this component only registers the tool runners above.
  return null;
};

/** New layout: Help, opened from the Project menu. One home for the tour, gestures and keys. */
export const HelpPanel: React.FC = () => {
  const [page, setPage] = useState<HelpPage>('home');
  const open = useOpenSheet() === 'help';

  useEffect(() => {
    if (!open) setPage('home');
  }, [open]);

  if (!open) return null;

  const resolved = resolveHelpState(page);

  const onAction = (action: string) => {
    if (action === 'help.tour.open') {
      closeSheet();
      runTool('tour');
    }
  };

  const onNavigate = (go: string) => {
    if (go === 'home') {
      setPage('home');
      return;
    }
    if (go === 'shortcuts') {
      openSheetId('shortcuts');
      return;
    }
    if (go === 'gestures-touch' || go === 'gestures-mouse' || go === 'gestures') {
      closeSheet();
      window.dispatchEvent(new Event(GUIDE_OPEN_EVENT));
      return;
    }
    setPage(go as HelpPage);
  };

  return (
    <MenuPanel
      sheetId="help"
      resolved={resolved}
      trigger="top-project"
      onNavigate={onNavigate}
    >
      <HelpBookContent
        resolved={resolved}
        onAction={onAction}
        onNavigate={onNavigate}
      />
    </MenuPanel>
  );
};

export const ShortcutsPanel: React.FC = () => {
  const open = useOpenSheet() === 'shortcuts';
  if (!open) return null;

  const resolved = resolveHelpState('shortcuts');

  const onNavigate = (go: string) => {
    if (go === 'home') {
      openSheetId('help');
    }
  };

  return (
    <MenuPanel
      sheetId="shortcuts"
      resolved={resolved}
      trigger="top-project"
      onNavigate={onNavigate}
    >
      <HelpBookContent
        resolved={resolved}
        onAction={() => {}}
        onNavigate={onNavigate}
      />
    </MenuPanel>
  );
};
