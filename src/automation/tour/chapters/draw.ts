import { TourChapter, closeAll, press } from './types';

export const DRAW_CHAPTER: TourChapter = {
  id: 'draw',
  title: 'Draw a line',
  blurb: 'Draw, rub out, and take a step back.',
  art: 'draw',
  steps: [
    {
      id: 'draw-line',
      title: 'Draw',
      text: 'Pick Draw, put the pen on the sheet and pull a line.',
      needs: 'tool-draw',
      show: async (d) => {
        await press(d, 'tool-draw');
        d.spot(null);
        await d.stroke([[-1.3, 0.5], [-0.6, 0.1], [0.2, 0.6], [0.9, 0.2], [1.4, 0.7]], 1700);
        await d.wait(500);
      },
      tryIt: { kind: 'strokes' },
      tryText: 'Now draw a line of your own, anywhere on the sheet.',
    },
    {
      id: 'draw-erase',
      title: 'Erase',
      text: 'Pick Erase and rub across a line to take it away.',
      needs: 'tool-erase',
      show: async (d) => {
        await press(d, 'tool-erase');
        await d.wait(500);
        // On a phone the Erase choices open: put them away so the rubbing can be seen.
        await closeAll();
        d.spot(null);
        await d.stroke([[-1.5, 0.4], [1.5, 0.4]], 1200, 'eraser');
        await d.wait(400);
        await press(d, 'tool-draw', false);
      },
      tryIt: { kind: 'erase' },
      tryText: 'Tap Erase, then rub across your own line.',
      after: async (d) => {
        await closeAll();
        d.setTool('brush');
      },
    },
    {
      id: 'draw-undo',
      title: 'Undo',
      text: 'Undo takes the last thing back. Redo brings it again.',
      needs: 'tool-undo',
      show: async (d) => {
        await d.stroke([[-1.0, 1.3], [0, 0.9], [1.0, 1.3]], 1000);
        await press(d, 'tool-undo');
        await d.wait(900);
        await press(d, 'tool-redo');
        await d.wait(700);
        d.spot(null);
      },
      tryIt: { kind: 'tap', target: 'tool-undo' },
      tryText: 'Tap Undo once.',
    },
  ],
};
