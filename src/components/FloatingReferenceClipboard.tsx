import React, { useState, useRef, useEffect } from 'react';
import { ReferenceImageItem } from '../types';
import { MenuFrame } from './menuKit/MenuFrame';
import { renderMenuIcon } from './menuKit/MenuIcon';
import { BookMenuItems, type BookMenuItem, type ResolvedBookMenu } from './menuKit/BookMenuItems';
import { MENU_BOOK } from './menuKit/book';
import { useMenuPlace } from '../shell/menuPlace';

interface FloatingReferenceClipboardProps {
  isOpen: boolean;
  onClose: () => void;
  referenceImages: ReferenceImageItem[];
  setReferenceImages: React.Dispatch<React.SetStateAction<ReferenceImageItem[]>>;
  theme?: 'light' | 'dark';
}

const FloatingReferenceClipboardBody: React.FC<FloatingReferenceClipboardProps> = ({
  isOpen,
  onClose,
  referenceImages,
  setReferenceImages,
  theme = 'dark',
}) => {
  const isLight = theme === 'light';

  const [activeImageId, setActiveImageId] = useState<string | null>(
    referenceImages[0]?.id || null
  );
  const [isMinimized, setIsMinimized] = useState<boolean>(false);
  const ref = useRef<HTMLElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync active image when list changes
  useEffect(() => {
    if (!activeImageId && referenceImages.length > 0) {
      setActiveImageId(referenceImages[0].id);
    } else if (activeImageId && !referenceImages.some((img) => img.id === activeImageId)) {
      setActiveImageId(referenceImages[0]?.id || null);
    }
  }, [referenceImages, activeImageId]);

  // Global paste handler for images
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (!isOpen) return;
      const items = e.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const blob = items[i].getAsFile();
          if (blob) {
            const reader = new FileReader();
            reader.onload = (event) => {
              const url = event.target?.result as string;
              if (url) {
                addImageItem(url, `Reference ${referenceImages.length + 1}`);
              }
            };
            reader.readAsDataURL(blob);
          }
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [isOpen, referenceImages.length]);

  // Escape closes the reference board
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  const addImageItem = (url: string, name: string = 'Reference Image') => {
    const id = `ref_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const newItem: ReferenceImageItem = {
      id,
      name,
      url,
      x: 10,
      y: 10,
      width: 240,
      height: 180,
      opacity: 0.75,
      rotation: 0,
      scale: 1.0,
      visible: true,
      locked: false,
      pinned: true,
      grayscale: false,
      invert: false,
    };

    setReferenceImages((prev) => [newItem, ...prev]);
    setActiveImageId(id);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const reader = new FileReader();
      reader.onload = (ev) => {
        const url = ev.target?.result as string;
        if (url) {
          addImageItem(url, file.name.replace(/\.[^/.]+$/, ''));
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const activeItem = referenceImages.find((item) => item.id === activeImageId);

  const updateActiveItem = (updates: Partial<ReferenceImageItem>) => {
    if (!activeImageId) return;
    setReferenceImages((prev) =>
      prev.map((item) => (item.id === activeImageId ? { ...item, ...updates } : item))
    );
  };

  const removeItem = (id: string) => {
    setReferenceImages((prev) => prev.filter((item) => item.id !== id));
    if (activeImageId === id) {
      const remaining = referenceImages.filter((item) => item.id !== id);
      setActiveImageId(remaining[0]?.id || null);
    }
  };

  const pasteFromClipboard = () => {
    navigator.clipboard?.read().then((items) => {
      for (const item of items) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          item.getType(imageType).then((blob) => {
            const reader = new FileReader();
            reader.onload = (ev) => {
              const url = ev.target?.result as string;
              if (url) addImageItem(url, `Reference ${referenceImages.length + 1}`);
            };
            reader.readAsDataURL(blob);
          });
        }
      }
    }).catch(() => {
      // Clipboard permission denied: Ctrl+V still works.
    });
  };

  const resolved = React.useMemo<ResolvedBookMenu | null>(() => MENU_BOOK.getState('reference-pictures-board', {
    pictures: referenceImages.map((img) => ({
      id: img.id,
      words: img.name,
      picture: img.url || img.dataUrl,
      hint: img.id === activeImageId ? 'Selected' : undefined,
    })),
    hasSelection: Boolean(activeItem),
    opacityPct: Math.round((activeItem?.opacity ?? 1) * 100),
    scale: activeItem?.scale ?? 1,
    grayscale: Boolean(activeItem?.grayscale),
    invert: Boolean(activeItem?.invert),
    pinned: Boolean(activeItem?.pinned),
  }), [referenceImages, activeImageId, activeItem]);
  if (!resolved) throw new Error('FloatingReferenceClipboard: menu book state "reference-pictures-board" is missing.');
  useMenuPlace(ref, isOpen, 'dock-add');

  const onAction = (action: string, value: unknown, item: BookMenuItem, extra?: { row?: { id?: string } }) => {
    switch (action) {
      case 'reference.upload': fileInputRef.current?.click(); return;
      case 'reference.paste': pasteFromClipboard(); return;
      case 'reference.select': {
        const id = extra?.row?.id ?? String(value);
        if (referenceImages.some((img) => img.id === id)) setActiveImageId(id);
        return;
      }
      case 'reference.opacity': updateActiveItem({ opacity: Number(value) / 100 }); return;
      case 'reference.size': updateActiveItem({ scale: Number(value) }); return;
      case 'reference.to_sheet': {
        const url = activeItem?.url || activeItem?.dataUrl;
        if (url) window.dispatchEvent(new CustomEvent('zd:picture-to-sheet', { detail: { url } }));
        return;
      }
      case 'reference.rotate_90': if (activeItem) updateActiveItem({ rotation: ((activeItem.rotation ?? 0) + 90) % 360 }); return;
      case 'reference.reset': updateActiveItem({ rotation: 0, scale: 1.0 }); return;
      case 'reference.grayscale': updateActiveItem({ grayscale: Boolean(value) }); return;
      case 'reference.invert': updateActiveItem({ invert: Boolean(value) }); return;
      case 'reference.pin': updateActiveItem({ pinned: Boolean(value) }); return;
      case 'reference.remove': if (activeItem) removeItem(activeItem.id); return;
      case 'reference.minimize': setIsMinimized((v) => !v); return;
      case 'reference.close': onClose(); return;
      default: throw new Error(`FloatingReferenceClipboard: no action handler for "${action}" (${item.bookId}).`);
    }
  };

  // When collapsed, only the title bar stays (Collapse and Close live there).
  const items = isMinimized ? [] : resolved.items;

  return (
    <MenuFrame ref={ref} bookId={resolved.id} menuId={resolved.menuId} testId="reference-board"
      bookValues={resolved.values} title={resolved.title} icon={resolved.icon} surface={resolved.surface}
      className={resolved.width === 'wide' ? 'm-wide' : undefined} onClose={onClose}
      headerActions={(
        <button type="button" data-collapse aria-label={isMinimized ? 'Expand reference board' : 'Collapse reference board'}
          onClick={() => onAction('reference.minimize', true, { bookId: 'reference-board.minimize-board' } as BookMenuItem)}>
          {renderMenuIcon(isMinimized ? 'size' : 'shrink')}
        </button>
      )}>
      {activeItem && !isMinimized && <img className="m-thumb" style={{ width: '100%', maxHeight: 160, objectFit: 'contain' }} src={activeItem.url || activeItem.dataUrl} alt={activeItem.name} />}
      <BookMenuItems items={items} resolved={resolved} onAction={onAction}
        onNavigate={(go) => { throw new Error(`FloatingReferenceClipboard: unexpected navigation "${go}".`); }} />
      <input ref={fileInputRef} type="file" accept="image/*" multiple onChange={handleFileUpload} className="hidden" />
    </MenuFrame>
  );
};

// Hooks live in the Body, so closing never skips a hook (React 'static flag' error).
export const FloatingReferenceClipboard: React.FC<FloatingReferenceClipboardProps> = (props) =>
  props.isOpen ? <FloatingReferenceClipboardBody {...props} /> : null;
