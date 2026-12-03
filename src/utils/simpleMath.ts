/** Existing keypad arithmetic, shared with inline fields. Only arithmetic characters are accepted. */
export function evaluateSimpleMath(expr:string):number|null {
 const source=expr.trim();
 if(!source||!/^[-+*/.\d\s]+$/.test(source)||/[+*/-]\s*$/.test(source))return null;
 try{
  const result=Function(`'use strict'; return (${source})`)();
  return typeof result==='number'&&Number.isFinite(result)?result:null;
 }catch{return null;}
}
