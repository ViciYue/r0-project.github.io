(() => {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const query = new URLSearchParams(window.location.search);

  const revealItems = document.querySelectorAll('.reveal');
  if (reducedMotion || !('IntersectionObserver' in window)) {
    revealItems.forEach((item) => item.classList.add('visible'));
  } else {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('visible');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -4% 0px' });

    revealItems.forEach((item) => observer.observe(item));
  }

  const demo = document.querySelector('[data-demo]');
  if (!demo) return;

  const tabs = [...demo.querySelectorAll('[data-demo-tab]')];
  const panels = [...demo.querySelectorAll('[data-demo-panel]')];
  const stage = demo.querySelector('[data-demo-stage]');
  const progress = demo.querySelector('[data-demo-progress]');
  const previous = demo.querySelector('[data-demo-prev]');
  const next = demo.querySelector('[data-demo-next]');
  const duration = 22000;
  const insightDuration = duration - 5000;
  const requestedDemo = Number.parseInt(query.get('demo'), 10);
  let current = Number.isInteger(requestedDemo) && requestedDemo >= 0 && requestedDemo < panels.length ? requestedDemo : 0;
  let timer = null;
  let pointerStart = null;

  tabs.forEach((tab, index) => {
    tab.id = `demo-tab-${index}`;
    tab.tabIndex = index === 0 ? 0 : -1;
    panels[index].setAttribute('aria-labelledby', tab.id);
  });

  const restartProgress = () => {
    if (reducedMotion || !progress) return;
    progress.style.setProperty('--demo-duration', `${current === 0 ? insightDuration : duration}ms`);
    progress.classList.remove('running');
    void progress.offsetWidth;
    progress.classList.add('running');
  };

  const stopAutoplay = () => {
    window.clearTimeout(timer);
    timer = null;
    progress?.classList.remove('running');
  };

  const scheduleAutoplay = () => {
    if (reducedMotion || document.hidden) return;
    window.clearTimeout(timer);
    restartProgress();
    timer = window.setTimeout(() => show(current + 1), current === 0 ? insightDuration : duration);
  };

  const show = (requestedIndex, focusTab = false) => {
    current = (requestedIndex + panels.length) % panels.length;

    tabs.forEach((tab, index) => {
      const selected = index === current;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected && focusTab) tab.focus();
    });

    panels.forEach((panel, index) => {
      const selected = index === current;
      panel.hidden = !selected;
      panel.classList.toggle('active', selected);
    });

    scheduleAutoplay();
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => show(index));
    tab.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      show(current + (event.key === 'ArrowRight' ? 1 : -1), true);
    });
  });

  previous?.addEventListener('click', () => show(current - 1));
  next?.addEventListener('click', () => show(current + 1));

  demo.addEventListener('focusin', stopAutoplay);
  demo.addEventListener('focusout', (event) => {
    if (!demo.contains(event.relatedTarget)) scheduleAutoplay();
  });

  stage?.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' || event.target.closest('button')) return;
    pointerStart = event.clientX;
  });

  stage?.addEventListener('pointerup', (event) => {
    if (pointerStart === null) return;
    const distance = event.clientX - pointerStart;
    pointerStart = null;
    if (Math.abs(distance) > 45) show(current + (distance < 0 ? 1 : -1));
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopAutoplay();
    else scheduleAutoplay();
  });

  show(current);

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
