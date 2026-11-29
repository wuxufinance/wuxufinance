// A short-lived, single-use PNG challenge. Answers never appear in the response or SVG text.
const glyphs={
 '2':['11110','00001','00001','01110','10000','10000','11111'],'3':['11110','00001','00001','01110','00001','00001','11110'],
 '4':['00010','00110','01010','10010','11111','00010','00010'],'5':['11111','10000','10000','11110','00001','00001','11110'],
 '6':['01111','10000','10000','11110','10001','10001','01110'],'7':['11111','00001','00010','00100','01000','01000','01000'],
 '8':['01110','10001','10001','01110','10001','10001','01110'],'9':['01110','10001','10001','01111','00001','00001','11110'],
 A:['01110','10001','10001','11111','10001','10001','10001'],B:['11110','10001','10001','11110','10001','10001','11110'],
 C:['01111','10000','10000','10000','10000','10000','01111'],D:['11110','10001','10001','10001','10001','10001','11110'],
 E:['11111','10000','10000','11110','10000','10000','11111'],F:['11111','10000','10000','11110','10000','10000','10000'],
 G:['01111','10000','10000','10111','10001','10001','01111'],H:['10001','10001','10001','11111','10001','10001','10001'],
 J:['00111','00010','00010','00010','00010','10010','01100'],K:['10001','10010','10100','11000','10100','10010','10001'],
 L:['10000','10000','10000','10000','10000','10000','11111'],M:['10001','11011','10101','10101','10001','10001','10001'],
 N:['10001','11001','10101','10011','10001','10001','10001'],P:['11110','10001','10001','11110','10000','10000','10000'],
 R:['11110','10001','10001','11110','10100','10010','10001'],S:['01111','10000','10000','01110','00001','00001','11110'],
 T:['11111','00100','00100','00100','00100','00100','00100'],U:['10001','10001','10001','10001','10001','10001','01110'],
 V:['10001','10001','10001','10001','10001','01010','00100'],W:['10001','10001','10001','10101','10101','11011','10001'],
 X:['10001','10001','01010','00100','01010','10001','10001'],Y:['10001','10001','01010','00100','00100','00100','00100'],
 Z:['11111','00001','00010','00100','01000','10000','11111']
};
const alphabet=Object.keys(glyphs).join('');
const crc=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
const u32=n=>Uint8Array.of(n>>>24,(n>>>16)&255,(n>>>8)&255,n&255);
const join=(...parts)=>{const out=new Uint8Array(parts.reduce((n,a)=>n+a.length,0));let at=0;for(const a of parts){out.set(a,at);at+=a.length;}return out;};
const chunk=(type,data)=>{const named=join(new TextEncoder().encode(type),data);return join(u32(data.length),named,u32(crc(named)));};
export const sha256=async s=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(b=>b.toString(16).padStart(2,'0')).join('');
export async function createCaptcha(){
 const seed=crypto.getRandomValues(new Uint8Array(128)),id=crypto.randomUUID(),answer=Array.from(seed.slice(0,6),b=>alphabet[b%alphabet.length]).join(''),width=190,height=58,
  pixels=new Uint8Array((width*3+1)*height),put=(x,y,r,g,b)=>{x=Math.round(x);y=Math.round(y);if(x<0||x>=width||y<0||y>=height)return;const i=y*(width*3+1)+1+x*3;pixels[i]=r;pixels[i+1]=g;pixels[i+2]=b;};
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)put(x,y,246-(x+y)%9,249-(x+y)%7,241-(x+y)%7);
 for(let i=0;i<5;i++)for(let x=0;x<width;x++)put(x,(seed[10+i]%height)+Math.sin((x+seed[20+i])/28)*8,178,193,175);
 [...answer].forEach((char,i)=>{const slant=(seed[40+i]/255-.5)*.35,y0=8+seed[50+i]%8,x0=12+i*29;
  glyphs[char].forEach((row,y)=>[...row].forEach((bit,x)=>{if(bit==='1')for(let dy=0;dy<5;dy++)for(let dx=0;dx<4;dx++)put(x0+x*4+dx+(y*5+dy-17)*slant,y0+y*5+dy,20+seed[60+i]%30,65+seed[70+i]%30,44+seed[80+i]%25);}));
 });
 for(let i=0;i<70;i++)put(seed[(i+10)%128]*width/255,seed[(i+35)%128]*height/255,156,176,149);
 const stream=new Blob([pixels]).stream().pipeThrough(new CompressionStream('deflate')),compressed=new Uint8Array(await new Response(stream).arrayBuffer()),
  header=join(u32(width),u32(height),Uint8Array.of(8,2,0,0,0)),png=join(Uint8Array.of(137,80,78,71,13,10,26,10),chunk('IHDR',header),chunk('IDAT',compressed),chunk('IEND',new Uint8Array()));
 return {id,answer,hash:await sha256(id+':'+answer),image:'data:image/png;base64,'+btoa(String.fromCharCode(...png))};
}
