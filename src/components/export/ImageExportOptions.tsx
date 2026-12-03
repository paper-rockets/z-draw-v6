import React from 'react';
import { IMAGE_SIZES, ImageFormat, ImageSize } from './imageExportSettings';

interface Props {
  format: ImageFormat;
  size: ImageSize;
  onFormat: (f: ImageFormat) => void;
  onSize: (s: ImageSize) => void;
}

// Same markup as MenuChoices (menu-family styles), with test ids on each button.
export const ImageExportOptions: React.FC<Props> = ({ format, size, onFormat, onSize }) => (
  <>
    <div className="zd-dialog-choices-title">File type</div>
    <div className="zd-dialog-choices" role="group" aria-label="File type">
      {(['png', 'jpg'] as ImageFormat[]).map((f) => (
        <button type="button" key={f} data-testid={`export-format-${f}`} aria-pressed={format === f} onClick={() => onFormat(f)}>
          {f.toUpperCase()}
        </button>
      ))}
    </div>
    <div className="zd-dialog-choices-title">Picture size</div>
    <div className="zd-dialog-choices" role="group" aria-label="Picture size">
      {IMAGE_SIZES.map((s) => (
        <button type="button" key={s.value} data-testid={`export-size-${s.value}`} aria-pressed={size === s.value} onClick={() => onSize(s.value)}>
          {s.label}
        </button>
      ))}
    </div>
  </>
);
