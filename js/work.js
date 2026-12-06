// Dynamic rendering & category filtering for Work page (projects/projects.json)
(function () {
  const ledger = document.getElementById('work-ledger');
  if (!ledger) return;

  const CATEGORY_MAP = {
    'seiche': ['audio', 'research', 'software'],
    'mmd': ['audio', 'research'],
    'pips': ['software'],
    'thesis': ['audio', 'research'],
    'generative-ai-as-in-art': ['audio', 'research'],
    'tileify': ['software'],
    'deep-in-the-web': ['research'],
    'issbsimr': ['research'],
    'liszt': ['audio', 'software'],
    'bayesian-grading': ['research'],
    'optical-music-recognition': ['audio', 'research'],
    'nearest-neighbor-upsampling': ['research'],
    'personal-website': ['software'],
    'senior-capstone': ['audio', 'research'],
    'absentea': ['software'],
    'dissco': ['audio', 'software'],
    'disklavier-echo': ['audio'],
    'pan-lang': ['software'],
    'spotigraph': ['audio', 'software'],
    'warioware': ['software'],
    'prior': ['software']
  };

  let allProjects = [];
  let activeFilter = 'all';

  function escapeHTML(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normalizeUrl(url) {
    if (!url) return '#';
    if (url.startsWith('blog-post.html?')) {
      return url.replace(/^blog-post\.html\?/, 'post.html?');
    }
    return url;
  }

  function buildMetaLine(p) {
    const parts = [];
    if (p.technologies && p.technologies.trim()) {
      parts.push(p.technologies.trim());
    }
    const advisor = (p.advisors && p.advisors.trim()) || (p.advisor && p.advisor.trim());
    if (advisor) {
      parts.push('Advised by ' + advisor);
    }
    if (p.collaborators && p.collaborators.trim()) {
      parts.push('w/ ' + p.collaborators.trim());
    }
    return parts.join(' · ');
  }

  function render() {
    const filtered = activeFilter === 'all'
      ? allProjects
      : allProjects.filter((p) => (CATEGORY_MAP[p.id] || ['software']).includes(activeFilter));

    if (!filtered.length) {
      ledger.innerHTML = '<p style="color: var(--ink-muted); padding-block: 2rem;">No matching projects.</p>';
      return;
    }

    ledger.innerHTML = filtered.map((p) => {
      const meta = buildMetaLine(p);
      const desc = String(p.description || '').replace(/^"|"$/g, '');
      const linksHTML = (p.links || []).map((l) => {
        const href = normalizeUrl(l.url);
        const isInternalPost = href.startsWith('post.html');
        const targetAttr = isInternalPost ? '' : ' target="_blank" rel="noopener"';
        return `<a href="${escapeHTML(href)}"${targetAttr} class="editorial-link">${escapeHTML(l.text)}</a>`;
      }).join('');

      return `
        <article class="work-item" id="${escapeHTML(p.id)}">
          <div class="work-year measure" style="font-size: 0.75rem; color: var(--ink-dim);">
            ${escapeHTML(p.year)}
          </div>
          <div class="work-body">
            <h2 class="work-title">${escapeHTML(p.title)}</h2>
            <p class="work-desc">${escapeHTML(desc)}</p>
            ${meta ? `<div class="work-meta measure">${escapeHTML(meta)}</div>` : ''}
          </div>
          <div class="work-links link-row">
            ${linksHTML}
          </div>
        </article>
      `;
    }).join('');
  }

  document.querySelectorAll('#work-tabs .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter;
      document.querySelectorAll('#work-tabs .tab-btn').forEach((b) => {
        const isCurrent = b === btn;
        b.classList.toggle('active', isCurrent);
        b.setAttribute('aria-selected', String(isCurrent));
      });
      render();
    });
  });

  fetch('projects/projects.json')
    .then((res) => {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })
    .then((data) => {
      allProjects = Array.isArray(data) ? data : [];
      render();
    })
    .catch((err) => {
      console.error('Failed to load projects:', err);
      ledger.innerHTML = '<p style="color: var(--ink-muted); padding-block: 2rem;">Could not load projects/projects.json. Serve the directory over HTTP to preview locally.</p>';
    });
})();
