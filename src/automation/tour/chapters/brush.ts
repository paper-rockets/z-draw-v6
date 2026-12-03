import { TourChapter, closeAll, peek } from './types';

export const BRUSH_CHAPTER: TourChapter = {
  id: 'brush',
  title: 'Brush and colour',
  blurb: 'Choose what the line looks like.',
  art: 'brush',
  steps: [
    {
      id: 'brush-list',
      title: 'Brush',
      text: 'Brush opens the list of brushes. Tap one to use it.',
      needs: 'layout-brush',
      show: (d) => peek(d, 'layout-brush'),
      tryIt: { kind: 'tap', target: 'layout-brush' },
      tryText: 'Tap Brush to open the list.',
      after: closeAll,
    },
    {
      id: 'brush-colour',
      title: 'Colour',
      text: 'Colour opens the picker. Your next lines use the colour you pick.',
      needs: 'dock-color',
      show: async (d) => {
        await peek(d, 'dock-color', 1800);
        d.setBrush({ color: '#e2572b', solidColor: '#e2572b' });
        await d.wait(150);
        await d.stroke([[-1.2, 0.4], [-0.3, 0.8], [0.5, 0.5], [1.3, 0.9]], 1500);
      },
      tryIt: { kind: 'tap', target: 'dock-color' },
      tryText: 'Tap Colour to open the picker.',
      after: closeAll,
    },
    {
      id: 'brush-size',
      title: 'Size',
      text: 'This small button sets how thick the line is.',
      needs: 'layout-brushsize',
      show: (d) => peek(d, 'layout-brushsize'),
      tryIt: { kind: 'tap', target: 'layout-brushsize' },
      tryText: 'Tap the Size button.',
      after: closeAll,
    },
  ],
};
