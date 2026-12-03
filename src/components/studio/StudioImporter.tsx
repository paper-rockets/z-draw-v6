import React, { useCallback, useRef, useState } from 'react';
import * as THREE from 'three';
import { Upload } from 'lucide-react';
import { StudioEngine } from '../../core/studioEngine';
import { ModelStorage } from '../../core/modelStorage';
import {SampleModelFactory,PresetModelDefinition} from '../../core/sampleModels';
import { Saved3DModel } from '../../types';
import { haptics } from '../../utils/haptics';
import { resolveAssetUrl } from '../../utils/assetUrl';
import { Model3DPreview, Model3DStats } from '../common/Model3DPreview';
import type {Model3DPreviewControls} from '../common/Model3DPreview';
import type { LightenOutcome } from '../../core/engineLoaders';
import { DEFAULT_BUDGETS } from '../../core/modelOptimizer';
import { getQualityProfile } from '../../utils/deviceProfile';
import { modelLoader } from '../../core/modelLoader';
import {BookMenuItems,type BookMenuItem,type ResolvedBookMenu} from '../menuKit/BookMenuItems';
import {MenuFrame} from '../menuKit/MenuFrame';
import {MENU_BOOK} from '../menuKit/book';
import {useMenuPlace} from '../../shell/menuPlace';
import {useDismissibleSurface} from '../../hooks/useDismissibleSurface';

interface StudioImporterProps {
  isOpen: boolean;
  engine: StudioEngine | null;
  onClose: () => void;
  onSaved: (name: string) => void;
  theme?: 'light' | 'dark';
  onBeforeReplace?: (modelName: string, action: () => Promise<void>) => void;
}

type Stage = 'choose' | 'adjusting' | 'saving' | 'done';

const count = (n: number) => Math.round(n).toLocaleString('en-US');

export const StudioImporter: React.FC<StudioImporterProps> = ({
  isOpen,
  engine,
  onClose,
  onSaved,
  theme = 'dark',
  onBeforeReplace,
}) => {
  const budget = getQualityProfile().isLowPower ? DEFAULT_BUDGETS.lowPower : DEFAULT_BUDGETS.normal;
  const fileRef = useRef<HTMLInputElement>(null);
  const frameRef = useRef<HTMLElement>(null);

  const [stage, setStage] = useState<Stage>('choose');
  const [name, setName] = useState<string>('');
  const [size, setSize] = useState<number>(1);
  const [textured, setTextured] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [rotationOffset, setRotationOffset] = useState<{ x: number; y: number; z: number }>({ x: 0, y: 0, z: 0 });
  const [modelStats, setModelStats] = useState<Model3DStats | null>(null);
  const [previewControls,setPreviewControls]=useState<Model3DPreviewControls|null>(null);
  const handlePreviewDisplayMode=useCallback((mode:'texture'|'clay')=>setTextured(mode==='texture'),[]);

  // Loaded model reference for preview
  const [previewSource, setPreviewSource] = useState<THREE.Object3D | ArrayBuffer | null>(null);
  const [activePreset, setActivePreset] = useState<PresetModelDefinition | null>(null);
  const [pickedFiles, setPickedFiles] = useState<File[]>([]);
  // Same remembered choice as the Model Library: Add to scene unless Replace was picked.
  // 'guide' (owner 2026-10-30): the model becomes a 3D drawing guide instead of a model. Not remembered,
  // so the Model Library's shared add / replace choice is never left on it.
  const [loadChoice, setLoadChoice] = useState<'add' | 'clear' | 'guide'>(() => {
    try { return localStorage.getItem('remix3d.modelLoadChoice') === 'clear' ? 'clear' : 'add'; } catch { return 'add'; }
  });
  const chooseLoad = (choice: 'add' | 'clear' | 'guide') => {
    setLoadChoice(choice);
    if (choice === 'guide') return;
    try { localStorage.setItem('remix3d.modelLoadChoice', choice); } catch {}
  };

  /** The model as a see-through 3D guide to draw on, at the turn point, picked like a new shape guide. */
  const loadAsGuide = async () => {
    if (!engine) return;
    let object: THREE.Object3D | null = null;
    if (activePreset && previewSource instanceof THREE.Object3D) object = previewSource.clone(true);
    else if (pickedFiles.length > 0) object = (await modelLoader.loadFromFiles(pickedFiles))?.scene ?? null;
    if (!object) throw new Error('This model could not be read.');
    const config = engine.loadCollisionMeshFromObject(object, `${name.trim() || activePreset?.name || 'Model'} guide`);
    const t = engine.cameraTarget;
    const fit = config.mesh ? config.mesh.scale.x : 1;
    engine.updateScaffold(config.id, {
      state: 'draw',
      confirmed: false,
      transform: { position: [t.x, t.y, t.z], rotation: [rotationOffset.x, rotationOffset.y, rotationOffset.z], scale: [fit * size, fit * size, fit * size] },
    });
  };

  // Lighten (the model optimiser) is the default; Keep full detail loads the model exactly as it came.
  const [detailChoice, setDetailChoice] = useState<'lighten' | 'keep'>(() => {
    try { return localStorage.getItem('zd.importDetail') === 'keep' ? 'keep' : 'lighten'; } catch { return 'lighten'; }
  });
  const chooseDetail = (choice: 'lighten' | 'keep') => {
    setDetailChoice(choice);
    try { localStorage.setItem('zd.importDetail', choice); } catch {}
  };
  // Lighten amount: 100 = the automatic limit, lower = keep only that share of the triangles.
  const [keepPct, setKeepPct] = useState<number>(100);
  const [progress, setProgress] = useState<{ fraction: number; step: string } | null>(null);
  const [lightenResult, setLightenResult] = useState<LightenOutcome | null>(null);
  const cancelRef = useRef<AbortController | null>(null);

  const closeImporter=useCallback(()=>{resetState();onClose();},[onClose]);
  useMenuPlace(frameRef,isOpen,'dock-add');
  useDismissibleSurface({isOpen,onClose:closeImporter,surfaceRef:frameRef,
    ignoreSelector:'[data-shell-trigger],[data-pro-rail-button],[data-bottom-dock-button],.zd-applayout-bar,[data-keep-panels]'});

  const sourceBytes = useRef<ArrayBuffer | null>(null);
  const sourceFormat = useRef<string>('glb');

  const resetState = () => {
    setStage('choose');
    setName('');
    setSize(1);
    setTextured(true);
    setError(null);
    setRotationOffset({ x: 0, y: 0, z: 0 });
    setModelStats(null);
    setPreviewSource(null);
    setPreviewControls(null);
    setActivePreset(null);
    setPickedFiles([]);
    setProgress(null);
    setLightenResult(null);
    setKeepPct(100);
    cancelRef.current = null;
    sourceBytes.current = null;
    sourceFormat.current = 'glb';
  };

  const handleFiles = useCallback(
    async (files: FileList | File[]) => {
      if (!files || files.length === 0) return;
      setError(null);
      setStage('saving');
      const picked = Array.from(files as ArrayLike<File>);
      try {
        const first = picked[0];
        const bytes = first ? await first.arrayBuffer() : null;
        if (!bytes) throw new Error('File buffer is empty');

        sourceBytes.current = bytes;
        sourceFormat.current = (first?.name.split('.').pop() || 'glb').toLowerCase();
        setPickedFiles(picked);
        setActivePreset(null);

        const shortName = (first?.name || 'My model').replace(/\.[^.]+$/, '');
        setName(shortName);
        setSize(1);
        setTextured(true);
        setRotationOffset({ x: 0, y: 0, z: 0 });

        // Set ArrayBuffer as preview source
        setPreviewSource(bytes);
        setStage('adjusting');
        haptics.trigger('success');
      } catch (err: any) {
        setError('That file could not be opened. Please try a valid .glb, .gltf, or .obj file.');
        setStage('choose');
      }
    },
    []
  );

  const handleSelectStarterPreset = useCallback((preset: PresetModelDefinition) => {
    haptics.trigger('light');
    setActivePreset(preset);
    setPickedFiles([]);
    sourceBytes.current = null;
    sourceFormat.current = 'mesh';
    setName(preset.name);
    setSize(1);
    setTextured(true);
    setRotationOffset({ x: 0, y: 0, z: 0 });

    try {
      const mesh = preset.createMesh ? preset.createMesh() : SampleModelFactory.createFallbackModelForPreset(preset);
      setPreviewSource(mesh);
      setStage('adjusting');
      // The stand-in shape shows first; the real starter model replaces it as soon as its file has loaded.
      const rawUrl = preset.file || preset.remoteUrl;
      if (rawUrl) {
        void import('three/examples/jsm/loaders/GLTFLoader.js').then(({ GLTFLoader }) =>
          new GLTFLoader().loadAsync(resolveAssetUrl(rawUrl))
        ).then((gltf) => {
          setActivePreset((now) => {
            if (now?.id === preset.id) setPreviewSource(gltf.scene);
            return now;
          });
        }).catch(() => { /* keep the stand-in preview */ });
      }
    } catch {
      setError(`Failed to generate ${preset.name}.`);
    }
  }, []);

  const handleRotateAxis = (axis: 'x' | 'y' | 'z', delta: number) => {
    haptics.trigger('light');
    setRotationOffset((prev) => ({
      ...prev,
      [axis]: (prev[axis] + delta + 360) % 360,
    }));
  };

  const handleResetOrientation = () => {
    haptics.trigger('light');
    setRotationOffset({ x: 0, y: 0, z: 0 });
  };

  const toggleTexture = () => {
    haptics.trigger('light');
    setTextured((prev) => !prev);
  };

  const performLoad = async () => {
    if (!engine) return;
    setStage('saving');
    setError(null);
    let lightenOutcome: LightenOutcome | undefined;
    try {
      if (loadChoice === 'guide') {
        await loadAsGuide();
        resetState();
        onClose();
        return;
      }
      if (activePreset) {
        // Load preset directly into engine
        await engine.loadPresetModel(activePreset.id, textured ? 'texture' : 'clay', loadChoice);
        if (size !== 1) {
          engine.scaleModelOrSurface(size);
        }
      } else if (sourceBytes.current && pickedFiles.length > 0) {
        // Load custom file into engine
        const cancel = new AbortController();
        cancelRef.current = cancel;
        setProgress({ fraction: 0, step: 'Starting' });
        const loaded = await engine.loadUniversalFiles(pickedFiles, undefined, loadChoice, {
          mode: detailChoice,
          keepFraction: keepPct < 100 ? keepPct / 100 : undefined,
          signal: cancel.signal,
          onProgress: (fraction, step) => setProgress({ fraction, step }),
        });
        const lighten = loaded.lighten;
        lightenOutcome = lighten;
        engine.setModelDisplayMode(textured ? 'texture' : 'clay');
        if (size !== 1) {
          engine.scaleModelOrSurface(size);
        }

        // Replace starts a clean studio; Add keeps the scene's sky, theme and grid as they are
        if (loadChoice === 'clear') {
          engine.setSkyPreset('off');
          engine.setTheme(theme);
          engine.setGrid(false);
        }

        // Save custom model to ModelStorage with Auto Preview for reuse
        try {
          // A picture of the model on its own; the whole-scene snapshot only if that fails
          const thumbnail = engine.renderLastModelThumbnail() || engine.captureSnapshot();
          const bytes = sourceBytes.current;
          // Lighten: the library keeps the lighter file, not the heavy original.
          const kept = lighten?.lighterFile ?? bytes;
          const after = lighten?.lighterFile ? lighten.report?.after : null;
          const saved: Saved3DModel = {
            id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: name.trim() || 'My model',
            originalName: name.trim() || 'My model',
            originalFormat: lighten?.lighterFile ? 'glb' : sourceFormat.current,
            originalSize: bytes.byteLength,
            compressedSize: kept.byteLength,
            savedDate: Date.now(),
            thumbnail,
            blob: kept,
            triangleCount: after?.triangles ?? (modelStats?.triangles || 0),
            vertexCount: after?.vertices ?? (modelStats?.vertices || 0),
            meshCount: 1,
            materialCount: 1,
            dimensions: modelStats?.dimensions || { x: 0, y: 0, z: 0 },
          } as Saved3DModel;
          await ModelStorage.saveModel(saved);
        } catch (storageErr) {
          console.warn('Could not persist to storage, model is still on canvas:', storageErr);
        }
      }

      haptics.trigger('success');
      onSaved(name.trim() || (activePreset ? activePreset.name : 'Model'));
      // A lightened model shows what changed before the dialog closes.
      if (lightenOutcome && (lightenOutcome.note || lightenOutcome.report?.changed)) {
        setLightenResult(lightenOutcome);
        setProgress(null);
        setStage('done');
        return;
      }
      resetState();
      onClose();
    } catch (err: any) {
      setProgress(null);
      if (err?.name === 'AbortError') {
        setStage('adjusting');
        return;
      }
      setError(err?.message || 'Could not load model onto canvas.');
      setStage('adjusting');
    }
  };

  const keepAndLoad = () => {
    if (!engine) return;
    const modelName = name.trim() || activePreset?.name || 'the imported model';
    // Only Replace asks first; Add keeps everything, so it just loads
    if (loadChoice === 'clear' && onBeforeReplace) {
      onBeforeReplace(modelName, performLoad);
      return;
    }
    void performLoad();
  };

  const bookValues={
    loadChoice,
    previewModel:activePreset?.file||pickedFiles[0]?.name||'',name:name||activePreset?.name||'',size,
    appearance:textured?'texture':'clay',detailChoice,keepPct,
    // Owner 2026-11-15: show what the Detail choice will give, before loading.
    nowTriangles:count(modelStats?.triangles??0),
    estimateTriangles:count((modelStats?.triangles??0)*(keepPct/100)),
    previewSpinning:previewControls?.isSpinning??true,
    previewWireframe:previewControls?.wireframe??false,
    rotationX:rotationOffset.x,rotationY:rotationOffset.y,rotationZ:rotationOffset.z,
  };
  const stateId=stage==='choose'?'import-model':'inspect-model-file';
  const base=MENU_BOOK.getState(stateId,bookValues) as ResolvedBookMenu|null;
  if(!base)throw new Error(`StudioImporter: model import state "${stateId}" is missing.`);
  const mapItem=(item:BookMenuItem):BookMenuItem=>{
    if(item.kind==='row-group'&&item.items)return {...item,items:item.items.map(mapItem)};
    if(item.id==='preview')return {...item,widget:'model-preview'};
    // Owner 2026-11-12 (joined icon bars, no scroll): the preview buttons stay icon-only book buttons, so they join one bar.
    if(['preview-spin','preview-clay','preview-wireframe','preview-camera'].includes(item.id))
      return {...item,disabled:!previewControls};
    if(item.id==='triangle-share')return {...item,disabled:stage!=='adjusting'||detailChoice!=='lighten'};
    if(item.id==='add-model')return {...item,disabled:!engine||stage!=='adjusting'||(!activePreset&&!sourceBytes.current)};
    // Owner 2026-11-12: no explanation line under Detail (fewer words, no scroll).
    return item;
  };
  const resolved:ResolvedBookMenu={...base,items:base.items.map(mapItem)};
  const onBack=()=>{setStage('choose');setPreviewSource(null);setPreviewControls(null);};
  const onAction=(action:string,value:unknown,item:BookMenuItem)=>{
    switch(action){
      case 'models.load_mode':chooseLoad(String(value) as 'add'|'clear'|'guide');return;
      case 'models.import.choose_file':{
        if(!fileRef.current)throw new Error('StudioImporter: file picker input is unavailable.');
        fileRef.current.click();return;
      }
      case 'models.name.set':setName(String(value));return;
      case 'models.size':setSize(Number(value));return;
      case 'models.appearance':haptics.trigger('light');setTextured(value==='texture');return;
      case 'models.detail_mode':chooseDetail(String(value) as 'lighten'|'keep');return;
      case 'models.triangle_share':setKeepPct(Number(value));return;
      case 'models.orientation.reset':handleResetOrientation();return;
      case 'models.orientation.rotate_x_90':handleRotateAxis('x',90);return;
      case 'models.orientation.rotate_y_90':handleRotateAxis('y',90);return;
      case 'models.orientation.rotate_z_90':handleRotateAxis('z',90);return;
      case 'models.orientation.rotate_y_minus_90':handleRotateAxis('y',-90);return;
      case 'models.import.commit':void keepAndLoad();return;
      case 'model_preview.toggle_spin':if(!previewControls)throw new Error('StudioImporter: preview spin control is unavailable.');previewControls.toggleSpin();return;
      case 'model_preview.toggle_clay':if(!previewControls)throw new Error('StudioImporter: preview appearance control is unavailable.');previewControls.toggleDisplayMode();return;
      case 'model_preview.toggle_wireframe':if(!previewControls)throw new Error('StudioImporter: preview wireframe control is unavailable.');previewControls.toggleWireframe();return;
      case 'model_preview.reset_camera':if(!previewControls)throw new Error('StudioImporter: preview camera control is unavailable.');previewControls.resetCamera();return;
      default:throw new Error(`StudioImporter: unexpected model import action "${action}" at ${item.bookId}.`);
    }
  };
  const renderWidget=(item:BookMenuItem,menu:ResolvedBookMenu)=>{
    if(item.widget==='model-preview')return <section key={item.bookId} className="m-group" data-book-id={item.bookId} data-book-kind="field">
      <h3 className="m-section" id="model-import-preview-label">{item.words}</h3>
      <div className="zd-import-preview"><Model3DPreview labelledBy="model-import-preview-label" model={previewSource} theme={theme}
        displayMode={textured?'texture':'clay'} rotationOffset={rotationOffset} scaleMultiplier={size}
          onStatsReady={setModelStats} onDisplayModeChange={handlePreviewDisplayMode}
        externalControls onControlsReady={setPreviewControls} /></div>
    </section>;
    if(item.widget==='model-preview-action'){
      const pressed=item.id==='preview-spin'?Boolean(menu.values.previewSpinning)
        :item.id==='preview-clay'?menu.values.appearance==='clay'
        :item.id==='preview-wireframe'?Boolean(menu.values.previewWireframe):undefined;
      return <button key={item.bookId} type="button" className="m-row" data-book-id={item.bookId}
        data-book-kind="button" data-action={item.action} aria-label={item.words}
        aria-pressed={pressed} disabled={Boolean(item.disabled)} onClick={()=>onAction(item.action,undefined,item)}>
        <span>{item.words}</span>
      </button>;
    }
    throw new Error(`StudioImporter: unexpected widget "${item.widget}" at ${item.bookId}.`);
  };
  if(!isOpen)return null;
  const visibleItems=stage==='choose'||stage==='adjusting'?resolved.items:[];
  return <MenuFrame ref={frameRef} bookId={resolved.id} menuId={resolved.menuId} testId="model-import-menu"
    sheetId="model-import" bookValues={resolved.values} title={resolved.title} icon={resolved.icon}
    surface={resolved.surface} className="m-wide" onClose={closeImporter}
    back={stage==='adjusting'} onBack={stage==='adjusting'?onBack:undefined}>
    <div className="m-content" onDragOver={event=>{if(stage==='choose')event.preventDefault();}}
      onDrop={event=>{if(stage==='choose'){event.preventDefault();void handleFiles(event.dataTransfer.files);}}}>
      {error&&<p role="alert" className="m-error">{error}</p>}
      {stage==='saving'&&<>
        <p role="status" className="m-note">{progress?`${progress.step}… ${Math.round(progress.fraction*100)}%`:'Preparing model…'}</p>
        {cancelRef.current&&<button type="button" className="m-row m-primary" data-action="models.import.cancel" onClick={()=>cancelRef.current?.abort()}>Cancel</button>}
      </>}
      {stage==='done'&&lightenResult&&<>
        {lightenResult.report?.changed&&<>
          <p role="status" className="m-note">Model detail reduced</p>
          <p className="m-note">Triangles: {count(lightenResult.report.before.triangles)} to {count(lightenResult.report.after.triangles)}</p>
          <p className="m-note">Biggest picture: {count(lightenResult.report.before.maxTextureSize)} to {count(lightenResult.report.after.maxTextureSize)} pixels</p>
          {!lightenResult.report.budgetMet&&<p className="m-note">It could not go lower without spoiling the shape.</p>}
        </>}
        {lightenResult.note&&<p className="m-note">{lightenResult.note}</p>}
        {lightenResult.report?.warnings.map(warning=><p key={warning} className="m-note">{warning}</p>)}
        <button type="button" className="m-row m-primary" onClick={closeImporter}>Done</button>
      </>}
      {visibleItems.length>0&&<BookMenuItems items={visibleItems} resolved={resolved} onAction={onAction}
        onNavigate={go=>{throw new Error(`StudioImporter: unexpected navigation to "${go}".`);}}
        renderWidget={renderWidget} />}
    </div>
    <input ref={fileRef} type="file" accept=".glb,.gltf,.obj,.fbx,.stl,.ply,.dae,.3ds,model/gltf-binary,model/gltf+json,model/obj,model/stl,application/octet-stream" hidden
      onChange={event=>{if(event.target.files?.length)void handleFiles(event.target.files);event.target.value='';}} />
  </MenuFrame>;
};
