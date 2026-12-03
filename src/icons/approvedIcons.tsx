import React from 'react';
import type { LucideIcon, LucideProps } from 'lucide-react';

const files = import.meta.glob('../assets/icons/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const bodies: Record<string, string> = {};
const filledIcons = new Set<string>();
for (const [path, svg] of Object.entries(files)) {
  const name = path.split('/').pop()!.replace('.svg', '');
  bodies[name] = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  if (svg.includes('<g fill="currentColor" stroke="none"')) filledIcons.add(name);
}

/** The approved SVG artwork, with the same sizing and accessibility props as library icons. */
function icon(name: string): LucideIcon {
  const Icon = React.forwardRef<SVGSVGElement, LucideProps & { weight?: string }>(
    ({ size = 24, width, height, strokeWidth = 1.35, color = 'currentColor', weight: _weight, absoluteStrokeWidth, children: _children, ...props }, ref) => (
      <svg ref={ref} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"
        width={width ?? size} height={height ?? size} fill="none" stroke={filledIcons.has(name) ? 'none' : color}
        strokeWidth={absoluteStrokeWidth ? Number(strokeWidth) * 24 / Number(size) : strokeWidth}
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
        {...props} data-app-icon={name} data-filled-icon={filledIcons.has(name) ? '' : undefined} dangerouslySetInnerHTML={{ __html: bodies[name] }} />
    )
  );
  Icon.displayName = 'AppIcon(' + name + ')';
  return Icon;
}

export const Plus = icon('add');
export const Eraser = icon('erase');
export const Pipette = icon('eyedropper');
export const MousePointer2 = icon('select');
export const MousePointer = icon('select');
export const Pencil = icon('pen');
export const PenLine = icon('pen');
export const PenTool = icon('pen');
export const PencilSimple = icon('pen');
export const Paintbrush = icon('brush-shape');
export const PaintbrushVertical = icon('brush-shape');
export const Undo = icon('undo');
export const Undo2 = icon('undo');
export const Redo = icon('redo');
export const Redo2 = icon('redo');
export const Trash = icon('delete');
export const Trash2 = icon('delete');
export const Copy = icon('duplicate');
export const ChevronDown = icon('chevron-down');
export const ChevronUp = icon('chevron-up');
export const ChevronLeft = icon('chevron-left');
export const ChevronRight = icon('chevron-right');
export const CaretDown = icon('chevron-down');
export const CaretRight = icon('chevron-right');
export const X = icon('close');
export const Xmark = icon('close');
export const Ruler = icon('guide');
export const Spline = icon('bend-path');
export const FlipHorizontal2 = icon('mirror');
export const Focus = icon('reset-position');
export const Layers = icon('stage');
export const Layers2 = icon('stage');
export const Layers3 = icon('stage');
export const Stack = icon('stage');
export const Boxes = icon('primitives');
export const Shapes = icon('primitives');
export const Wand2 = icon('assist');
export const Clipboard = icon('clipboard');
