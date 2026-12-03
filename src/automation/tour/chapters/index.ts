import { TourChapter } from './types';
import { DRAW_CHAPTER } from './draw';
import { BRUSH_CHAPTER } from './brush';
import { LOOK_CHAPTER } from './look';
import { SHEETS_CHAPTER } from './sheets';
import { ADD_CHAPTER } from './add';
import { SELECT_CHAPTER } from './select';
import { LAYERS_CHAPTER } from './layers';
import { LIGHT_CHAPTER } from './light';
import { MIRROR_CHAPTER } from './mirror';

/** The order of this list is the order of the tour. Add a chapter: one new file, one import above, one line here. */
export const TOUR_CHAPTERS: TourChapter[] = [
  DRAW_CHAPTER,
  BRUSH_CHAPTER,
  LOOK_CHAPTER,
  SHEETS_CHAPTER,
  ADD_CHAPTER,
  SELECT_CHAPTER,
  LAYERS_CHAPTER,
  LIGHT_CHAPTER,
  MIRROR_CHAPTER,
];

export type { TourChapter, SampleStep, TryIt } from './types';
