export type EmailAction = 'send' | 'verify' | 'register';
export type EmailProofOutcome = { kind: 'accepted' | 'complete' | 'already_verified' }
  | { kind: 'error'; code: string; message: string; retryAfter?: number };
const paths = {send:'/api/v1/auth/email-verification/send',verify:'/api/v1/auth/email-verification/confirm',register:'/api/v1/auth/register/confirm'} as const;
export async function emailProofRequest(action: EmailAction, token?: string, password?: string): Promise<EmailProofOutcome> {
  try {
    const response=await fetch(paths[action],{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(action==='send'?{}:{token,...(password?{password}:{})})});
    const body=await response.json().catch(()=>null);
    if(action==='send' && response.status===202 && body?.data?.delivery_state==='accepted')return {kind:'accepted'};
    if(action==='send' && response.status===200 && body?.data?.already_verified===true)return {kind:'already_verified'};
    if(action==='verify' && response.status===200 && body?.data?.email_verified===true || action==='register' && response.status===201 && body?.data?.registration_complete===true)return {kind:'complete'};
    const code=typeof body?.error?.code==='string'?body.error.code:'unavailable';
    const messages:Record<string,string>={email_unavailable:'Отправка писем пока не подключена. Попробуйте позже.',
      email_delivery_unknown:'Не удалось подтвердить отправку. Проверьте почту или повторите позже.',
      email_delivery_failed:'Не удалось отправить письмо. Повторите позже.',
      verification_invalid:'Ссылка недействительна или устарела. Войдите в приложение и запросите новое письмо.',
      authentication_required:'Нужно войти в тот же аккаунт.',already_authenticated:'Сначала выйдите из текущего аккаунта.',
      registration_password_required:'Введите пароль, который указали при регистрации.',rate_limited:'Слишком много попыток. Повторите позже.'};
    return {kind:'error',code,message:messages[code]??'Не удалось подтвердить действие. Попробуйте ещё раз.',...(response.status===429?{retryAfter:Number(response.headers.get('Retry-After'))||60}:{})};
  }catch{return {kind:'error',code:'network',message:'Нет соединения. Проверьте сеть и повторите действие.'};}
}
