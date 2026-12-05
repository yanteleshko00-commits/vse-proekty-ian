import sharp from 'sharp';
import { imageResultMetadata, ratioUnits } from './image-result.js';

export function buildImagePrompt({prompt,style,ratio,detailed,editing}) {
  const [width,height]=ratioUnits[ratio];
  return [
    prompt,
    'Visual style: '+style,
    'Canvas: '+width+':'+height+'. Respect the requested object count, placement and exclusions.',
    editing
      ? 'Apply the requested changes to the reference and preserve everything else, including framing unless explicitly requested.'
      : 'Keep important subjects and requested lettering clear of the edges so the image fits the requested frame.',
    detailed?'Render textures and lighting carefully without adding extra objects.':''
  ].filter(Boolean).join('\n');
}

export async function frameGeneratedImage(image,metadata) {
  const [unitWidth,unitHeight]=ratioUnits[metadata.requestedRatio]??[];
  if(!unitWidth||metadata.ratioMatched!==false)return {image,metadata};
  const scale=Math.floor(Math.min(metadata.width/unitWidth,metadata.height/unitHeight));
  const width=scale*unitWidth,height=scale*unitHeight;
  // Large mismatches can cut out requested subjects. Preserve the full result in that case.
  if(!scale||width*height/(metadata.width*metadata.height)<0.75)return {image,metadata};
  try {
    const bytes=Buffer.from(image.slice(image.indexOf(',')+1),'base64');
    const mime=metadata.mime;
    const cropped=await sharp(bytes,{limitInputPixels:32_000_000})
      .extract({left:Math.floor((metadata.width-width)/2),top:Math.floor((metadata.height-height)/2),width,height})
      .toFormat(mime==='image/jpeg'?'jpeg':mime==='image/png'?'png':'webp')
      .toBuffer();
    const framed='data:'+mime+';base64,'+cropped.toString('base64');
    const verified=imageResultMetadata(framed,metadata.requestedRatio);
    if(verified?.ratioMatched){
      return {image:framed,metadata:{...verified,framing:'center_crop',sourceWidth:metadata.width,sourceHeight:metadata.height}};
    }
  } catch {
    // A provider can return an image the browser supports even if this decoder cannot crop it.
  }
  return {image,metadata};
}
