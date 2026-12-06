// Markdown + math-protected KaTeX + score gallery lightbox reader (post.html)
(function () {
  const titleEl = document.getElementById('post-title');
  const dateEl = document.getElementById('post-date');
  const bodyEl = document.getElementById('post-body');
  const lightbox = document.getElementById('lightbox');
  const lbStage = document.getElementById('lb-stage');
  const lbCaption = document.getElementById('lb-caption');
  const lbPrev = document.getElementById('lb-prev');
  const lbNext = document.getElementById('lb-next');
  const lbClose = document.getElementById('lb-close');

  let galleryItems = [];
  let galleryIndex = 0;

  function openLightbox(idx) {
    if (!galleryItems.length) return;
    galleryIndex = (idx + galleryItems.length) % galleryItems.length;
    const item = galleryItems[galleryIndex];
    lbStage.innerHTML = `<img class="lightbox-img" src="${item.src}" alt="${item.label}" />`;
    lbCaption.textContent = `${item.label}  (${galleryIndex + 1} / ${galleryItems.length})`;
    lightbox.classList.add('open');
  }

  function closeLightbox() {
    lightbox.classList.remove('open');
  }

  lbPrev.addEventListener('click', () => openLightbox(galleryIndex - 1));
  lbNext.addEventListener('click', () => openLightbox(galleryIndex + 1));
  lbClose.addEventListener('click', closeLightbox);
  lightbox.addEventListener('click', (e) => {
    if (e.target === lightbox) closeLightbox();
  });
  window.addEventListener('keydown', (e) => {
    if (!lightbox.classList.contains('open')) return;
    if (e.key === 'Escape') closeLightbox();
    if (e.key === 'ArrowLeft') openLightbox(galleryIndex - 1);
    if (e.key === 'ArrowRight') openLightbox(galleryIndex + 1);
  });

  // Mobile horizontal swipe inside score lightbox
  let lbTouchX = null;
  lightbox.addEventListener('touchstart', (e) => {
    if (e.touches && e.touches.length === 1) lbTouchX = e.touches[0].clientX;
  }, { passive: true });
  lightbox.addEventListener('touchend', (e) => {
    if (lbTouchX === null || !e.changedTouches || !e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - lbTouchX;
    lbTouchX = null;
    if (Math.abs(dx) > 45) {
      openLightbox(dx < 0 ? galleryIndex + 1 : galleryIndex - 1);
    }
  }, { passive: true });

  function formatLabel(alt) {
    return String(alt || '')
      .replace(/^score-/i, 'Score ')
      .replace(/-/g, ' ')
      .replace(/\b([a-z])\b/gi, (m) => m.toUpperCase());
  }

  function upgradeScoreGallery(root) {
    const rawDivs = Array.from(root.querySelectorAll('div'));
    rawDivs.forEach((div) => {
      const imgs = Array.from(div.querySelectorAll(':scope > img'));
      if (imgs.length < 2) return;

      const grid = document.createElement('div');
      grid.className = 'score-grid';
      galleryItems = [];

      imgs.forEach((img, idx) => {
        const src = img.getAttribute('src');
        const label = formatLabel(img.getAttribute('alt') || `Score ${idx + 1}`);
        const isWide = (img.getAttribute('style') || '').includes('100%');
        galleryItems.push({ src, label });

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'score-card' + (isWide ? ' wide' : '');
        btn.innerHTML = `
          <img src="${src}" alt="${label}" loading="lazy" />
          <span class="score-caption measure">${label}</span>
        `;
        btn.addEventListener('click', () => openLightbox(idx));
        grid.appendChild(btn);
      });

      div.replaceWith(grid);
    });
  }

  function parseMarkdownSafely(md) {
    // Protect display $$...$$ and inline $...$ math before marked runs so underscores aren't turned into <em>
    const mathBlocks = [];
    let protectedMd = md.replace(/\$\$[\s\S]*?\$\$/g, (match) => {
      mathBlocks.push(match);
      return `@@MATH_BLOCK_${mathBlocks.length - 1}@@`;
    });
    protectedMd = protectedMd.replace(/\$[^\n$]+?\$/g, (match) => {
      mathBlocks.push(match);
      return `@@MATH_BLOCK_${mathBlocks.length - 1}@@`;
    });

    const html = window.marked ? window.marked.parse(protectedMd) : protectedMd;
    return html.replace(/@@MATH_BLOCK_(\d+)@@/g, (_, idx) => mathBlocks[Number(idx)]);
  }

  async function init() {
    const params = new URLSearchParams(window.location.search);
    const slug = params.get('post');
    if (!slug) {
      titleEl.textContent = 'Post not specified';
      bodyEl.innerHTML = '<p>Return to <a href="writing.html">Writing</a> to choose a note.</p>';
      return;
    }

    try {
      const res = await fetch(`blogs/${slug}/index.md`);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const md = await res.text();

      let title = slug;
      let date = '';
      let content = md;

      const fm = md.match(/^---([\s\S]*?)---/);
      if (fm) {
        content = md.slice(fm[0].length).trim();
        const tMatch = fm[1].match(/^title:\s*(.*)$/m);
        const dMatch = fm[1].match(/^date:\s*(.*)$/m);
        if (tMatch && tMatch[1]) title = tMatch[1].trim().replace(/^["']|["']$/g, '');
        if (dMatch && dMatch[1]) date = dMatch[1].trim().replace(/^["']|["']$/g, '');
      }

      document.title = `${title} — Evan M. Matthews`;
      titleEl.textContent = title;
      if (date) {
        const [y, m, d] = date.split('-').map(Number);
        const utcDate = (y && m && d) ? new Date(Date.UTC(y, m - 1, d)) : null;
        dateEl.textContent = utcDate
          ? utcDate.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })
          : date;
      }

      bodyEl.innerHTML = parseMarkdownSafely(content);
      upgradeScoreGallery(bodyEl);

      // Open external links in new tab cleanly
      bodyEl.querySelectorAll('a[href^="http"]').forEach((a) => {
        a.target = '_blank';
        a.rel = 'noopener';
      });

      if (window.renderMathInElement) {
        window.renderMathInElement(bodyEl, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false }
          ],
          throwOnError: false
        });
      }
    } catch (err) {
      console.error('Error loading post:', err);
      titleEl.textContent = 'Note unavailable';
      bodyEl.innerHTML = '<p>Could not load this note. Return to <a href="writing.html">Writing</a>.</p>';
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
