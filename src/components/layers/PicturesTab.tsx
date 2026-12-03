import React, { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Eye, EyeSlash, Cube, ImageSquare } from '@phosphor-icons/react';
import { Plus, Trash } from '../../icons/approvedIcons';
import { ReferenceImageItem } from '../../types';
import type { StudioEngine } from '../../core/studioEngine';

export interface PicturesTabProps {
  referenceImages?: ReferenceImageItem[];
  setReferenceImages?: React.Dispatch<React.SetStateAction<ReferenceImageItem[]>>;
  onOpenImporter?: () => void;
  /** Backplate: a picture behind everything (owner 2026-10-30, moved here from Look). */
  engine?: StudioEngine | null;
}

export const PicturesTab: React.FC<PicturesTabProps> = ({
  referenceImages = [],
  setReferenceImages,
  onOpenImporter,
  engine,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backplateInputRef = useRef<HTMLInputElement | null>(null);
  const [hasBackplate, setHasBackplate] = useState<boolean>(() => engine?.hasBackplate?.() ?? false);
  // The engine is the source of truth: follow it after loads, project switches, removals and history changes.
  useEffect(() => {
    const sync = () => setHasBackplate(engine?.hasBackplate?.() ?? false);
    sync();
    window.addEventListener('zd:background-changed', sync);
    return () => window.removeEventListener('zd:background-changed', sync);
  }, [engine]);

  const handleBackplateFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !engine) return;
    const reader = new FileReader();
    reader.onload = () => {
      void engine.setBackplate(reader.result as string).catch((err) => console.warn('Could not open that picture:', err));
    };
    reader.readAsDataURL(file);
  };
  const handleBackplate = () => {
    if (hasBackplate) {
      void engine?.setBackplate(null);
    } else {
      backplateInputRef.current?.click();
    }
  };
  const backplateLabel = hasBackplate ? 'Remove background picture' : 'Background picture';

  const handleTriggerUpload = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !setReferenceImages) return;

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const cleanName = file.name.replace(/\.[^/.]+$/, '').trim() || 'Reference';
      const newItem: ReferenceImageItem = {
        id: `ref_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: cleanName,
        url: result,
        dataUrl: result,
        opacity: 0.8,
        scale: 1,
        visible: true,
      };
      setReferenceImages((prev) => [...prev, newItem]);
    };
    reader.readAsDataURL(file);
    // Reset file input
    e.target.value = '';
  };

  const handleToggleVisibility = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!setReferenceImages) return;
    setReferenceImages((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, visible: item.visible === false ? true : false } : item
      )
    );
  };

  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!setReferenceImages) return;
    setReferenceImages((prev) => prev.filter((item) => item.id !== id));
  };

  return (
    <div className="zd-tab-body" data-body="pictures">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />
      {engine && (
        <input ref={backplateInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleBackplateFile} aria-label="Background picture" />
      )}

      {referenceImages.length === 0 ? (
        <div className="zd-empty-state">
          <ImageIcon weight="light" size={38} />
          <b>No pictures yet</b>
          <span>Bring in a photo to draw on.</span>
          {/* Owner 2026-11-01 (R11): no 3D Model button here; the Add menu has Import a 3D model. */}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button type="button" className="zd-pill-btn" onClick={handleTriggerUpload} disabled={!setReferenceImages}>
              <Plus weight="light" size={16} />
              Import picture
            </button>
          </div>
          {engine && (
            <button
              type="button"
              className="zd-pill-btn"
              data-testid="pictures-backplate"
              title="Stays behind the scene"
              style={{ marginTop: 8, background: 'var(--zd-q-surface-2)', color: 'var(--zd-q-ink)' }}
              onClick={handleBackplate}
            >
              <ImageSquare weight="light" size={16} />
              {backplateLabel}
            </button>
          )}
          {engine && <span>Stays behind the scene</span>}
        </div>
      ) : (
        <>
          <ul className="zd-qlayers-list">
            {referenceImages.map((pic) => {
              const isVisible = pic.visible !== false;
              const imgSrc = pic.url || pic.dataUrl;

              return (
                <li key={pic.id} className="zd-layer-row" style={{ cursor: 'default' }}>
                  <div className="zd-layer-main">
                    <div className="zd-layer-thumb">
                      {imgSrc ? (
                        <img
                          src={imgSrc}
                          alt={pic.name}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      ) : (
                        <ImageIcon weight="light" size={20} />
                      )}
                    </div>
                    <span className="zd-layer-name">{pic.name}</span>
                    <button
                      type="button"
                      className="zd-layer-btn"
                      disabled={!setReferenceImages}
                      onClick={(e) => handleToggleVisibility(pic.id, e)}
                      title={isVisible ? 'Hide picture' : 'Show picture'}
                      aria-label={isVisible ? `Hide ${pic.name}` : `Show ${pic.name}`}
                    >
                      {isVisible ? <Eye weight="light" size={18} /> : <EyeSlash weight="light" size={18} />}
                    </button>
                    <button
                      type="button"
                      className="zd-layer-btn"
                      disabled={!setReferenceImages}
                      onClick={(e) => handleDelete(pic.id, e)}
                      title="Remove picture"
                      aria-label={`Remove ${pic.name}`}
                      style={{ color: '#ef4444' }}
                    >
                      <Trash weight="light" size={18} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="zd-layers-add">
            <button type="button" className="add-row" onClick={handleTriggerUpload} disabled={!setReferenceImages}>
              <Plus weight="light" size={18} />
              Import picture
            </button>
            {engine && (
              <button type="button" className="add-row" data-testid="pictures-backplate" title="Stays behind the scene" onClick={handleBackplate}>
                <ImageSquare weight="light" size={18} />
                {backplateLabel}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
};
