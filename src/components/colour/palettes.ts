// Ready colours for the Colour tab: pages of 24 (three rows of eight). Favourites become the first page once there are any.
export interface Palette { id: string; name: string; colors: string[] }

export const PALETTES: Palette[] = [
  {
    id: 'basics', name: 'Basics', colors: [
      '#d0140c', '#ef4646', '#f08088', '#8a5299', '#563a63', '#2754be', '#42a8c9', '#78c69f',
      '#04313b', '#1e7435', '#aac22b', '#fede2f', '#fe6b2b', '#a55219', '#6a3a35', '#36150f',
      '#b97c62', '#ffb488', '#f6e1b2', '#eef0f5', '#d0cce2', '#8f8b89', '#504a4b', '#232227',
    ],
  },
  {
    id: 'bright', name: 'Bright', colors: [
      '#ff1744', '#ff4081', '#f50057', '#e040fb', '#d500f9', '#7c4dff', '#651fff', '#3d5afe',
      '#2979ff', '#00b0ff', '#00e5ff', '#1de9b6', '#00bfa5', '#00e676', '#64dd17', '#76ff03',
      '#c6ff00', '#ffea00', '#ffc400', '#ff9100', '#ff6e40', '#ff3d00', '#ffffff', '#000000',
    ],
  },
  {
    id: 'soft', name: 'Soft', colors: [
      '#ffd1dc', '#ffb3c6', '#ffadad', '#fcd5ce', '#ffcfa8', '#ffe5b4', '#fdffb6', '#e9edc9',
      '#caffbf', '#b9fbc0', '#d8f3dc', '#e2ece9', '#bde0fe', '#a2d2ff', '#cddafd', '#dfe7fd',
      '#e8c5ff', '#cdb4ff', '#eae4e9', '#fae1dd', '#f1e3d3', '#fff1e6', '#f0efeb', '#ffffff',
    ],
  },
];
