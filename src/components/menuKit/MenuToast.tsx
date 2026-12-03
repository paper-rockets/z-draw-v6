import React from 'react';
import { MenuFrame, MenuFrameProps } from './MenuFrame';

export interface MenuToastProps extends Omit<MenuFrameProps, 'surface'> {
  surface?: string;
}

export const MenuToast = React.forwardRef<HTMLElement, MenuToastProps>(function MenuToast(
  {
    role = 'status',
    surface = 'toast',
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
