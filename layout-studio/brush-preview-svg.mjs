const ownColours = new Set(['holographic_foil', 'terrazzo_fleck', 'rocket_ribbon']);
const largeViewBox = '6 3.5 108 32.5';
// Owner 2026-11-22 (Brushes menu): a short wide strip under the brush name; the stroke fills the width and the middle
// band of the picture is shown (shown with preserveAspectRatio slice, so other widths crop instead of shrinking).
const stripViewBox = '6 12.55 108 14.4';

export function brushPreviewSvg(registry, brushId, id, lookUrl = '', options = {}) {
 const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
 // Strips (2026-11-22): a picture drawn in the strip's own shape wins over cropping the 3.3 : 1 picture.
 const ownStrip = options.strip && registry.strips?.[brushId];
 let source = ownStrip || registry.samples[brushId] || registry.samples.__fallback__;
 if (ownStrip) options = { ...options, strip: false, large: false };
 if (!source) throw new Error(`Brush preview missing: ${brushId}`);
 if (!lookUrl) source = source.replace(/<pattern\b[\s\S]*?<\/pattern>/, '').replaceAll('url(#__ID__-look)', 'currentColor');
 source = source.replaceAll('__ID__', escape(id)).replaceAll('__LOOK_URL__', escape(lookUrl));
 if (options.strip) source = source.replace('viewBox="0 0 120 36"', `viewBox="${stripViewBox}"`).replace('preserveAspectRatio="xMidYMid meet"', 'preserveAspectRatio="xMidYMid slice"');
 else if (options.large) source = source.replace('viewBox="0 0 120 36"', `viewBox="${largeViewBox}"`);
 const tint = options.tint;
 if (!/^#[a-f\d]{6}$/i.test(tint || '') || ownColours.has(brushId)) return source;

 // Keep the sample's shadows, highlights and transparency while recolouring its midtone.
 const idTint = `${escape(id)}-tint`;
 const channels = [1, 3, 5].map(index => parseInt(tint.slice(index, index + 2), 16) / 255);
 const transfers = channels.map((channel, index) =>
  `<feFunc${'RGB'[index]} type="table" tableValues="0 ${channel * 0.64} ${channel} ${(1 + channel) / 2} 1"/>`
 ).join('');
 return source.replace(/^(<svg\b[^>]*>)([\s\S]*)(<\/svg>)$/, (_match, open, image, close) =>
  `${open}<defs><filter id="${idTint}" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="0"/><feComponentTransfer>${transfers}</feComponentTransfer></filter></defs><g filter="url(#${idTint})">${image}</g>${close}`
 );
}
