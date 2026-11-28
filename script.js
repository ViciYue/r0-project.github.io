(() => {
  const qualitativeDialog = document.querySelector('[data-qualitative-dialog]');
  const qualitativeOpen = document.querySelector('[data-qualitative-open]');
  const qualitativeClose = document.querySelector('[data-qualitative-close]');

  qualitativeOpen?.addEventListener('click', () => qualitativeDialog?.showModal());
  qualitativeClose?.addEventListener('click', () => qualitativeDialog?.close());
  qualitativeDialog?.addEventListener('click', (event) => {
    if (event.target === qualitativeDialog) qualitativeDialog.close();
  });

  const results = document.querySelector('[data-results-carousel]');
  if (!results) return;

  const resultTabs = [...results.querySelectorAll('[data-result-tab]')];
  const resultPanels = [...results.querySelectorAll('[data-result-panel]')];
  const resultCurrent = results.querySelector('[data-result-current]');
  const resultPrevious = results.querySelector('[data-result-prev]');
  const resultNext = results.querySelector('[data-result-next]');
  let currentResult = 0;

  resultTabs.forEach((tab, index) => {
    tab.id = `result-tab-${index}`;
    tab.tabIndex = index === 0 ? 0 : -1;
    resultPanels[index].setAttribute('aria-labelledby', tab.id);
  });

  const showResult = (requestedIndex, focusTab = false) => {
    currentResult = (requestedIndex + resultPanels.length) % resultPanels.length;

    resultTabs.forEach((tab, index) => {
      const selected = index === currentResult;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected && focusTab) tab.focus();
    });

    resultPanels.forEach((panel, index) => {
      const selected = index === currentResult;
      panel.hidden = !selected;
      panel.classList.toggle('active', selected);
    });

    if (resultCurrent) resultCurrent.textContent = String(currentResult + 1).padStart(2, '0');
  };

  resultTabs.forEach((tab, index) => {
    tab.addEventListener('click', () => showResult(index));
    tab.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      showResult(currentResult + (event.key === 'ArrowRight' ? 1 : -1), true);
    });
  });

  resultPrevious?.addEventListener('click', () => showResult(currentResult - 1));
  resultNext?.addEventListener('click', () => showResult(currentResult + 1));
})();
