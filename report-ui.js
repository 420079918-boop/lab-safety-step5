(() => {
  const panel = document.getElementById('results');
  const result = document.getElementById('result');
  const toolbar = panel.querySelector('.result-toolbar');
  const legend = toolbar.querySelector('.legend');
  const pdf = document.createElement('button');
  pdf.type = 'button';
  pdf.id = 'printReport';
  pdf.className = 'btn btn-secondary';
  pdf.textContent = '导出 PDF';
  pdf.title = '打印完整报告，可选择另存为 PDF';
  pdf.addEventListener('click', () => window.print());
  toolbar.querySelector('.actions').prepend(pdf);
  document.getElementById('download').textContent = '导出 MD';
  const raw = document.getElementById('toggleRaw');
  raw.textContent = 'JSON';
  legend.setAttribute('role', 'group');
  legend.setAttribute('aria-label', '按风险状态筛选，再次点击显示全部');
  panel.querySelector('.panel-head').prepend(panel.querySelector('h2'));
  panel.querySelector('h2').textContent = '结果与报告';
  panel.querySelector('h2').after(toolbar.querySelector('.actions'));

  const types = [
    ['risk', '风险提示'], ['pending', '待核验'],
    ['none', '未观察到'], ['unknown', '证据不足']
  ];
  function updateReport() {
    const cards = [...result.querySelectorAll('.finding')];
    panel.scrollTop = 0;
    legend.replaceChildren();
    toolbar.hidden = pdf.disabled = raw.disabled = !cards.length;
    panel.querySelector('.panel-sub').hidden = !cards.length;
    if (!cards.length) return;

    for (const card of cards) {
      const heading = card.querySelector('h4');
      if (!card.querySelector('.locate-btn')) continue;
      heading.tabIndex = 0;
      heading.setAttribute('role', 'button');
      heading.setAttribute('aria-label', heading.textContent + '，定位图片证据');
      heading.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          heading.click();
        }
      });
    }
    for (const [type, label] of types) {
      const count = cards.filter(card => card.classList.contains(type)).length;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = type;
      button.disabled = !count;
      button.setAttribute('aria-pressed', 'false');
      button.title = '仅看'+label+'，再次点击显示全部';
      const number = document.createElement('strong');
      number.textContent = count;
      button.append(number, label);
      button.addEventListener('click', () => {
        const selected = button.getAttribute('aria-pressed') !== 'true';
        for (const item of legend.children) {
          item.setAttribute('aria-pressed', String(selected && item === button));
        }
        for (const card of cards) {
          card.classList.toggle('filtered', selected && !card.classList.contains(type));
        }
      });
      legend.append(button);
    }
  }
  new MutationObserver(updateReport).observe(result, {childList:true});
  updateReport();
})();
