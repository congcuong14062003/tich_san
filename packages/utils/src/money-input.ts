type MoneyCurrency = 'VND' | 'USD' | 'EUR' | 'JPY';
const fractional=(currency:MoneyCurrency)=>currency==='USD'||currency==='EUR';
const group=(value:string)=>value.replace(/\B(?=(\d{3})+(?!\d))/g,'.');

function changedEnd(previous:string,next:string){
 let start=0,oldEnd=previous.length,newEnd=next.length;
 while(start<oldEnd&&start<newEnd&&previous[start]===next[start])start++;
 while(oldEnd>start&&newEnd>start&&previous[oldEnd-1]===next[newEnd-1]){oldEnd--;newEnd--;}
 return {start,end:newEnd,inserted:next.slice(start,newEnd)};
}

/** Format the edited text without converting through floating point or altering expressions. */
export function editMoneyInput(previous:string,next:string,currency:MoneyCurrency='VND'){
 if(!/^-?[\d.,]*$/.test(next))return next;
 const change=changedEnd(previous,next);
 if(!fractional(currency)&&change.inserted.length>1&&next.includes('.')&&!/^-?\d{1,3}(?:\.\d{3})+$/.test(next)){
  return /^-?\d+\.\d*$/.test(next)?next.replace('.',','):next;
 }
 if(fractional(currency)&&!next.includes(',')){
  if(change.inserted==='.')next=next.slice(0,change.start)+','+next.slice(change.start+1);
  else if(change.inserted.length>1&&/^-?\d+\.\d*$/.test(next)&&(!/^-?\d{1,3}\.\d{3}$/.test(next)||/^-?0\./.test(next)))next=next.replace('.',',');
 }
 const negative=next.startsWith('-'),unsigned=negative?next.slice(1):next;
 const parts=unsigned.split(',');
 if(parts.length>2||(!fractional(currency)&&parts.length>1)||!/^[\d.]*$/.test(parts[0])||(parts.length===2&&!/^\d*$/.test(parts[1])))return next;
 const whole=parts[0].replace(/\./g,'').replace(/^0+(?=\d)/,'');
 return (negative?'-':'')+group(whole)+(parts.length===2?','+parts[1]:'');
}
export function formatMoneyInput(value:string,currency:MoneyCurrency='VND'){
 return editMoneyInput('',value,currency);
}

/** Only valid groups are removed before parsing, including groups within VND expressions. */
export function normalizeMoneyInput(value:string){
 return value.replace(/(^|[^\d.,])(\d{1,3}(?:\.\d{3})+)(?=,|$|[^\d.,])/g,(_match,boundary:string,amount:string)=>boundary+(amount.startsWith('0.')?amount:amount.replace(/\./g,'')));
}

export function moneyInputCaret(raw:string,position:number,formatted:string){
 if(raw===formatted)return position;
 if(formatted.includes(',')&&!raw.includes(',')){
  const decimal=raw.lastIndexOf('.');
  if(decimal>=0)raw=raw.slice(0,decimal)+','+raw.slice(decimal+1);
 }
 let remaining=raw.slice(0,position).replace(/\./g,'').length,index=0;
 while(index<formatted.length&&remaining>0){if(formatted[index]!=='.')remaining--;index++;}
 return index;
}
export function moneyEditEnd(previous:string,next:string){return changedEnd(previous,next).end;}
