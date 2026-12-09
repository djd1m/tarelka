import type { FastifyInstance } from 'fastify';
import type { VerificationMessage } from '../../apps/api/src/email/mailer.js';
import { SESSION_COOKIE_NAME } from '../../apps/api/src/session/create-device-session.js';

export const TEST_MAIL_CONFIG = { mode: 'test', abuseKey: 'a1'.repeat(32) } as const;
export const EMAIL_TEST_ORIGIN = 'https://tarelka.test';
export function responseCookie(response: { headers: Record<string,unknown> }): string | undefined {
  const raw=response.headers['set-cookie'];const first=Array.isArray(raw)?raw[0]:raw;
  return typeof first==='string'?new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`).exec(first)?.[1]:undefined;
}
/** Test fixture traverses actual registration202 + captured email + explicit confirm; no auth bypass. */
export async function confirmedRegistration(app: FastifyInstance, captures: VerificationMessage[], email: string, password: string, cookie?: string) {
  const issued=await app.inject({method:'POST',url:'/api/v1/auth/register',headers:{origin:EMAIL_TEST_ORIGIN},
    payload:{email,password},cookies:cookie?{[SESSION_COOKIE_NAME]:cookie}:{}});
  if(issued.statusCode!==202)return issued;
  const tokenCookie=cookie??responseCookie(issued)!;
  const message=[...captures].reverse().find(m=>m.to===email.toLowerCase());
  if(!message)throw new Error('test capture did not receive registration');
  const token=new URLSearchParams(new URL(message.url).hash.slice(1)).get('token')!;
  const completed=await app.inject({method:'POST',url:'/api/v1/auth/register/confirm',headers:{origin:EMAIL_TEST_ORIGIN},
    payload:{token},cookies:{[SESSION_COOKIE_NAME]:tokenCookie}});
  if(issued.headers['set-cookie'])completed.headers['set-cookie']=issued.headers['set-cookie'];
  return completed;
}
