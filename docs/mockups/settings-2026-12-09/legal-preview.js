(() => {
  const titles = { privacy: 'Политика конфиденциальности', offer: 'Публичная оферта', operator: 'Реквизиты' };
  document.querySelector('#preview-title').textContent = titles[location.hash.slice(1)] || 'Правовой документ';
  document.querySelector('#close-preview').addEventListener('click', () => window.close());
})();
