// Writing index loader (blogs/manifest.json)
(function () {
  const container = document.getElementById('writing-list');
  if (!container) return;

  function escapeHTML(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  async function loadPostMeta(slug) {
    const res = await fetch(`blogs/${slug}/index.md`);
    if (!res.ok) throw new Error(`Missing post: ${slug}`);
    const md = await res.text();

    let title = slug;
    let date = '';
    let body = md;

    const fm = md.match(/^---([\s\S]*?)---/);
    if (fm) {
      body = md.slice(fm[0].length).trim();
      const tMatch = fm[1].match(/^title:\s*(.*)$/m);
      const dMatch = fm[1].match(/^date:\s*(.*)$/m);
      if (tMatch && tMatch[1]) title = tMatch[1].trim().replace(/^["']|["']$/g, '');
      if (dMatch && dMatch[1]) date = dMatch[1].trim().replace(/^["']|["']$/g, '');
    }

    const firstPara = body
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .find((p) => p && !p.startsWith('#') && !p.startsWith('<')) || '';

    const cleanExcerpt = firstPara
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1');

    const excerpt = cleanExcerpt.length > 220 ? cleanExcerpt.slice(0, 220).trim() + '…' : cleanExcerpt;
    return { slug, title, date, excerpt };
  }

  async function init() {
    try {
      const res = await fetch('blogs/manifest.json');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const slugs = await res.json();
      const posts = await Promise.all(slugs.map(loadPostMeta));
      posts.sort((a, b) => new Date(b.date) - new Date(a.date));

      container.innerHTML = posts.map((p) => `
        <a href="post.html?post=${encodeURIComponent(p.slug)}" class="writing-item">
          <div style="max-width: 64ch;">
            <h2 class="writing-item-title">${escapeHTML(p.title)}</h2>
            <p style="color: var(--ink-muted); font-size: 0.9375rem;">${escapeHTML(p.excerpt)}</p>
          </div>
          <span class="measure" style="font-size: 0.75rem; color: var(--ink-dim); flex-shrink: 0;">
            ${escapeHTML(p.date)}
          </span>
        </a>
      `).join('');

      if (window.renderMathInElement) {
        window.renderMathInElement(container, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false }
          ],
          throwOnError: false
        });
      }
    } catch (err) {
      console.error('Error loading writing list:', err);
      container.innerHTML = '<p style="color: var(--ink-muted); padding-block: 2rem;">Could not load blogs/manifest.json. Serve over HTTP to preview locally.</p>';
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
