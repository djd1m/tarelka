import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ApiConfig } from '@n4/shared';
import { CANON, fail, ok } from '@n4/shared';
import { hashPassword, isValidPassword, normalizeEmail } from '../auth/password.js';
import { SESSION_COOKIE_NAME } from '../session/create-device-session.js';
import { clientAddressFrom, toIpPrefix } from '../session/ip-prefix.js';
import { EmailError, EmailVerificationStore, type Issuance } from './store.js';
import { syntheticRecipient, VerificationMailer } from './mailer.js';
import { clearObsoletePwaCookie, pwaInstallationHash } from '../session/pwa-proof.js';

const PATHS = new Set(['/api/v1/auth/register','/api/v1/auth/register/confirm',
  '/api/v1/auth/email-verification/send','/api/v1/auth/email-verification/confirm']);

/** Privacy hook precedes limiter; request validation follows limiter, both before parse. */
export function registerEmailPrivacy(app: FastifyInstance): void {
  app.addHook('onRequest',async (request,reply)=>{
    // The router supplies this registered pattern even for percent-encoded spellings.
    if(request.routeOptions.url?.startsWith('/api/v1/auth/'))
      reply.header('Cache-Control','private, no-store').header('Referrer-Policy','no-referrer');
  });
}
export function registerEmailBoundary(app: FastifyInstance, origin: string): void {
  app.addHook('onRequest',async (request,reply)=>{
    const path=request.routeOptions.url;
    if(request.method!=='POST' || path===undefined || !PATHS.has(path))return;
    if(request.headers.origin!==origin)return reply.code(403).send(fail('origin_not_allowed','Источник запроса не разрешён.'));
    if(!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type']??''))return reply.code(422).send(fail('invalid_request','Нужен JSON.'));
  });
}
function objectBody(value: unknown, allowed: string[], required: string[]): Record<string,unknown> {
  if(typeof value!=='object' || value===null || Array.isArray(value))throw new EmailError(422,'invalid_request');
  const body=value as Record<string,unknown>;
  if(Object.keys(body).some(k=>!allowed.includes(k)) || required.some(k=>!Object.hasOwn(body,k)))throw new EmailError(422,'invalid_request');
  return body;
}
function tokenBody(value: unknown, registration: boolean): {token:string;password?:string} {
  const body=objectBody(value,registration?['token','password']:['token'],['token']);
  if(typeof body.token!=='string' || !/^[A-Za-z0-9_-]{43}$/.test(body.token))throw new EmailError(422,'invalid_request');
  if(body.password!==undefined && !isValidPassword(body.password))throw new EmailError(422,'invalid_password');
  return {token:body.token,...(typeof body.password==='string'?{password:body.password}:{})};
}
function refusal(reply: FastifyReply, error: unknown) {
  const e=error instanceof EmailError?error:new EmailError(503,'email_unavailable');
  if(e.retryAfter!==undefined)reply.header('Retry-After',String(e.retryAfter));
  const messages: Record<string,string>={email_unavailable:'Отправка писем пока недоступна. Попробуйте позже.',
    email_taken:'На эту почту уже есть аккаунт — войдите.',already_authenticated:'Сначала выйдите из текущего аккаунта.',
    registration_password_required:'Введите пароль, который указали при регистрации.',
    verification_invalid:'Ссылка недействительна или устарела. Запросите новое письмо.',
    authentication_required:'Войдите в тот же аккаунт или повторно откройте регистрацию.',
    rate_limited:'Слишком много попыток. Повторите позже.',invalid_email:'Почта не похожа на адрес.',
    invalid_password:'Пароль — от 8 до 200 знаков.',email_delivery_unknown:'Не удалось подтвердить отправку. Проверьте почту или повторите позже.',
    email_delivery_failed:'Не удалось отправить письмо. Повторите позже.'};
  return reply.code(e.status).send(fail(e.code,messages[e.code]??'Действие недоступно. Повторите позже.'));
}
function setCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(SESSION_COOKIE_NAME,token,{httpOnly:true,secure:true,sameSite:'lax',path:'/',maxAge:CANON.anonymousDiaryDays*86400});
}
export function registerEmailVerificationRoutes(app: FastifyInstance, deps: {
  config: ApiConfig; store: EmailVerificationStore; mailer: VerificationMailer;
}): void {
  const {store,mailer,config}=deps;
  const cookie=(r: FastifyRequest)=>r.cookies[SESSION_COOKIE_NAME];
  async function deliver(issue: Issuance, reply: FastifyReply) {
    if(issue.issuedCookie)setCookie(reply,issue.issuedCookie);
    clearObsoletePwaCookie(reply,issue.clearPwaCookie);
    const path=issue.registration?'/auth/confirm-registration':'/auth/verify-email';
    const url=new URL(path,config.appOrigin);url.hash='token='+issue.token;
    const outcome=await mailer.send({to:issue.email,url:url.href},issue.id);
    try { await store.delivery(issue.id,outcome); }
    catch { throw new EmailError(503,'email_delivery_unknown'); }
    if(outcome!=='accepted')throw new EmailError(503,outcome==='failed'?'email_delivery_failed':'email_delivery_unknown');
    return reply.code(202).send(ok(issue.registration?{verification_required:true,email:issue.email}:{delivery_state:'accepted'}));
  }
  app.post('/api/v1/auth/register',{bodyLimit:4096},async (request,reply)=>{
    try {
      const body=objectBody(request.body,['email','password'],['email','password']);
      const email=normalizeEmail(body.email);
      if(email===null)throw new EmailError(422,'invalid_email');
      if(!isValidPassword(body.password))throw new EmailError(422,'invalid_password');
      if(!mailer.available || mailer.full)throw new EmailError(503,'email_unavailable');
      if(config.mail.mode==='test' && !syntheticRecipient(email))throw new EmailError(422,'invalid_email');
      const passwordHash=await hashPassword(body.password);
      const issue=await store.issue({cookie:cookie(request),installationHash:pwaInstallationHash(request),ip:toIpPrefix(clientAddressFrom(request.headers['x-forwarded-for'],request.ip)),registration:{email,passwordHash}});
      return await deliver(issue!,reply);
    } catch(error) { return refusal(reply,error); }
  });
  app.post('/api/v1/auth/register/confirm',{bodyLimit:4096},async (request,reply)=>{
    try {const body=tokenBody(request.body,true);const clearPwa=await store.completeRegistration(body.token,cookie(request),body.password,pwaInstallationHash(request));
      clearObsoletePwaCookie(reply,clearPwa);
      return reply.code(201).send(ok({registration_complete:true}));
    }catch(error){return refusal(reply,error);}
  });
  app.post('/api/v1/auth/email-verification/send',{bodyLimit:4096},async (request,reply)=>{
    try {
      objectBody(request.body,[],[]);
      if(!mailer.available || mailer.full)throw new EmailError(503,'email_unavailable');
      const issue=await store.issue({cookie:cookie(request),installationHash:pwaInstallationHash(request),ip:toIpPrefix(clientAddressFrom(request.headers['x-forwarded-for'],request.ip))});
      if(!issue)return reply.code(200).send(ok({already_verified:true}));
      return await deliver(issue,reply);
    }catch(error){return refusal(reply,error);}
  });
  app.post('/api/v1/auth/email-verification/confirm',{bodyLimit:4096},async (request,reply)=>{
    try {const body=tokenBody(request.body,false);const clearPwa=await store.confirmExisting(body.token,cookie(request),pwaInstallationHash(request));
      clearObsoletePwaCookie(reply,clearPwa);
      return reply.code(200).send(ok({email_verified:true}));
    }catch(error){return refusal(reply,error);}
  });
}
