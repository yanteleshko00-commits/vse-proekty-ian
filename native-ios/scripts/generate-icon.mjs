import {mkdir,writeFile} from 'node:fs/promises';
import {brandPNG} from '../../nexora/brand.js';
const assets=new URL('../Sources/Assets.xcassets/',import.meta.url);
const appIcon=new URL('AppIcon.appiconset/',assets);
await mkdir(appIcon,{recursive:true});
await writeFile(new URL('Contents.json',assets),JSON.stringify({info:{author:'xcode',version:1}}));
await writeFile(new URL('AppIcon.png',appIcon),brandPNG(1024,false,'light'));
await writeFile(new URL('Contents.json',appIcon),JSON.stringify({images:[{filename:'AppIcon.png',idiom:'universal',platform:'ios',size:'1024x1024'}],info:{author:'xcode',version:1}}));
