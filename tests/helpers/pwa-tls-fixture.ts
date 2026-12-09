import { createServer, type Server } from 'node:https';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface PushFixtureRequest { readonly path: string; readonly headers: IncomingMessage['headers']; readonly body: Buffer }
export interface LocalPushFixture {
  readonly origin: string; readonly ca: Buffer; readonly requests: PushFixtureRequest[];
  respond(handler: (request: PushFixtureRequest, response: ServerResponse) => void): void;
  close(): Promise<void>;
}
/** An isolated loopback TLS server; certificate verifies the reviewed provider name. */
export async function localPushFixture(): Promise<LocalPushFixture> {
  const dir = await mkdtemp(join(tmpdir(),'tarelka-pwa-push-tls-'));
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=updates.push.services.mozilla.com','-addext','subjectAltName=DNS:updates.push.services.mozilla.com,IP:127.0.0.1','-keyout',join(dir,'key.pem'),'-out',join(dir,'cert.pem')],{stdio:'ignore'});
  const ca = await readFile(join(dir,'cert.pem')),requests:PushFixtureRequest[] = [],sockets=new Set<Duplex>();
  let handler: (request: PushFixtureRequest,response: ServerResponse)=>void = (_request,response)=>{response.writeHead(202);response.end();};
  const server: Server = createServer({key:await readFile(join(dir,'key.pem')),cert:ca},(request,response)=>{
    const chunks:Buffer[]=[];let size=0;
    request.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>16384){request.destroy();return;}chunks.push(chunk);});
    request.on('end',()=>{const observed={path:request.url??'',headers:request.headers,body:Buffer.concat(chunks)};requests.push(observed);handler(observed,response);});
  });
  server.on('connection',socket=>{sockets.add(socket);socket.once('close',()=>sockets.delete(socket));});
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve());});
  const address=server.address();if(!address||typeof address==='string')throw new Error('fixture_address_missing');
  return {origin:`https://127.0.0.1:${address.port}`,ca,requests,respond(next){handler=next;},async close(){for(const socket of sockets)socket.destroy();await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));await rm(dir,{recursive:true,force:true});}};
}
