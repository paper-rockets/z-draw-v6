import React from 'react';
import type { SavedView } from '../types';
import { FlashViewShotStripBook } from './FlashViewShotStripBook';
import './shotStrip.css';

export interface ShotStripProps {
  shots: SavedView[];
  selectedIds: string[];
  selecting: boolean;
  onPick: (index: number) => void;
  onHold: (index: number) => void;
  onReplace: (index: number) => void;
  onMove: (direction: -1 | 1) => void;
  onDelete: () => void;
}

/** Camera-shot thumbnails and selection actions, resolved from the shared view book. */
export const ShotStrip: React.FC<ShotStripProps> = (props) => (
  <FlashViewShotStripBook {...props} />
);
