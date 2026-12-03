import React from 'react';
import { MenuFrame, MenuFrameProps } from './MenuFrame';

export interface MenuAlertProps extends Omit<MenuFrameProps, 'surface'> {
  surface?: string;
}

export const MenuAlert = React.forwardRef<HTMLElement, MenuAlertProps>(function MenuAlert(
  {
    role = 'alertdialog',
    surface = 'alert',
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
