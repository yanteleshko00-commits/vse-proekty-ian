import test from 'node:test';
import assert from 'node:assert/strict';
import {brandPNG,serveBrand} from '../brand.js';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function get(path){let body,headers;assert.ok(serveBrand({method:'GET'},{writeHead(status,h){assert.equal(status,200);headers=h;},end(value){body=value;}},path));return {body,headers};}
test('light and dark PWA assets have matching identity and valid dimensions',()=>{
 const light=JSON.parse(get('/nexora-light.webmanifest').body),dark=JSON.parse(get('/nexora-dark.webmanifest').body);
 assert.equal(light.id,dark.id);assert.equal(light.start_url,dark.start_url);assert.notEqual(light.theme_color,dark.theme_color);
 for(const manifest of [light,dark])for(const icon of manifest.icons){const size=Number(icon.sizes.split('x')[0]);const {body,headers}=get(icon.src.split('?')[0]);assert.equal(headers['Content-Type'],'image/png');assert.equal(body.readUInt32BE(16),size);assert.equal(body.readUInt32BE(20),size);assert.match(icon.purpose,/maskable/);}
 assert.notDeepEqual(brandPNG(180,false,'light'),brandPNG(180,false,'dark'));
});
test('lobby selects install icon and manifest on system theme change',()=>{
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 const script=html.match(/<script>(\(function\(\)\{var preference=window\.matchMedia[\s\S]*?\}\)\(\);)<\/script>/)[1];
 const links={},preference={matches:false,addEventListener(_,fn){this.change=fn;}};
 vm.runInNewContext(script,{window:{matchMedia:()=>preference},document:{getElementById:id=>({setAttribute:(key,value)=>{links[id]=value;}})}});
 assert.equal(links['nx-pwa-touch-icon'],'/pwa-icon-light-180.png?v=1');
 preference.matches=true;preference.change();assert.equal(links['nx-pwa-touch-icon'],'/pwa-icon-dark-180.png?v=1');assert.equal(links['nx-pwa-manifest'],'/nexora-dark.webmanifest?v=1');
});
