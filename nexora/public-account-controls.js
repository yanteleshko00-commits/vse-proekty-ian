// Render-only public account controls. The developer console has separate TOTP auth.
export function publicAccountsEnabled(env=process.env) {
 return env.RENDER==='true' && env.NEXORA_PUBLIC_ACCOUNTS==='1';
}
export function renderAccountControls(html,enabled,billing=false) {
 if(!enabled)return html;
 return (billing?String(html).replace('<form id="logout-form"','<a class="login-button" id="billing-link" href="/billing.html" style="display:none;text-decoration:none;align-items:center">Купить генерации</a><form id="logout-form"'):String(html))
  .replace('<style id="registration-closed">#register-link,[data-auth-mode="register"],.auth-tabs{display:none!important}</style>','')
  .replace(/<button class="login-button" id="login-link"[^>]*>Войти<\/button><button class="register-button" id="register-link"[^>]*>Регистрация<\/button>/,
    '<a class="login-button" id="public-login-link" href="/auth/start">Войти</a><a class="register-button" id="register-link" href="/auth/start?mode=register">Регистрация</a>')
  .replace(/<div class="auth-backdrop" id="auth-backdrop"[\s\S]*?(?=<script>)/,'')
  .replace(/<script>\s*\(function\(\)\{\s*const \$=id=>document\.getElementById\(id\);\s*const backdrop=\$\('auth-backdrop'\)[\s\S]*?<\/script>/,'')
  .replace('</body>', '<style>#public-login-link,#register-link{display:inline-flex;align-items:center;justify-content:center;text-decoration:none;white-space:nowrap}body.nx-account-signed-in #billing-link{display:inline-flex!important}body.nx-account-signed-in #public-login-link,body.nx-account-signed-in #register-link{display:none!important}</style><script>fetch("/api/me",{credentials:"same-origin"}).then(r=>{if(r.ok)document.body.classList.add("nx-account-signed-in")}).catch(()=>{});</script></body>');
}
