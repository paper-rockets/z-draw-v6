import React from 'react';
import { MenuFrame, MenuFrameProps } from './MenuFrame';

export interface MenuStripProps extends Omit<MenuFrameProps, 'surface'> {
  surface?: string;
}

export const MenuStrip = React.forwardRef<HTMLElement, MenuStripProps>(function MenuStrip(
  {
    role = 'toolbar',
    surface = 'strip',
    ...props
  },
  ref
) {
  return (
    <MenuFrame
      ref={ref}
      role={role}
      surface={surface}
      {...props}
    />
  );
});
