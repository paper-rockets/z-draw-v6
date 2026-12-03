import { TourChapter, closeAll, peek } from './types';

export const LOOK_CHAPTER: TourChapter = {
  id: 'look',
  title: 'Look around',
  blurb: 'Turn the view and come in close.',
  art: 'look',
  setup: async (d) => {
    d.setBrush({ color: '#2f6fd6', solidColor: '#2f6fd6' });
    await d.wait(100);
    await d.stroke([[-1.2, 0.1], [-0.2, -0.3], [0.9, 0.2], [1.2, 1.0]], 600);
    d.setBrush({ color: '#e2572b', solidColor: '#e2572b' });
    await d.wait(100);
    await d.stroke([[-1.0, 1.2], [-0.3, 0.5], [0.4, 1.1], [1.0, 0.4]], 600);
  },
  steps: [
    {
      id: 'look-turn',
      title: 'Turn the view',
      text: 'Drag one finger on empty space and the whole drawing turns.',
      show: async (d) => {
        d.spot(null);
        await d.orbit(1.1, 0.2, 2000);
        await d.wait(400);
        await d.orbit(-1.1, -0.2, 1600);
      },
      tryIt: { kind: 'turn' },
      tryText: 'Drag one finger on empty space. With a mouse, hold the right button.',
    },
    {
      id: 'look-zoom',
      title: 'Come closer',
      text: 'Pinch with two fingers to come closer or step back.',
      show: async (d) => {
        d.spot(null);
        await d.pinch(-3, 1300);
        await d.wait(400);
        await d.pinch(3, 1300);
        d.hidePointer();
      },
      tryIt: { kind: 'zoom' },
      tryText: 'Pinch with two fingers. With a mouse, roll the wheel.',
    },
    {
      id: 'look-view',
      title: 'Straight views',
      text: 'View turns the camera to the front, the side or the top.',
      needs: 'layout-camera',
      show: (d) => peek(d, 'layout-camera'),
      tryIt: { kind: 'tap', target: 'layout-camera' },
      tryText: 'Tap View.',
      after: closeAll,
    },
  ],
};
