import React, { useEffect, useState } from 'react';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import type { StudioEngine } from '../core/studioEngine';
import type { ClayInScene } from '../core/clay/clayInScene';
import { MENU_BOOK } from '../components/menuKit/book';
import { BookMenuItems, type BookMenuItem } from '../components/menuKit/BookMenuItems';
import { MenuStrip } from '../components/menuKit/MenuStrip';
import { MenuFrame } from '../components/menuKit/MenuFrame';

/**
 * Clay in the drawing (Project > Clay studio). No separate window: the app's own pen, colour,
 * camera, navigator, Undo and Air / Sheet / On model all work as usual, and each stroke becomes
 * clay. This bar only holds what is clay's own: add or carve, size, smoothness, finish, Done.
 */
export const ClayModeBar: React.FC<{ engine: StudioEngine; onClose: () => void; onPlace: (mesh: THREE.Mesh, bytes: ArrayBuffer) => void }> = ({ engine, onClose, onPlace }) => {
  const [clay, setClay] = useState<ClayInScene | null>(null);
  const [, setTick] = useState(0);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmThrow, setConfirmThrow] = useState(false);
  const [page, setPage] = useState<'main' | 'finish'>('main');
  const [finishSearch, setFinishSearch] = useState('');

  useEffect(() => {
    const started = engine.startClay();
    setClay(started);
    const off = started.onChange(() => setTick((n) => n + 1));
    // Leaving any other way (a new project, a reload of this part) throws the unplaced clay away.
    return () => { off(); if (engine.clay === started) engine.stopClay(false); };
  }, [engine]);

  useEffect(() => {
    if (!confirmThrow) return;
    const t = setTimeout(() => setConfirmThrow(false), 3000);
    return () => clearTimeout(t);
  }, [confirmThrow]);

  if (!clay) return null;
  const { look } = clay;
  const hasClay = clay.hasClay;

  const cancel = () => {
    if (hasClay && !confirmThrow) { setConfirmThrow(true); return; }
    engine.stopClay(false);
    onClose();
  };

  const done = async () => {
    if (placing || !hasClay) return;
    setPlacing(true);
    setError(null);
    let mesh: THREE.Mesh | null = null;
    try {
      mesh = engine.stopClay(true);
      if (!mesh) throw new Error('There is no clay to place.');
      // The saved file keeps a plain clay look plus the finish id; Z Draw restores the
      // finish from that id when the saved model is opened again.
      const exportMesh = mesh.clone();
      const fallback = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65 });
      exportMesh.material = fallback;
      let bytes;
      try { bytes = await new GLTFExporter().parseAsync(exportMesh, { binary: true }); }
      finally { fallback.dispose(); }
      if (!(bytes instanceof ArrayBuffer)) throw new Error('Clay could not be prepared. Please try again.');
      onPlace(mesh, bytes);
      mesh = null; // the drawing owns it now
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Clay could not be placed. Please try again.');
      if (mesh) { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); }
      setPlacing(false);
    }
  };

  const values = {
    clayAction: look.carve ? 'carve' : 'add', radius: look.radius, smoothness: look.smoothness, materialId: look.materialId,
    finishSearch, hasClay, confirmThrow, hasError: Boolean(error), error: error ?? '',
  };
  const resolved = MENU_BOOK.getState(page === 'finish' ? 'clay-bar-finish-menu' : 'clay-bar', values);
  if (!resolved) throw new Error('ClayModeBar: clay book state is missing.');
  const onAction = (action: string, value: unknown, item: BookMenuItem, extra?: { row?: { id?: string } }) => {
    switch (action) {
      case 'clay.action': clay.setLook({ carve: value === 'carve' }); break;
      case 'clay.size': clay.setLook({ radius: Number(value) }); break;
      case 'clay.smoothness': clay.setLook({ smoothness: Number(value) }); break;
      case 'clay.cancel': case 'clay.cancel.confirm': cancel(); break;
      case 'clay.place': void done(); break;
      case 'clay.finish.search': setFinishSearch(String(value ?? '')); break;
      case 'clay.finish.select': clay.setLook({ materialId: String(extra?.row?.id ?? '') }); setPage('main'); setFinishSearch(''); break;
      default: throw new Error(`ClayModeBar: no live handler for ${action} (${item.bookId}).`);
    }
  };
  const onNavigate = (go: string) => {
    if (go !== 'finish') throw new Error(`ClayModeBar: unsupported destination ${go}.`);
    setPage('finish');
  };
  const place: React.CSSProperties = { position: 'fixed', top: 'calc(var(--zd-safe-top, 0px) + 76px)', left: '50%', transform: 'translateX(-50%)', zIndex: 50 };
  return page === 'finish'
    ? (
      <MenuFrame bookId={resolved.id} menuId={resolved.menuId} testId="clay-finish-menu" bookValues={values} title={resolved.title} icon={resolved.icon}
        surface={resolved.surface} className={resolved.width === 'wide' ? 'm-wide' : undefined}
        onBack={() => { setPage('main'); setFinishSearch(''); }} onClose={() => { setPage('main'); setFinishSearch(''); }} style={{ ...place, maxHeight: 'min(calc(100dvh - var(--zd-safe-top, 0px) - 92px), 700px, 60vh)' }}>
        <BookMenuItems items={resolved.items} resolved={resolved} onAction={onAction} onNavigate={onNavigate} />
      </MenuFrame>
    )
    : (
      <MenuStrip bookId={resolved.id} menuId={resolved.menuId} testId="clay-bar" aria-label="Clay" bookValues={values} title={resolved.title} icon={resolved.icon} style={place}>
        <BookMenuItems items={resolved.items} resolved={resolved} onAction={onAction} onNavigate={onNavigate} />
      </MenuStrip>
    );
};
