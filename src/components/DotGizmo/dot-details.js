/** Shared, engine-neutral detail UI for the approved Dot revision. */
export function rotationTicks(handle, hand=19.38) {
  if(!handle)return '';
  const angle=Math.atan2(handle.p.y-150,handle.p.x-150), radius=hand*1.8;
  return `<g data-dot-ticks="true" stroke="#eeeae3" stroke-width="1.4" pointer-events="none">${[-30,-15,0,15,30].map(deg=>{
    const a=angle+deg*Math.PI/180, r2=radius+(deg===0?5:3.5);
    return `<line x1="${handle.p.x+Math.cos(a)*radius}" y1="${handle.p.y+Math.sin(a)*radius}" x2="${handle.p.x+Math.cos(a)*r2}" y2="${handle.p.y+Math.sin(a)*r2}"/>`;
  }).join('')}</g>`;
}

export function mountDotDetails(svg,hooks) {
  const doc=svg.ownerDocument, win=doc.defaultView;
  const host=doc.createElement('div');host.dataset.dotDetails='';
  const previousOutline=svg.style.outline;svg.style.outline='none';
  const focusStyle=doc.createElementNS('http://www.w3.org/2000/svg','style');
  focusStyle.textContent='svg:focus-visible [data-dot-hub]{stroke:#f2ede6;stroke-width:2.4}';
  const decorate=()=>{if(!svg.querySelector('style[data-dot-focus]')){const style=focusStyle.cloneNode(true);style.setAttribute('data-dot-focus','');svg.prepend(style)}};
  const focusObserver=new MutationObserver(decorate);focusObserver.observe(svg,{childList:true});decorate();
  host.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:1000';
  const root=host.attachShadow({mode:'open'});
  root.innerHTML=`<style>
  *{box-sizing:border-box} [hidden]{display:none!important}
  :host{font:13px/1.4 Geist,system-ui,sans-serif;color:#f0eee9}
  button,input,select{font:inherit;color:inherit}button{cursor:pointer}
  button:disabled{cursor:default;opacity:.45}button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #f0eee9;outline-offset:3px}
  .surface{position:fixed;pointer-events:auto;background:#2b2e33;border:1px solid #676b72;border-radius:9px;box-shadow:0 6px 18px #0005;max-width:calc(100vw - 16px)}
  #readout{padding:6px 10px;min-height:36px;font-variant-numeric:tabular-nums;white-space:nowrap}
  #menu{width:178px;padding:4px}#menu button{display:block;width:100%;min-height:44px;padding:10px 12px;text-align:left;border:0;background:none;border-radius:5px}#menu button:hover{background:#3c4047}
  #exact{width:214px;padding:14px}h2{font:500 14px/1.3 Geist,system-ui,sans-serif;margin:0 0 12px}
  .fields{display:flex;gap:8px;margin-bottom:12px}select{width:66px;border:1px solid #71767e;border-radius:5px;background:#24272c;padding:8px}
  input{width:100%;min-width:0;font-size:16px;font-variant-numeric:tabular-nums;background:#24272c;border:1px solid #71767e;border-radius:5px;padding:8px;caret-color:#fff}
  .unit{align-self:center;color:#dedbd5} .actions{display:flex;gap:8px}.actions button{flex:1;min-height:40px;border-radius:6px;border:1px solid #747980;background:#3b3f46} .actions button:hover{background:#4a5059}
  #error{color:#ffb3bf;margin:0 0 10px;font-size:12px}::selection{background:#6a707d;color:white}
  @media(prefers-reduced-motion:reduce){*{scroll-behavior:auto}}
  </style>
  <button class="surface" id="readout" type="button" hidden aria-label="Enter exact value"></button>
  <div class="surface" id="menu" role="menu" aria-label="Navigator shortcuts" hidden>
    <button type="button" role="menuitem" data-action="exact">Exact value…</button>
    <button type="button" role="menuitem" data-action="pivot">Edit pivot</button>
    <button type="button" role="menuitem" data-action="options">Options</button>
  </div>
  <form class="surface" id="exact" role="dialog" aria-labelledby="title" hidden>
    <h2 id="title"></h2><div class="fields"><select id="axis" aria-label="Axis"></select><input id="value" aria-label="Exact value" type="number" step="any" required><span class="unit" id="unit"></span></div>
    <p id="error" hidden role="alert"></p><div class="actions"><button type="button" id="close">Cancel</button><button type="submit">Apply</button></div>
  </form>`;
  doc.body.append(host);
  const readout=root.querySelector('#readout'), menu=root.querySelector('#menu'), form=root.querySelector('#exact'), input=root.querySelector('#value'), select=root.querySelector('#axis'), title=root.querySelector('#title'), unit=root.querySelector('#unit'), error=root.querySelector('#error');
  const ac=new AbortController();let hold=null, hide=null, pointer=null, held=false, last={mode:'move',axis:0,x:150,y:150}, edit=null, returnFocus=null;
  const clearHold=()=>{if(hold!==null)win.clearTimeout(hold);hold=null};
  const svgPoint=(x,y)=>{const m=svg.getScreenCTM();return m?new DOMPoint(x,y).matrixTransform(m):new DOMPoint(16,16)};
  const place=(el,x,y)=>{
    let p=svgPoint(x,y);const rect=svg.getBoundingClientRect();
    if(p.y+el.offsetHeight>win.innerHeight-8||p.x+el.offsetWidth>win.innerWidth-8){
      p=new DOMPoint(rect.left+rect.width/2-el.offsetWidth/2,rect.top+rect.height*.24-el.offsetHeight-14);
    }
    el.style.left=`${Math.max(8,Math.min(win.innerWidth-el.offsetWidth-8,p.x))}px`;
    el.style.top=`${Math.max(8,Math.min(win.innerHeight-el.offsetHeight-8,p.y))}px`;
  };
  const close=()=>{menu.hidden=true;form.hidden=true;error.hidden=true;edit=null};
  const restore=()=>{close();const target=returnFocus?.isConnected&&returnFocus.matches('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]')&&returnFocus.getClientRects().length&&!returnFocus.disabled?returnFocus:svg;target.focus()};
  const valueInfo=()=>{const axis=Number(select.value);const mode=edit?.mode||'move';title.textContent=`${hooks.axisName(axis)} ${mode==='turn'?'rotation':mode==='size'?'scale':'position'}`;unit.textContent=mode==='turn'?'°':mode==='size'?'×':'m';input.min=mode==='size'?'0.1':'';input.value=String(Number(hooks.read(mode,axis).toFixed(4)))};
  const openExact=()=>{if(!hooks.canEdit())return;returnFocus=root.activeElement||doc.activeElement;close();const mode=hooks.mode()==='orbit'?'move':hooks.mode();edit={mode,axis:last.axis};select.innerHTML='';[0,1,2].forEach(i=>{const o=doc.createElement('option');o.value=String(i);o.textContent=hooks.axisName(i);select.append(o)});select.value=String(last.axis);valueInfo();form.hidden=false;place(form,last.x+24,last.y+22);input.focus();input.select()};
  const showMenu=()=>{close();returnFocus=svg;root.querySelector('[data-action=exact]').disabled=!hooks.canEdit();root.querySelector('[data-action=pivot]').hidden=!hooks.onEditPivot;root.querySelector('[data-action=options]').hidden=!hooks.onOptions;menu.hidden=false;place(menu,150,235);menu.querySelector('button:not([disabled])')?.focus()};
  const down=e=>{if(e.button!==0)return;close();const m=svg.getScreenCTM();if(!m)return;const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(m.inverse());if(Math.hypot(p.x-150,p.y-150)>23)return;pointer={id:e.pointerId,x:e.clientX,y:e.clientY};held=false;hold=win.setTimeout(()=>{hold=null;if(!pointer)return;held=true;hooks.cancelPointer();showMenu()},500)};
  const move=e=>{if(pointer?.id!==e.pointerId)return;if(Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)>=4)clearHold();if(held){e.preventDefault();e.stopImmediatePropagation()}};
  const up=e=>{if(pointer?.id!==e.pointerId)return;clearHold();pointer=null;if(held){held=false;e.preventDefault();e.stopImmediatePropagation()}};
  svg.addEventListener('pointerdown',down,{capture:true,signal:ac.signal});svg.addEventListener('pointermove',move,{capture:true,signal:ac.signal});svg.addEventListener('pointerup',up,{capture:true,signal:ac.signal});svg.addEventListener('pointercancel',()=>{clearHold();pointer=null;held=false},{capture:true,signal:ac.signal});
  svg.addEventListener('contextmenu',e=>{e.preventDefault();clearHold();hooks.cancelPointer();showMenu()},{signal:ac.signal});
  svg.addEventListener('keydown',e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();hooks.cancelPointer();showMenu()}},{signal:ac.signal});
  doc.addEventListener('pointerdown',e=>{if(!e.composedPath().includes(host)&&!e.composedPath().includes(svg)){close();readout.hidden=true}},{capture:true,signal:ac.signal});
  win.addEventListener('keydown',e=>{if(e.key==='Escape'&&(!menu.hidden||!form.hidden||pointer||hooks.isInteracting?.())){clearHold();pointer=null;held=false;hooks.cancelPointer();readout.hidden=true;restore()}},{signal:ac.signal});
  root.addEventListener('keydown',e=>{if(e.key==='Tab'&&!form.hidden){const focus=[select,input,...form.querySelectorAll('button')],idx=focus.indexOf(root.activeElement);if(e.shiftKey&&idx===0){e.preventDefault();focus.at(-1).focus()}else if(!e.shiftKey&&idx===focus.length-1){e.preventDefault();focus[0].focus()}}if(!menu.hidden&&['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const buttons=[...menu.querySelectorAll('button')].filter(b=>!b.hidden&&!b.disabled);const i=buttons.indexOf(root.activeElement);const next=e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;buttons[next]?.focus()}},{signal:ac.signal});
  let readoutTouch=null, lastTouchOpen=0;
  readout.style.touchAction='manipulation';
  readout.addEventListener('focus',()=>{if(hide!==null)win.clearTimeout(hide)},{signal:ac.signal});
  readout.addEventListener('pointerdown',e=>{if(e.pointerType==='touch')readoutTouch={id:e.pointerId,x:e.clientX,y:e.clientY}},{signal:ac.signal});
  readout.addEventListener('pointercancel',()=>{readoutTouch=null},{signal:ac.signal});
  readout.addEventListener('pointerup',e=>{if(readoutTouch?.id===e.pointerId&&Math.hypot(e.clientX-readoutTouch.x,e.clientY-readoutTouch.y)<8){lastTouchOpen=Date.now();e.preventDefault();openExact()}readoutTouch=null},{signal:ac.signal});
  readout.addEventListener('click',()=>{if(Date.now()-lastTouchOpen>500)openExact()},{signal:ac.signal});select.addEventListener('change',()=>{last.axis=Number(select.value);error.hidden=true;valueInfo()},{signal:ac.signal});
  root.querySelector('#close').addEventListener('click',restore,{signal:ac.signal});
  menu.addEventListener('click',e=>{const action=e.target.closest('[data-action]')?.dataset.action;if(action==='exact')openExact();else if(action==='pivot'){close();hooks.onEditPivot?.()}else if(action==='options'){close();hooks.onOptions?.()}},{signal:ac.signal});
  form.addEventListener('submit',e=>{e.preventDefault();const n=Number(input.value);if(!input.value||!Number.isFinite(n)||(edit.mode==='size'&&n<.1)){error.textContent=edit.mode==='size'?'Enter a scale of 0.1 or greater.':'Enter a valid number.';error.hidden=false;return}try{hooks.apply(edit.mode,Number(select.value),n);readout.hidden=true;restore()}catch{error.textContent='Could not apply that value. Try again.';error.hidden=false}},{signal:ac.signal});
  svg.setAttribute('tabindex','0');svg.setAttribute('aria-label','Navigator. Tap center to change mode; hold for shortcuts.');
  const feedback=(mode,axis,x,y)=>{if(!hooks.canEdit()||mode==='orbit')return;last={mode,axis,x,y};if(hide!==null)win.clearTimeout(hide);const v=hooks.read(mode,axis);readout.textContent=`${v>=0?'+':''}${Number(v.toFixed(2))}${mode==='turn'?'°':mode==='size'?'×':' m'}`;readout.hidden=false;place(readout,x+32,y-40)};
  return {feedback,end(){clearHold();if(hide!==null)win.clearTimeout(hide);hide=win.setTimeout(()=>{readout.hidden=true},8000)},close(){clearHold();pointer=null;held=false;close();readout.hidden=true},dispose(){clearHold();if(hide!==null)win.clearTimeout(hide);ac.abort();focusObserver.disconnect();svg.style.outline=previousOutline;svg.querySelector('style[data-dot-focus]')?.remove();host.remove()}};
}

