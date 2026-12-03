export type BoardCardType = 'sketch' | 'picture' | 'note' | 'colours';

export interface BaseCard {
  id: string;
  type: BoardCardType;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  /** In a mind map, each child node can branch from a parent node (defaults to sketch-main). */
  parentId?: string | null;
}

export interface SketchCard extends BaseCard {
  type: 'sketch';
  title?: string;
}

export interface PictureCard extends BaseCard {
  type: 'picture';
  dataUrl: string;
  aspectRatio: number;
}

export interface NoteCard extends BaseCard {
  type: 'note';
  text: string;
  /** Optional heading, note colour (one of NOTE_TINTS) and text size in px. */
  title?: string;
  tint?: string;
  fontSize?: number;
}

export const NOTE_TINTS = ['#fff4b8', '#d8f0d0', '#d3e6fb', '#fbd8e0', '#ffffff'];

export interface ColoursCard extends BaseCard {
  type: 'colours';
  colors: string[];
}

export type BoardCard = SketchCard | PictureCard | NoteCard | ColoursCard;

export interface MindMapConnection {
  id: string;
  fromId: string;
  toId: string;
  label?: string;
}

export interface BoardViewport {
  panX: number;
  panY: number;
  scale: number;
}

export interface BoardData {
  version: number;
  viewport: BoardViewport;
  cards: BoardCard[];
  connections?: MindMapConnection[];
  /** Fresh board: centre the cards once the board has a real size on screen. */
  fitPending?: boolean;
}

export interface ProjectBoardProps {
  onOpenSketch?: (id: string, rect: DOMRect) => void;
  initialData?: BoardData;
  onDataChange?: (data: BoardData) => void;
  /** Picture of the 3D view, shown on the "3D drawing" card. */
  sketchPreview?: string | null;
}
