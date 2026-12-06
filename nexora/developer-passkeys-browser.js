(() => {
  const el = id => document.getElementById(id);
  const login = el('passkey-login');
  const manage = el('passkey-manage');
  const result = el('passkey-result');
  const supported = window.isSecureContext && Boolean(window.PublicKeyCredential && navigator.credentials);
  const errors = {
    invalid_passkey: 'Ключ доступа не принят. Попробуйте ещё раз или войдите по коду.',
    passkeys_unavailable: 'Вход по ключу сейчас недоступен. Попробуйте позже.',
    stale_passkey_form: 'Запрос устарел. Обновите страницу и попробуйте ещё раз.',
    fresh_totp_required: 'Для изменения ключей выйдите и снова войдите по шестизначному коду.',
    passkey_rate_limited: 'Слишком много попыток. Попробуйте чуть позже.',
    passkey_limit: 'Сохранено десять ключей. Удалите один, чтобы добавить новый.',
    passkey_not_added: 'Ключ уже добавлен или достигнут лимит ключей.',
    unauthorized: 'Сеанс завершён. Откройте страницу входа снова.'
  };

  function displayError(error) {
    if (error.name === 'NotAllowedError') {
      result.textContent = 'Запрос отменён или подходящий ключ не найден.';
    } else {
      result.textContent = Object.hasOwn(errors, error.message) ? errors[error.message] : 'Не удалось выполнить действие с ключом доступа.';
    }
  }

  function decode(value) {
    const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
    const base64 = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    return Uint8Array.from(atob(base64), char => char.charCodeAt(0));
  }
  function encode(value) {
    return btoa(Array.from(new Uint8Array(value), byte => String.fromCharCode(byte)).join(''))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function publicKey(options, creating) {
    const parse = creating ? PublicKeyCredential.parseCreationOptionsFromJSON : PublicKeyCredential.parseRequestOptionsFromJSON;
    if (typeof parse === 'function') return parse.call(PublicKeyCredential, options);
    const descriptors = list => list.map(descriptor => ({...descriptor, id: decode(descriptor.id)}));
    const key = {...options, challenge: decode(options.challenge)};
    if (key.user) key.user = {...key.user, id: decode(key.user.id)};
    if (key.excludeCredentials) key.excludeCredentials = descriptors(key.excludeCredentials);
    if (key.allowCredentials) key.allowCredentials = descriptors(key.allowCredentials);
    return key;
  }

  function serialize(credential, creating) {
    const response = credential.response;
    const values = {clientDataJSON: encode(response.clientDataJSON)};
    if (creating) {
      values.attestationObject = encode(response.attestationObject);
      if (typeof response.getTransports === 'function') values.transports = response.getTransports();
    } else {
      values.authenticatorData = encode(response.authenticatorData);
      values.signature = encode(response.signature);
      if (response.userHandle) values.userHandle = encode(response.userHandle);
    }
    return {
      id: credential.id, rawId: encode(credential.rawId), type: credential.type,
      response: values, clientExtensionResults: credential.getClientExtensionResults()
    };
  }

  async function api(action, payload = {}) {
    const res = await fetch('/developer/passkeys/' + action, {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw Error(data.error);
    return data;
  }

  async function ceremony(action, payload, creating) {
    const start = await api(action + '_options', payload);
    const options = {publicKey: publicKey(start.options, creating)};
    const credential = creating ? await navigator.credentials.create(options) : await navigator.credentials.get(options);
    if (!credential) throw new DOMException('No credential', 'NotAllowedError');
    return api(action + '_verify', {...payload, requestId: start.requestId, credential: serialize(credential, creating)});
  }

  if (login && !supported) {
    login.hidden = false;
    el('passkey-sign-in').disabled = true;
    result.textContent = 'Для входа по ключу откройте защищённую страницу в Safari или другом браузере с поддержкой WebAuthn.';
  }
  if (login && supported) {
    login.hidden = false;
    const button = el('passkey-sign-in');
    button.onclick = async () => {
      button.disabled = true;
      result.textContent = 'Подтвердите вход на устройстве…';
      try {
        await ceremony('login', {csrf: document.querySelector('input[name="csrf"]').value}, false);
        location.replace('/developer');
      } catch (error) {
        displayError(error);
      } finally {
        button.disabled = false;
      }
    };
  }
  if (!manage) return;

  const add = el('passkey-add');
  const list = el('passkey-list');
  const hint = el('passkey-code-hint');

  async function showKeys() {
    const {keys, canManage} = await api('list');
    add.disabled = !supported || !canManage;
    hint.hidden = canManage;
    list.replaceChildren();
    for (const key of keys) {
      const item = document.createElement('li');
      const title = document.createElement('span');
      title.textContent = 'Добавлен ' + new Date(key.created_at).toLocaleString('ru-RU');
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'secondary';
      remove.textContent = 'Удалить';
      remove.disabled = !canManage;
      remove.onclick = async () => {
        if (remove.textContent === 'Удалить') {
          remove.textContent = 'Подтвердить удаление';
          return;
        }
        remove.disabled = true;
        try {
          await api('remove', {id:key.id});
          await showKeys();
          result.textContent = 'Ключ доступа удалён.';
        } catch (error) {
          displayError(error);
        } finally {
          remove.disabled = false;
        }
      };
      item.append(title, remove);
      list.append(item);
    }
    el('passkey-empty').hidden = keys.length > 0;
  }

  add.onclick = async () => {
    add.disabled = true;
    result.textContent = 'Подтвердите добавление ключа на устройстве…';
    try {
      await ceremony('register', {}, true);
      await showKeys();
      result.textContent = 'Ключ добавлен. Теперь можно входить через Face ID.';
    } catch (error) {
      displayError(error);
      add.disabled = false;
    }
  };
  if (!supported) result.textContent = 'Этот браузер не поддерживает ключи доступа.';
  showKeys().catch(displayError);
})();
