/** Conservative classification covers the encoded static spellings Next may route to these pages. */
export function emailConfirmationPath(pathname: string): string | null {
  let path=pathname;
  for(let n=0;n<8;n++){
    const canonical=path.replace(/\/+$/,'');
    if(['/auth/confirm-registration','/auth/verify-email'].includes(canonical))return canonical;
    try {const decoded=decodeURIComponent(path);if(decoded===path)break;path=decoded;}catch{return null;}
  }
  return null;
}

export const isEmailConfirmationPath=(pathname:string):boolean=>emailConfirmationPath(pathname)!==null;

/** Native synchronous head script. No async queue, persistent storage, request, analytics or token logging. */
export const EMAIL_PROOF_BOOTSTRAP = `(function(){var h=location.hash;history.replaceState(null,'',location.pathname+location.search);var t=new URLSearchParams(h.slice(1)).get('token')||'';window.__n4EmailProof={token:/^[A-Za-z0-9_-]{43}$/.test(t)?t:''};})();`;
