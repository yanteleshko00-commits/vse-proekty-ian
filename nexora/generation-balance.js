// Public markup only; the balance is fetched from the current signed session.
const css='<style id="nx-balance-style">[data-nx-balance]{display:inline-flex!important;align-items:center;gap:5px;flex:0 0 auto;min-height:32px;padding:4px 8px;box-sizing:border-box;border:1px solid var(--nx-a-line,var(--nx-line,currentColor));border-radius:11px;color:inherit;font:600 12px/1.15 system-ui,-apple-system,sans-serif;white-space:nowrap;letter-spacing:0;text-decoration:none}[data-nx-balance] b{font-size:15px;font-variant-numeric:tabular-nums}[data-nx-balance]:focus-visible{outline:2px solid currentColor;outline-offset:2px}@media(max-width:600px){[data-nx-balance]{padding:4px 6px;font-size:10px;gap:3px;min-height:30px}[data-nx-balance] b{font-size:13px}.topbar-inner:has([data-nx-balance]) .actions{flex:1 1 auto!important;min-width:0;flex-wrap:wrap!important;justify-content:flex-end}.topbar-inner:has([data-nx-balance]) .brand{flex-shrink:0}.top-actions:has([data-nx-balance]),.top-right:has([data-nx-balance]){flex-wrap:wrap;justify-content:flex-end}}[data-nx-balance][hidden]{display:none!important}</style>';
export function injectGenerationBalance(html,{billing=false}={}){
 let result=String(html);
 if(result.includes('data-nx-balance='))return result;
 const mark='<a data-nx-balance="1" href="/auth/start" aria-label="Доступные генерации: войдите в аккаунт"><span>Генерации</span><b data-nx-balance-value>—</b></a>';
 const anchor=/<a\b[^>]*\bclass=["'][^"']*\bnx-signin\b[^"']*["'][^>]*>/i;
 if(anchor.test(result))result=result.replace(anchor,m=>mark+m);
 else if(/<(?:a|button)\b[^>]*\bid="(?:public-login-link|login-link)"/.test(result))result=result.replace(/<(?:a|button)\b[^>]*\bid="(?:public-login-link|login-link)"[^>]*>/,m=>mark+m);
 else if(billing&&/<span class="secure">/.test(result))result=result.replace('<span class="secure">',mark+'<span class="secure">');
 else return result;
 return result.replace('</head>',css+'</head>').replace('</body>','<script src="/nx-balance.js?v=2" defer></script></body>');
}
