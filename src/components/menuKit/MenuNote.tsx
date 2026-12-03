import React from 'react';

export interface MenuNoteProps {
  bookId?: string;
  action?: string;
  children?: React.ReactNode;
  hint?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

export const MenuNote: React.FC<MenuNoteProps> = ({
  bookId,
  action,
  children,
  hint,
  className,
  style,
}) => {
  const rootClass = className ? `m-note ${className}` : 'm-note';

  return (
    <p
      className={rootClass}
      style={style}
      data-book-id={bookId}
      data-action={action}
    >
      {children}
      {hint && <small>{hint}</small>}
    </p>
  );
};
