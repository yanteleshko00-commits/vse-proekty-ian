// Render-only public account controls. The developer console has separate TOTP auth.
export function publicAccountsEnabled(env=process.env) {
 return env.RENDER==='true' && env.NEXORA_PUBLIC_ACCOUNTS==='1';
}
function renderPurchaseLinks(html) {
 const links={Mini:'mini',Pro:'pro',Max:'max'};
 return String(html)
  .replace(/(<article class="plan-card(?: featured)?"><h3>(Mini|Pro|Max)<\/h3>[^]*?)<span class="plan-action">Скоро доступно<\/span>/g,
    (_,card,name)=>card+'<a class="plan-action nx-plan-buy" href="/billing.html?plan='+links[name]+'" aria-label="Купить тариф '+name+'">Купить</a>')
  .replace('Стоимость пакетов указана в рублях. Покупка пока недоступна — платёжная система ещё не подключена.','Выберите пакет и перейдите к безопасной оплате через ЮKассу. Генерации поступят на общий баланс NEXORA ID.')
  .replace('Стоимость: Mini — 99 ₽, Pro — 299 ₽, Max — 499 ₽. Покупка пока не подключена.','Стоимость: Mini — 99 ₽, Pro — 299 ₽, Max — 499 ₽. <a href="/billing.html">Купить генерации</a>.')
  .replace('</head>','<style id="nx-plan-buy-style">body.nx-redesign main.shell .plans-section a.nx-plan-buy{display:flex!important;align-items:center;justify-content:center;min-height:44px;background:var(--nx-accent,#6045d2)!important;color:var(--nx-bg,#fff)!important;text-decoration:none!important;font-weight:750!important;cursor:pointer;pointer-events:auto;touch-action:manipulation}body.nx-redesign main.shell .plans-section a.nx-plan-buy:focus-visible{outline:2px solid currentColor;outline-offset:3px}body.nx-redesign main.shell .plans-section a.nx-plan-buy:hover{text-decoration:underline!important}</style></head>');
}
export function renderAccountControls(html,enabled,billing=false) {
 if(!enabled)return html;
 return (billing?renderPurchaseLinks(html).replace('<form id="logout-form"','<a class="login-button" id="billing-link" href="/billing.html" style="display:none;text-decoration:none;align-items:center">Купить генерации</a><form id="logout-form"'):String(html))
  .replace('<form id="logout-form"',m=>process.env.NEXORA_TELEGRAM_GENERATORS==='1'&&process.env.NEXORA_REQUIRE_ACCOUNT==='1'?'<a class="login-button" id="telegram-link-control" href="/telegram-link" style="display:none;text-decoration:none">Telegram</a><style>body.nx-account-signed-in #telegram-link-control{display:inline-flex!important;align-items:center}</style>'+m:m)
  .replace('<style id="registration-closed">#register-link,[data-auth-mode="register"],.auth-tabs{display:none!important}</style>','')
  .replace(/<button class="login-button" id="login-link"[^>]*>Войти<\/button><button class="register-button" id="register-link"[^>]*>Регистрация<\/button>/,
    '<a class="login-button" id="public-login-link" href="/auth/start">Войти</a><a class="register-button" id="register-link" href="/auth/start?mode=register">Регистрация</a>')
  .replace(/<div class="auth-backdrop" id="auth-backdrop"[\s\S]*?(?=<script>)/,'')
  .replace(/<script>\s*\(function\(\)\{\s*const \$=id=>document\.getElementById\(id\);\s*const backdrop=\$\('auth-backdrop'\)[\s\S]*?<\/script>/,'')
  .replace('</body>', '<style>#public-login-link,#register-link{display:inline-flex;align-items:center;justify-content:center;text-decoration:none;white-space:nowrap}body.nx-account-signed-in #billing-link{display:inline-flex!important}body.nx-account-signed-in #public-login-link,body.nx-account-signed-in #register-link{display:none!important}</style><script>fetch("/api/me",{credentials:"same-origin"}).then(r=>{if(r.ok)document.body.classList.add("nx-account-signed-in")}).catch(()=>{});</script></body>');
}
