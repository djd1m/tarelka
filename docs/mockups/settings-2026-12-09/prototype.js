(() => {
  'use strict';
  const allowed = new Set(['guest','login','register','telegram','email','owner','partner']);
  const requested = new URLSearchParams(location.search).get('state') || 'telegram';
  let demoState = allowed.has(requested) ? requested : 'telegram';
  let session = ['login','register','guest'].includes(demoState) ? 'guest' : demoState;
  let authMode = demoState === 'register' ? 'register' : 'login';
  let email = 'user@example.test';
  let trigger = null;
  let toastTimer;
  const main = document.querySelector('#settings-main');
  const select = document.querySelector('#demo-state');
  const dialog = document.querySelector('#action-dialog');
  const title = document.querySelector('#dialog-title');
  const content = document.querySelector('#dialog-content');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const row = (action, icon, name, subtitle, extra = '') => `<button class="setting-row ${extra}" data-action="${action}"><span class="row-icon" aria-hidden="true">${icon}</span><span class="row-copy"><strong>${name}</strong>${subtitle ? `<small>${subtitle}</small>` : ''}</span><span class="chevron" aria-hidden="true">›</span></button>`;
  function render() {
    const guest = session === 'guest';
    const accountLabel = session === 'telegram' ? 'Вход через Telegram' : esc(email);
    const accountSubtitle = ['owner','partner'].includes(session) ? 'Почта · партнёрский аккаунт' : session === 'email' ? 'Вход по почте' : 'На этом устройстве';
    const cabinetName = session === 'owner' ? 'Кабинет' : session === 'partner' ? 'Партнёрский кабинет' : 'Партнёрская программа';
    const cabinetSub = session === 'owner' ? 'Партнёр и владелец' : session === 'partner' ? 'Начисления и отчёты' : 'Как стать партнёром';
    main.innerHTML = `<div class="page-heading"><h1>Настройки</h1><p>Аккаунт, подписка и ваши данные.</p></div>
      ${guest ? `<section class="account-card guest-card" aria-label="Аккаунт"><span class="avatar" aria-hidden="true">◎</span><div class="account-body"><strong>Войдите в аккаунт</strong><small>Для подписки и кабинета</small></div><button class="primary" data-action="login">Войти</button></section>` : `<section class="account-card" aria-label="Аккаунт"><span class="avatar" aria-hidden="true">${session === 'telegram' ? '↗' : '@'}</span><div class="account-body"><strong>${accountLabel}</strong><small>${accountSubtitle}</small></div><button class="small-action" data-action="logout">Выйти</button></section>`}
      <section class="group" aria-label="Разделы настроек">${row('subscription','◉','Подписка','Бесплатный доступ и Pro')}${row('support','?','Поддержка','Помощь в Telegram')}${row('cabinet','▦',cabinetName,cabinetSub)}</section>
      <details class="privacy"><summary><span class="row-icon" aria-hidden="true">♧</span><span class="row-copy"><strong>Данные и приватность</strong><small>Согласие и удаление</small></span><span class="chevron" aria-hidden="true">›</span></summary><div class="privacy-actions">${row('withdraw','−','Отозвать согласие','Карточки закроются, дневник останется.')}${row('delete','×',guest ? 'Удалить мои данные' : 'Удалить аккаунт и данные','Необратимо. Удаление в течение 72 часов.','danger-text')}</div></details>`;
  }
  function openDialog(heading, html) {
    if (!dialog.open) trigger = document.activeElement;
    title.textContent = heading;
    content.innerHTML = html;
    if (!dialog.open) dialog.showModal();
  }
  function closeDialog() { dialog.close(); if (trigger && document.contains(trigger)) trigger.focus(); }
  function toast(message) {
    const el = document.querySelector('#toast'); el.textContent = message; el.hidden = false;
    clearTimeout(toastTimer);toastTimer = setTimeout(() => {el.hidden = true;},3500);
  }
  function auth(focusMode = false) {
    const register = authMode === 'register';
    openDialog(register ? 'Создать аккаунт' : 'Вход в аккаунт', `<p class="form-help auth-demo-note">Пример формы — данные не отправляются.</p><div class="form-tabs" role="group" aria-label="Способ работы с аккаунтом"><button data-auth-mode="login" aria-pressed="${!register}">Вход</button><button data-auth-mode="register" aria-pressed="${register}">Регистрация</button></div><form class="form" id="auth-form"><label>Почта<input type="email" name="email" value="${esc(email)}" autocomplete="off" required></label><label>Пароль<input type="password" name="password" value="examplepassword" autocomplete="off" minlength="8" required aria-describedby="password-note"></label><p class="form-help" id="password-note">Не менее 8 символов.</p>${register ? `<p class="form-legal">Перед регистрацией ознакомьтесь с документами.</p><div class="form-legal-links"><a href="legal-preview.html#privacy" target="_blank" rel="noopener noreferrer" data-info="Политика конфиденциальности">Политика конфиденциальности</a><a href="legal-preview.html#offer" target="_blank" rel="noopener noreferrer" data-info="Публичная оферта">Публичная оферта</a></div>` : ''}<button class="primary" type="submit">${register ? 'Создать аккаунт' : 'Войти'}</button></form><div class="auth-separator">или</div><button class="telegram-button" data-action="telegram"><span class="tg-icon" aria-hidden="true">↗</span>Войти через Telegram</button><p class="auth-footnote">Аккаунт не нужен для съёмки и дневника.</p>`);
    if (focusMode) content.querySelector('[data-auth-mode="'+authMode+'"]')?.focus();
  }
  function confirm(kind) {
    const withdraw = kind === 'withdraw';
    const question = withdraw ? 'Ваши карточки закроются немедленно, дневник останется.' : `${session === 'guest' ? 'Все ваши данные' : 'Аккаунт и все данные'} будут стёрты в течение 72 часов. Действие необратимо.`;
    openDialog(withdraw ? 'Отозвать согласие?' : session === 'guest' ? 'Удалить мои данные?' : 'Удалить аккаунт и данные?', `<div class="dialog-copy"><p>${question}</p><p class="form-help">Это пример подтверждения. Реальный запрос не отправляется.</p></div><div class="dialog-actions"><button class="secondary" data-action="cancel">Отмена</button><button class="danger-button" data-confirm="${kind}">${withdraw ? 'Да, отозвать' : 'Да, удалить'}</button></div>`);
  }
  function information(heading, text) { openDialog(heading, `<div class="dialog-copy"><p>${text}</p></div><div class="dialog-actions"><button class="secondary" data-action="cancel">Закрыть</button></div>`); }
  document.addEventListener('click', (event) => {
    const mode = event.target.closest('[data-auth-mode]');
    if (mode) { authMode = mode.dataset.authMode;auth(true);return; }
    const confirmed = event.target.closest('[data-confirm]');
    if (confirmed) {const kind = confirmed.dataset.confirm;closeDialog();toast(kind === 'withdraw' ? 'Пример: отзыв согласия подтверждён.' : 'Пример: удаление подтверждено.');return;}
    const button = event.target.closest('[data-action]'); if (!button)return;
    switch (button.dataset.action) {
      case 'login': authMode='login';auth();break;
      case 'logout': session='guest';demoState='guest';select.value='guest';render();document.querySelector('[data-action=login]')?.focus();toast('Пример: выход на этом устройстве.');break;
      case 'telegram': session='telegram';demoState='telegram';select.value='telegram';closeDialog();render();document.querySelector('[data-action=camera]')?.focus();toast('Пример: вход через Telegram.');break;
      case 'cancel':closeDialog();break;
      case 'withdraw': case 'delete':confirm(button.dataset.action);break;
      case 'camera':information('Распознать еду','Возврат к камере остаётся в шапке. В этом макете переход только показан.');break;
      case 'diary':information('Дневник','Дневник открывается из шапки. Повторная большая кнопка в теле настроек не нужна.');break;
      case 'subscription':information('Подписка','Здесь открываются бесплатный доступ и условия Pro. Сам переход не является покупкой.');break;
      case 'support':information('Поддержка в Telegram','Помощь команды Тарелки — @tarelka2support_bot. Здесь показан переход, сообщение не отправляется.');break;
      case 'cabinet':information(['owner','partner'].includes(session) ? 'Кабинет' : 'Партнёрская программа',['owner','partner'].includes(session) ? 'Один переход к вашему кабинету, начислениям и отчётам.' : 'Путь к знакомству с партнёрской программой остаётся доступен и без роли партнёра.');break;
    }
  });
  document.addEventListener('submit', (event) => {
    if (event.target.id !== 'auth-form')return;event.preventDefault();
    email = new FormData(event.target).get('email') || 'user@example.test'; session='email';demoState='email';select.value='email';closeDialog();render();document.querySelector('[data-action=camera]')?.focus();toast('Пример: вход по почте.');
  });
  select.addEventListener('change', () => {
    demoState=select.value;session=['guest','login','register'].includes(demoState)?'guest':demoState;render();
    if(dialog.open)dialog.close();
    const url=new URL(location.href);url.searchParams.set('state',demoState);history.replaceState(null,'',url);
    if(demoState==='login'||demoState==='register'){authMode=demoState==='register'?'register':'login';auth();}
  });
  document.querySelector('#close-dialog').addEventListener('click',closeDialog);
  select.value=demoState;render();if(demoState==='login'||demoState==='register')auth();
})();
