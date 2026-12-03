import React from 'react';

export interface IconRegistrySchema {
  viewBox: string;
  strokeWidth: number;
  icons: Record<string, string>;
}

// Phase 4: shared icon registry reading layout-studio/icons.json
const registryFiles = import.meta.glob('../../../layout-studio/icons.json', {
  eager: true,
  import: 'default',
}) as Record<string, IconRegistrySchema>;

const rawRegistry = Object.values(registryFiles)[0] as IconRegistrySchema | undefined;

export const iconRegistry: IconRegistrySchema = rawRegistry && rawRegistry.icons
  ? rawRegistry
  : { viewBox: '0 0 24 24', strokeWidth: 1.65, icons: {} };

export const hasMenuIcon = (name?: string): name is string => {
  return Boolean(name && typeof iconRegistry.icons?.[name] === 'string');
};

export interface MenuIconProps {
  name: string;
  className?: string;
  style?: React.CSSProperties;
  'aria-hidden'?: boolean | 'true' | 'false';
}

export const MenuIcon: React.FC<MenuIconProps> = ({
  name,
  className,
  style,
  'aria-hidden': ariaHidden = true,
}) => {
  if (!name || !hasMenuIcon(name)) {
    throw new Error(`MenuIcon: missing or unknown icon "${name}" in registry`);
  }

  const svgChildMarkup = iconRegistry.icons[name];

  return (
    <svg
      viewBox={iconRegistry.viewBox || '0 0 24 24'}
      data-menu-icon={name}
      fill="none"
      stroke="currentColor"
      strokeWidth={iconRegistry.strokeWidth ?? 1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={ariaHidden}
      className={className}
      style={style}
      dangerouslySetInnerHTML={{ __html: svgChildMarkup }}
    />
  );
};

export const renderMenuIcon = (icon?: string | React.ReactNode): React.ReactNode => {
  if (!icon) return null;
  if (typeof icon === 'string') {
    return <MenuIcon name={icon} />;
  }
  return icon;
};
