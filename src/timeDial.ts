export const twoDigits=(value:number)=>String(value).padStart(2,'0');
export const validClock=(hours:string,minutes:string)=>/^\d{1,2}$/.test(hours)&&/^\d{1,2}$/.test(minutes)&&Number(hours)<24&&Number(minutes)<60;
export function dialPoint(index:number,steps:number,radius:number) {
  const angle=index*2*Math.PI/steps;
  return {x:50+Math.sin(angle)*radius,y:50-Math.cos(angle)*radius};
}
export function dialValue(x:number,y:number,mode:'hours'|'minutes') {
  const angle=(Math.atan2(x,-y)+2*Math.PI)%(2*Math.PI);
  if(mode==='minutes')return Math.round(angle*60/(2*Math.PI))%60;
  const slot=Math.round(angle*12/(2*Math.PI))%12;
  return Math.hypot(x,y)>.36 ? (slot?slot+12:0) : (slot||12);
}
export function localToday(date=new Date()) {
  return `${date.getFullYear()}-${twoDigits(date.getMonth()+1)}-${twoDigits(date.getDate())}`;
}
