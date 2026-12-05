const pngSignature=Buffer.from([137,80,78,71,13,10,26,10]);
const dataUrl=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
export const ratioUnits=Object.freeze({square:[1,1],portrait:[3,4],landscape:[4,3],vertical:[9,16],wide:[16,9]});

// Inspect the returned container before accepting a provider result.
// The browser still decodes the actual preview; this is not a full decoder.
export function imageResultMetadata(value, ratio) {
  const match=typeof value==='string' && value.length<=24_000_024 && value.match(dataUrl);
  if(!match || match[2].length%4!==0)return null;
  const bytes=Buffer.from(match[2],'base64');
  if(bytes.length>18_000_000 || bytes.toString('base64')!==match[2])return null;
  const mime=match[1];
  let width,height;
  if(mime==='image/png' && bytes.length>=45 && bytes.subarray(0,8).equals(pngSignature) &&
    bytes.readUInt32BE(8)===13 && bytes.toString('ascii',12,16)==='IHDR' &&
    bytes.readUInt32BE(bytes.length-12)===0 && bytes.toString('ascii',bytes.length-8,bytes.length-4)==='IEND'){
    width=bytes.readUInt32BE(16); height=bytes.readUInt32BE(20);
  } else if(mime==='image/jpeg' && bytes.length>=16 && bytes.readUInt16BE(0)===0xffd8 &&
    bytes.readUInt16BE(bytes.length-2)===0xffd9){
    for(let i=2;i+4<bytes.length&&bytes[i]===255;){
      const marker=bytes[++i];
      if(marker===255)continue;
      if(marker===0xda || marker===0xd9)break;
      const length=bytes.readUInt16BE(i+1);
      if(length<2 || i+length>=bytes.length)break;
      if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&length>=8){
        height=bytes.readUInt16BE(i+4); width=bytes.readUInt16BE(i+6);break;
      }
      i+=length+1;
    }
  } else if(mime==='image/webp' && bytes.length>=25 && bytes.toString('ascii',0,4)==='RIFF' &&
    bytes.toString('ascii',8,12)==='WEBP' && bytes.readUInt32LE(4)===bytes.length-8){
    const type=bytes.toString('ascii',12,16),size=bytes.readUInt32LE(16);
    if(20+size+(size%2)>bytes.length)return null;
    if(type==='VP8X' && size===10){
      width=1+bytes.readUIntLE(24,3); height=1+bytes.readUIntLE(27,3);
    }else if(type==='VP8L' && size>=5 && bytes[20]===47){
      const packed=bytes.readUInt32LE(21);
      width=(packed&0x3fff)+1; height=((packed>>>14)&0x3fff)+1;
    }else if(type==='VP8 ' && size>=10 && bytes.readUIntLE(23,3)===0x2a019d){
      width=bytes.readUInt16LE(26)&0x3fff; height=bytes.readUInt16LE(28)&0x3fff;
    }
  }
  if(!width||!height||width>8192||height>8192||width*height>32_000_000)return null;
  const units=Object.hasOwn(ratioUnits,ratio)?ratioUnits[ratio]:null;
  const expected=units?units[0]/units[1]:null;
  return {mime,width,height,requestedRatio:ratio,ratioMatched:expected ? Math.abs(width/height/expected-1)<=0.035 : null};
}
