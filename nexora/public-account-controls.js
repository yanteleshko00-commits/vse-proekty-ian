// Render-only public account controls. The developer console has separate TOTP auth.
export function publicAccountsEnabled(env=process.env) {
 return env.RENDER==='true' && env.NEXORA_PUBLIC_ACCOUNTS==='1';
}
export function renderAccountControls(html,enabled) {
 if(!enabled)return html;
 return String(html)
  .replace('<style id="registration-closed">#register-link,[data-auth-mode="register"],.auth-tabs{display:none!important}</style>','')
  .replace(/<button class="login-button" id="login-link"[^>]*>Войти<\/button><button class="register-button" id="register-link"[^>]*>Регистрация<\/button>/,
    '<a class="login-button" id="public-login-link" href="/auth/start">Войти</a><a class="register-button" id="register-link" href="/auth/start?mode=register">Регистрация</a>')
  .replace(/<div class="auth-backdrop" id="auth-backdrop"[\s\S]*?(?=<script>)/,'')
  .replace(/<script>\s*\(function\(\)\{\s*const \$=id=>document\.getElementById\(id\);\s*const backdrop=\$\('auth-backdrop'\)[\s\S]*?<\/script>/,'')
  .replace('<form id="logout-form"','<form id="logout-form"')
  .replace('</body>', '<style>#public-login-link,#register-link{display:inline-flex;align-items:center;justify-content:center;text-decoration:none;white-space:nowrap}body.nx-account-signed-in #public-login-link,body.nx-account-signed-in #register-link{display:none!important}</style><script>fetch("/api/me",{credentials:"same-origin"}).then(r=>{if(r.ok)document.body.classList.add("nx-account-signed-in")}).catch(()=>{});</script></body>');
}
