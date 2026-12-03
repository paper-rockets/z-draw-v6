import React from 'react';

export interface MenuSectionProps {
  bookId?: string;
  action?: string;
  label: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  collapsible?: boolean;
  open?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}

export const MenuSection: React.FC<MenuSectionProps> = ({
  bookId,
  action,
  label,
  children,
  className,
  style,
  collapsible,
  open,
  onExpandedChange,
}) => {
  const rootClass = className ? `m-group ${className}` : 'm-group';
  if(collapsible)return <details className={rootClass} style={style} data-book-id={bookId}
    open={open} onToggle={event=>{const next=event.currentTarget.open;if(next!==Boolean(open))onExpandedChange?.(next);}}>
    <summary className="m-row" data-book-id={bookId} data-book-kind="section" data-action={action}>{label}</summary>
    {children}
  </details>;

  return (
    <section
      className={rootClass}
      style={style}
      data-book-id={bookId}
      data-action={action}
    >
      <h3 className="m-section">{label}</h3>
      {children}
    </section>
  );
};
