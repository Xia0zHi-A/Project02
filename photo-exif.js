/* Read only photographic EXIF fields. No location or maker-note collection. */
(() => {
  function parseDate(raw) {
    const match = /^(\d{4})[:/-](\d{1,2})[:/-](\d{1,2})/.exec(String(raw || '').trim());
    if (!match) return '';
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return '';
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() + 1 !== month || date.getDate() !== day) return '';
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  function parse(buffer) {
    try {
      const d=new DataView(buffer); let start=-1,end=d.byteLength;
      const ascii=(p,n)=>String.fromCharCode(...new Uint8Array(buffer,p,n));
      if(d.getUint16(0)===0xffd8) {
        let p=2;
        while(p+4<=end) {if(d.getUint8(p)!==255)break;const marker=d.getUint8(p+1);if(marker===218||marker===217)break;const length=d.getUint16(p+2);if(length<2||p+2+length>end)break;if(marker===225&&length>=8&&ascii(p+4,6)==='Exif\0\0'){start=p+10;end=p+2+length;break;}p+=2+length;}
      } else if(ascii(0,4)==='RIFF'&&ascii(8,4)==='WEBP') {
        for(let p=12;p+8<=end;){const n=d.getUint32(p+4,true);if(p+8+n>end)break;if(ascii(p,4)==='EXIF'){start=p+8;if(n>=6&&ascii(start,6)==='Exif\0\0')start+=6;end=p+8+n;break;}p+=8+n+(n%2);}
      } else if(d.getUint32(0)===0x89504e47) {
        for(let p=8;p+12<=end;){const n=d.getUint32(p);if(p+12+n>end)break;if(ascii(p+4,4)==='eXIf'){start=p+8;end=start+n;break;}p+=12+n;}
      }
      if(start<0||start+8>end)return {};
      const le=d.getUint16(start)===0x4949;
      if(!le&&d.getUint16(start)!==0x4d4d)return {};
      const u16=p=>{if(p<start||p+2>end)throw Error();return d.getUint16(p,le);};
      const u32=p=>{if(p<start||p+4>end)throw Error();return d.getUint32(p,le);};
      if(u16(start+2)!==42)return {};
      const result={};const dates={};const visited=new Set();
      function ifd(offset,depth=0) {
        if(depth>2||visited.has(offset))return;visited.add(offset);
        const base=start+offset,n=Math.min(u16(base),256);
        for(let i=0;i<n;i++) {
          const p=base+2+i*12;if(p+12>end)break;
          const tag=u16(p),type=u16(p+2),count=u32(p+4);
          if(tag===0x8769){ifd(u32(p+8),depth+1);continue;}
          const dateKey={0x9003:'original',0x9004:'digitized',0x0132:'modify'}[tag];
          const key={0x0110:'camera',0xa434:'lens',0x829a:'exposure',0x8827:'iso',0x829d:'aperture',0x920a:'focalLength'}[tag];
          if(!key&&!dateKey)continue;
          const size={2:1,3:2,4:4,5:8}[type];if(!size||!count||count>4096)continue;
          const pos=count*size<=4?p+8:start+u32(p+8);if(pos<start||pos+count*size>end)continue;
          if(dateKey){if(type===2)dates[dateKey]=ascii(pos,count).replace(/\0.*$/s,'').trim();continue;}
          if(type===2)result[key]=ascii(pos,count).replace(/\0.*$/s,'').trim();
          else {const value=type===3?u16(pos):type===4?u32(pos):u32(pos)/u32(pos+4);if(Number.isFinite(value)&&value>0)result[key]=value;}
        }
      }
      ifd(u32(start+4));
      const date=parseDate(dates.original)||parseDate(dates.digitized)||parseDate(dates.modify);
      if(date)result.date=date;
      return result;
    } catch {return {};}
  }
  const cache=new Map();
  async function read(photo) {
    if(photo.exif)return photo.exif;
    if(!cache.has(photo.src))cache.set(photo.src,(async()=>{try{const response=await fetch(photo.src);if(!response.ok)return {};return parse(await response.arrayBuffer());}catch{return {};}})());
    return cache.get(photo.src);
  }
  async function readDate(photo, { fallbackPhotoDate = false } = {}) {
    if(!photo)return '';
    const fromExif=parseDate(photo.exif?.date);
    if(fromExif)return fromExif;
    if(!photo.exif){
      const parsed=await read(photo);
      const fetched=parseDate(parsed?.date);
      if(fetched)return fetched;
    }
    return fallbackPhotoDate ? parseDate(photo.date) : '';
  }
  window.photoExif={parse,read,parseDate,readDate};
})();
