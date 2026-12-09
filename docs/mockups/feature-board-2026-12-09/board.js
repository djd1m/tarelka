(() => {
  'use strict';
  const data = window.FEATURE_BOARD_DATA;
  if (!data || !Array.isArray(data.features)) return;
  const statuses = data.status_labels;
  const features = data.features;
  const byId = new Map(features.map((feature) => [feature.id, feature]));
  const count = (values) => features.filter((feature) => values.includes(feature.status)).length;
  const current = ['ready', 'in_progress', 'design'];
  const future = ['backlog', 'blocked', 'unknown'];
  const list = document.querySelector('#feature-list');
  const dialog = document.querySelector('#feature-detail');
  let filter = 'all';
  let lastDetailTrigger;
  const element = (tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = value;
    return node;
  };
  const chip = (status) => element('span', `status status--${status}`, statuses[status] || statuses.unknown);
  const date = new Date(data.snapshot_at);
  document.querySelector('#snapshot-time').dateTime = data.snapshot_at;
  document.querySelector('#snapshot-time').textContent = `${new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'UTC', hourCycle: 'h23' }).format(date)} UTC`;
  document.querySelector('#period').textContent = data.period.label;
  document.querySelector('#project-stage').textContent = count(['live']) ? 'Продукт работает. Развитие продолжается.' : 'Сверяем текущий этап проекта';
  document.querySelector('#project-summary').textContent = data.summary;
  document.querySelector('#inventory-caption').textContent = `${features.length} направлений в этом обзоре · статусы подтверждены источниками`;
  document.querySelector('#total-count').textContent = features.length;
  const counters = [
    ['live', count(['live']), 'в продукте'],
    ['ready', count(['ready']), 'готово к выпуску'],
    ['in_progress', count(['in_progress']), 'в работе'],
    ['design', count(['design']), 'проектируется'],
    ['backlog', count(['backlog']), 'в бэклоге'],
    ['blocked', count(['blocked']), 'требует подготовки'],
    ['unknown', count(['unknown']), 'не подтверждено'],
  ].filter((entry) => entry[1] > 0);
  for (const [kind, value, label] of counters) {
    const node = element('div', `counter counter--${kind}`);
    node.append(element('strong', '', value), element('span', '', label));
    document.querySelector('#status-counts').append(node);
  }
  function details(feature, trigger) {
    lastDetailTrigger = trigger;
    document.querySelector('#detail-title').textContent = feature.title;
    const content = document.querySelector('#detail-content');
    content.replaceChildren();
    content.append(chip(feature.status), element('p', '', feature.outcome));
    content.append(element('h3', '', 'Следующее действие'), element('p', '', feature.next_action));
    if (feature.limitations?.length) {
      content.append(element('h3', '', 'Границы подтверждённого'));
      const limitations = element('ul');
      for (const value of feature.limitations) limitations.append(element('li', '', value));
      content.append(limitations);
    }
    if (feature.dependencies?.length) {
      content.append(element('h3', '', 'Зависимости'));
      const dependencies = element('ul');
      for (const value of feature.dependencies) dependencies.append(element('li', '', byId.get(value)?.title || value));
      content.append(dependencies);
    }
    content.append(element('h3', '', 'Источники и проверки'));
    const sources = element('ul');
    for (const source of feature.evidence || []) {
      const item = element('li');
      const link = element('a', '', source.path);
      const url = new URL(source.url);
      if (url.protocol !== 'https:' || url.hostname !== 'github.com') throw new Error('Unsupported evidence URL');
      link.href = source.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
      item.append(link);
      if (source.date) item.append(element('small', 'source-date', ` · ${source.date}`));
      sources.append(item);
    }
    content.append(sources);
    const owner = feature.owner || 'не назначен в источниках';
    content.append(element('p', 'detail-meta', `Ответственный: ${owner}. Дата сверки — в шапке обзора.`));
    dialog.showModal();
  }
  function render() {
    list.replaceChildren();
    const visible = features.filter((feature) => filter === 'all' || (filter === 'live' && feature.status === 'live') || (filter === 'current' && current.includes(feature.status)) || (filter === 'future' && future.includes(feature.status)));
    for (const feature of visible) {
      const row = element('li', 'feature-row'); row.dataset.feature = feature.id; row.dataset.status = feature.status;
      const main = element('div', 'feature-main');
      const title = element('strong', 'feature-name'); title.append(element('span', 'feature-mark'), document.createTextNode(feature.title));
      main.append(title, element('p', 'feature-outcome', feature.outcome));
      const status = chip(feature.status);
      const button = element('button', 'evidence-button', 'Основание'); button.type = 'button'; button.setAttribute('aria-label', `Основание статуса: ${feature.title}`);
      button.append(element('span', '', '↗')); button.addEventListener('click', () => details(feature, button));
      row.append(main, status, button); list.append(row);
    }
    document.querySelector('#visible-count').textContent = `Показано ${visible.length} из ${features.length} направлений`;
    document.querySelector('#empty-state').hidden = visible.length > 0;
    document.querySelector('#clear-filter').hidden = filter === 'all';
    for (const button of document.querySelectorAll('[data-filter]')) {
      const active = button.dataset.filter === filter;
      button.classList.toggle('is-active', active); button.setAttribute('aria-pressed', String(active));
    }
  }
  for (const button of document.querySelectorAll('[data-filter]')) button.addEventListener('click', () => { filter = button.dataset.filter; render(); });
  document.querySelector('#clear-filter').addEventListener('click', () => { filter = 'all'; render(); document.querySelector('[data-filter="all"]').focus(); });
  const closeDetails = () => { dialog.close(); lastDetailTrigger?.focus(); };
  document.querySelector('#close-detail').addEventListener('click', closeDetails);
  document.querySelector('#detail-done').addEventListener('click', closeDetails);
  dialog.addEventListener('close', () => lastDetailTrigger?.focus());
  let printFilter = null;
  window.addEventListener('beforeprint', () => {
    if (printFilter === null) printFilter = filter;
    filter = 'all'; render();
  });
  window.addEventListener('afterprint', () => {
    if (printFilter !== null) { filter = printFilter; printFilter = null; render(); }
  });
  document.querySelector('#print-board').addEventListener('click', () => window.print());
  for (const recommendation of data.next_recommendations.slice(0, 3)) {
    const item = element('li');
    const body = element('div'); body.append(element('strong', '', recommendation.title));
    const related = byId.get(recommendation.feature_ids?.[0]);
    if (related) body.append(element('p', '', related.next_action));
    item.append(body); document.querySelector('#next-list').append(item);
  }
  const attention = [
    ...features.filter((feature) => feature.status === 'blocked'),
    ...features.filter((feature) => feature.id === 'partner-dashboard'),
  ];
  for (const feature of attention) {
    const value = feature.status === 'blocked' ? `${feature.title}: ${feature.limitations?.[0] || feature.next_action}` : `${feature.title}: ${feature.next_action}`;
    document.querySelector('#attention-list').append(element('li', '', value));
  }
  for (const event of data.timeline) {
    const item = element('li');
    const time = element('time', '', new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${event.date}T12:00:00Z`))); time.dateTime = event.date;
    item.append(time, element('strong', '', event.title), element('p', '', event.note));
    document.querySelector('#timeline').append(item);
  }
  render();
  document.documentElement.dataset.boardReady = 'true';
})();
