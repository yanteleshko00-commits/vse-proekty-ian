// Forward only the public editor and example files. The service endpoint
// and its key stay on loopback, outside the public lobby request surface.
import {once} from 'node:events';
const files=new Set(['/project-editor.html','/project-examples.html',
  '/assets/paid-project-editor.js','/assets/project-examples.js','/assets/project-workspace.css','/api/project-examples']);
export function publicProjectRoute(method,raw){
  const path=raw.split('?')[0];
  if(method==='POST')return path==='/api/paid-project-editor';
  return (method==='GET'||method==='HEAD')&&(files.has(path)||
    /^\/api\/project-examples\/[a-z]+\/(?:archive|presentation|text|product|defense)$/.test(path));
}
export async function startProjects(){
  const {projectApp}=await import('../server.js');
  const internal=projectApp.listen(10001,'127.0.0.1');
  await once(internal,'listening');
  return projectApp;
}
