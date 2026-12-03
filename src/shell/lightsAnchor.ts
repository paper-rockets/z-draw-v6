/** Where the Light button is, so Studio Lights can open beside it (the panel loads after the tap). */
let anchor: { right: number; top: number } | null = null;
export const setLightsAnchor = (next: { right: number; top: number } | null) => { anchor = next; };
export const takeLightsAnchor = () => { const taken = anchor; anchor = null; return taken; };
