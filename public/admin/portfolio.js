/* Visual portfolio project manager for /admin (admin only).
   Stores projects in suite_files (portfolio/projects.json) and uploads media via /api/media. */
import { el, card, field, input, textarea, empty, toast, modal, closeModal, api, isAdmin, resizeImage } from '/admin/ui.js';
import { icon } from '/admin/icons.js';

const P = { loaded: false, loading: false, initialized: false, projects: [], seedCount: 0, error: '' };
const isVideo = (src) => /\.(webm|mp4)$/i.test(String(src || ''));
const slugify = (v) =>
  String(v || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

function rerender() {
  window.dispatchEvent(new CustomEvent('gz:render'));
}

async function loadPortfolio(force) {
  if (P.loading && !force) return;
  P.loading = true;
  P.error = '';
  try {
    const res = await api({ action: 'portfolioList' });
    P.initialized = !!res.initialized;
    P.projects = res.projects || [];
    P.seedCount = res.seedCount || 0;
    P.loaded = true;
  } catch (e) {
    P.error = e.message || 'Could not load portfolio projects.';
    P.loaded = true;
  } finally {
    P.loading = false;
    rerender();
  }
}

function normalizeMime(file) {
  const raw = String(file?.type || '').split(';')[0].trim().toLowerCase();
  if (raw === 'image/jpg') return 'image/jpeg';
  if (raw) return raw;
  const ext = String(file?.name || '').split('.').pop().toLowerCase();
  return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', webm: 'video/webm', mp4: 'video/mp4' }[ext] || '';
}

async function prepareUpload(file, onStatus) {
  const type = normalizeMime(file);
  if (/^image\/(jpeg|png|webp)$/.test(type) && file.size > 1.5 * 1024 * 1024) {
    if (onStatus) onStatus(`Optimizing ${file.name}…`);
    const blob = await resizeImage(file, 1800, 0.85, false);
    return { blob, type: blob.type || 'image/jpeg', name: file.name };
  }
  return { blob: file, type, name: file.name };
}

async function uploadMedia(file, onStatus) {
  if (!file) return null;
  const { blob, type, name } = await prepareUpload(file, onStatus);
  if (!type) {
    throw new Error(`Could not detect file type for "${name}". Use JPG, PNG, WebP, GIF, WebM, or MP4.`);
  }
  if (blob.size > 4 * 1024 * 1024) {
    throw new Error(`"${name}" is over 4 MB (${(blob.size / 1024 / 1024).toFixed(1)} MB). Compress it first or paste a URL.`);
  }
  if (onStatus) onStatus(`Uploading ${name}…`);
  const { uploadUrl } = await api({
    action: 'uploadUrl',
    kind: 'portfolio',
    contentType: type,
    size: blob.size,
  });
  const res = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': type },
    body: blob,
  });
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }
  if (!res.ok || !data.url) {
    throw new Error(data.error || `Upload failed (HTTP ${res.status})`);
  }
  return data.url;
}

function mediaPreview(src, cls) {
  if (!src) return el('div', { class: (cls || 'pf-thumb') + ' pf-thumb-empty', text: 'No media' });
  if (isVideo(src)) {
    return el('video', { class: cls || 'pf-thumb', src, muted: true, loop: true, autoplay: true, playsinline: true });
  }
  return el('img', { class: cls || 'pf-thumb', src, alt: '', loading: 'lazy' });
}

export function portfolioModal(existing) {
  const isEdit = !!existing;
  let cover = existing?.cover || '';
  let slugTouched = isEdit;
  const gallery = (existing?.gallery || []).map((g) => ({
    src: g.src || '',
    alt: g.alt || '',
    background: g.background || '',
  }));
  const sections = (existing?.sections || []).map((s) => ({
    heading: s.heading || '',
    text: s.text || '',
    after: Number.isFinite(Number(s.after)) ? Math.max(0, Math.round(Number(s.after))) : 0,
  }));

  const f = {
    title: input(existing?.title || '', { placeholder: 'e.g. Palace Museum' }),
    slug: input(existing?.slug || '', { placeholder: 'e.g. palace-museum' }),
    year: input(existing?.year || '', { placeholder: '2025' }),
    order: input(existing?.order != null ? String(existing.order) : String(P.projects.length + 1), { type: 'number', min: '0', step: '1' }),
    featured: el('input', { type: 'checkbox', checked: existing ? existing.featured !== false : true }),
    tags: input((existing?.tags || []).join(', '), { placeholder: 'Brand identity, Motion, Wayfinding' }),
    services: input((existing?.services || []).join(', '), { placeholder: 'Brand identity, Spatial and wayfinding' }),
    client: input(existing?.client || '', { placeholder: 'Optional' }),
    role: input(existing?.role || '', { placeholder: 'e.g. Art Director' }),
    team: input(existing?.team || '', { placeholder: 'Optional' }),
    context: textarea(existing?.context || '', { placeholder: 'What was the brief or situation?', rows: 3 }),
    approach: textarea(existing?.approach || '', { placeholder: 'How did you solve it?', rows: 3 }),
    outcome: textarea(existing?.outcome || '', { placeholder: 'What happened as a result?', rows: 3 }),
    results: textarea((existing?.results || []).join('\n'), { placeholder: 'One highlight per line (optional)', rows: 2 }),
    coverUrl: input(cover, { placeholder: '/assets/... or /media/...' }),
  };

  f.title.addEventListener('input', () => {
    if (!slugTouched) f.slug.value = slugify(f.title.value);
  });
  f.slug.addEventListener('input', () => {
    slugTouched = true;
  });

  const status = el('p', { class: 'pf-status' });
  const err = el('p', { class: 'err' });

  // Cover preview + upload
  const coverBox = el('div', { class: 'pf-cover-preview' });
  const drawCover = () => {
    coverBox.textContent = '';
    coverBox.appendChild(mediaPreview(cover, 'pf-cover-img'));
  };
  drawCover();
  f.coverUrl.addEventListener('input', () => {
    cover = f.coverUrl.value.trim();
    drawCover();
  });

  const coverFile = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', hidden: true });
  coverFile.addEventListener('change', async () => {
    const file = coverFile.files && coverFile.files[0];
    if (!file) return;
    err.textContent = '';
    try {
      toast(`Uploading ${file.name}…`);
      const url = await uploadMedia(file, (m) => { status.textContent = m; });
      cover = url;
      f.coverUrl.value = url;
      drawCover();
      status.textContent = 'Cover uploaded.';
      toast('Cover uploaded');
    } catch (e) {
      err.textContent = e.message;
      status.textContent = '';
      toast(e.message, true);
    } finally {
      coverFile.value = '';
    }
  });

  // Gallery editor
  let drawSections = () => {};
  const galleryWrap = el('div', { class: 'pf-gallery-list' });
  const drawGallery = () => {
    galleryWrap.textContent = '';
    if (!gallery.length) {
      galleryWrap.appendChild(el('p', { class: 'pf-muted', text: 'No gallery items yet. Upload images/videos or paste a URL below.' }));
      return;
    }
    gallery.forEach((item, idx) => {
      const altIn = input(item.alt, { placeholder: 'Alt text (optional)' });
      altIn.addEventListener('input', () => { item.alt = altIn.value; });
      const bgIn = input(item.background, { placeholder: '#e6e6e6' });
      bgIn.style.maxWidth = '110px';
      bgIn.addEventListener('input', () => { item.background = bgIn.value; });

      galleryWrap.appendChild(el('div', { class: 'pf-gallery-row' }, [
        mediaPreview(item.src, 'pf-gallery-thumb'),
        el('div', { class: 'pf-gallery-meta' }, [
          el('div', { class: 'pf-gallery-path', text: item.src }),
          el('div', { class: 'pf-gallery-fields' }, [altIn, bgIn]),
        ]),
        el('div', { class: 'pf-gallery-actions' }, [
          el('button', { type: 'button', class: 'ghost sm', disabled: idx === 0, text: '↑', onclick: () => {
            [gallery[idx - 1], gallery[idx]] = [gallery[idx], gallery[idx - 1]];
            drawGallery();
          } }),
          el('button', { type: 'button', class: 'ghost sm', disabled: idx === gallery.length - 1, text: '↓', onclick: () => {
            [gallery[idx + 1], gallery[idx]] = [gallery[idx], gallery[idx + 1]];
            drawGallery();
          } }),
          el('button', { type: 'button', class: 'ghost sm', text: '×', onclick: () => {
            gallery.splice(idx, 1);
            drawGallery();
            drawSections();
          } }),
        ]),
      ]));
    });
  };
  drawGallery();

  const galleryFile = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif,video/webm,video/mp4', multiple: true, hidden: true });
  galleryFile.addEventListener('change', async () => {
    const files = Array.from(galleryFile.files || []);
    if (!files.length) return;
    err.textContent = '';
    try {
      for (const file of files) {
        toast(`Uploading ${file.name}…`);
        const url = await uploadMedia(file, (m) => { status.textContent = m; });
        gallery.push({ src: url, alt: '', background: '' });
        if (!cover) {
          cover = url;
          f.coverUrl.value = url;
          drawCover();
        }
        drawGallery();
        drawSections();
      }
      const msg = `${files.length} file${files.length > 1 ? 's' : ''} uploaded.`;
      status.textContent = msg;
      toast(msg);
    } catch (e) {
      err.textContent = e.message;
      status.textContent = '';
      toast(e.message, true);
    } finally {
      galleryFile.value = '';
    }
  });

  const addUrlIn = input('', { placeholder: '/assets/projects/... or https://...' });
  const addUrlBtn = el('button', {
    type: 'button',
    class: 'ghost sm',
    text: '+ Add URL',
    onclick: () => {
      const src = addUrlIn.value.trim();
      if (!src) return;
      gallery.push({ src, alt: '', background: '' });
      if (!cover) {
        cover = src;
        f.coverUrl.value = src;
        drawCover();
      }
      addUrlIn.value = '';
      drawGallery();
      drawSections();
    },
  });

  // Story sections
  const sectionsWrap = el('div', { class: 'pf-sections-list' });
  drawSections = () => {
    sectionsWrap.textContent = '';
    sections.forEach((sec, idx) => {
      const hIn = input(sec.heading, { placeholder: 'Section heading (e.g. The challenge)' });
      hIn.addEventListener('input', () => { sec.heading = hIn.value; });
      const tIn = textarea(sec.text, { placeholder: 'Section text', rows: 2 });
      tIn.addEventListener('input', () => { sec.text = tIn.value; });

      const posSel = el('select', { title: 'Where to show this story section' });
      posSel.style.maxWidth = '175px';
      const maxPos = Math.max(gallery.length, sec.after || 0);
      posSel.appendChild(el('option', { value: '0', text: 'Before gallery' }));
      for (let i = 1; i <= maxPos; i++) {
        posSel.appendChild(el('option', { value: String(i), text: `After image ${i}` }));
      }
      posSel.value = String(sec.after || 0);
      posSel.addEventListener('change', () => { sec.after = Number(posSel.value) || 0; });

      sectionsWrap.appendChild(el('div', { class: 'pf-section-item' }, [
        el('div', { class: 'pf-section-head' }, [
          hIn,
          posSel,
          el('button', { type: 'button', class: 'ghost sm', text: '×', onclick: () => { sections.splice(idx, 1); drawSections(); } }),
        ]),
        tIn,
      ]));
    });
  };
  drawSections();

  const saveBtn = el('button', {
    type: 'button',
    class: 'accent',
    text: isEdit ? 'Save changes' : 'Create project',
    onclick: async () => {
      err.textContent = '';
      saveBtn.disabled = true;
      try {
        const project = {
          title: f.title.value.trim(),
          slug: f.slug.value.trim(),
          order: Number(f.order.value) || 0,
          featured: f.featured.checked,
          tags: f.tags.value.split(',').map((s) => s.trim()).filter(Boolean),
          services: f.services.value.split(',').map((s) => s.trim()).filter(Boolean),
          cover: f.coverUrl.value.trim(),
          client: f.client.value.trim(),
          year: f.year.value.trim(),
          role: f.role.value.trim(),
          team: f.team.value.trim(),
          context: f.context.value.trim(),
          approach: f.approach.value.trim(),
          outcome: f.outcome.value.trim(),
          results: f.results.value.split('\n').map((s) => s.trim()).filter(Boolean),
          sections: sections
            .filter((s) => s.heading.trim() || s.text.trim())
            .map((s) => {
              const out = { heading: s.heading.trim(), text: s.text.trim() };
              if (s.after > 0) out.after = s.after;
              return out;
            }),
          gallery: gallery.filter((g) => g.src.trim()),
        };
        const res = await api({
          action: 'portfolioSave',
          previousSlug: isEdit ? existing.slug : '',
          project,
        });
        P.initialized = true;
        P.projects = res.projects || [];
        closeModal();
        toast(isEdit ? 'Project saved' : 'Project created');
        rerender();
      } catch (e) {
        err.textContent = e.message;
        saveBtn.disabled = false;
      }
    },
  });

  const body = el('div', { class: 'pf-form' }, [
    el('div', { class: 'pf-grid-2' }, [
      field('Title *', f.title),
      field('URL slug *', f.slug),
      field('Year', f.year),
      field('Order', f.order),
    ]),
    el('label', { class: 'pf-check' }, [f.featured, el('span', { text: 'Show on home page (featured)' })]),
    field('Tags (comma separated)', f.tags),
    field('Services (drives /work filters, comma separated)', f.services),
    el('div', { class: 'pf-block' }, [
      el('label', { class: 'pf-label', text: 'Cover image' }),
      el('div', { class: 'pf-cover-row' }, [
        coverBox,
        el('div', { class: 'pf-cover-controls' }, [
          el('button', { type: 'button', class: 'primary sm', onclick: () => coverFile.click() }, [icon('upload', 16), 'Upload cover']),
          coverFile,
          f.coverUrl,
          el('span', { class: 'pf-muted', text: 'JPG, PNG, WebP or GIF up to 4 MB.' }),
        ]),
      ]),
    ]),
    el('div', { class: 'pf-grid-3' }, [
      field('Client', f.client),
      field('Role', f.role),
      field('Team', f.team),
    ]),
    field('Context', f.context),
    field('Approach', f.approach),
    field('Outcome', f.outcome),
    field('Results (one per line)', f.results),
    el('div', { class: 'pf-block' }, [
      el('div', { class: 'pf-block-head' }, [
        el('label', { class: 'pf-label', text: 'Story sections' }),
        el('button', { type: 'button', class: 'ghost sm', text: '+ Add section', onclick: () => { sections.push({ heading: '', text: '', after: 0 }); drawSections(); } }),
      ]),
      sectionsWrap,
    ]),
    el('div', { class: 'pf-block' }, [
      el('div', { class: 'pf-block-head' }, [
        el('label', { class: 'pf-label', text: 'Gallery' }),
        el('button', { type: 'button', class: 'primary sm', onclick: () => galleryFile.click() }, [icon('upload', 16), 'Upload media']),
        galleryFile,
      ]),
      galleryWrap,
      el('div', { class: 'pf-add-url' }, [addUrlIn, addUrlBtn]),
    ]),
    status,
    err,
  ]);

  modal(isEdit ? `Edit project: ${existing.title}` : 'New portfolio project', [body], [
    el('button', { type: 'button', class: 'ghost', text: 'Cancel', onclick: closeModal }),
    saveBtn,
  ]);
}

async function moveProject(index, delta) {
  const next = [...P.projects];
  const target = index + delta;
  if (target < 0 || target >= next.length) return;
  [next[index], next[target]] = [next[target], next[index]];
  try {
    const res = await api({ action: 'portfolioReorder', slugs: next.map((p) => p.slug) });
    P.projects = res.projects || next;
    rerender();
  } catch (e) {
    toast(e.message, 'bad');
  }
}

async function deleteProject(proj) {
  if (!confirm(`Delete "${proj.title}" from the portfolio? This cannot be undone.`)) return;
  try {
    const res = await api({ action: 'portfolioDelete', slug: proj.slug });
    P.projects = res.projects || [];
    toast('Project deleted');
    rerender();
  } catch (e) {
    toast(e.message, 'bad');
  }
}

async function importSeed() {
  try {
    const res = await api({ action: 'portfolioImportSeed' });
    P.initialized = true;
    P.projects = res.projects || [];
    P.seedCount = 0;
    toast(`Imported ${res.imported || P.projects.length} project(s)`);
    rerender();
  } catch (e) {
    toast(e.message, 'bad');
  }
}

export function viewPortfolio() {
  if (!isAdmin()) return empty('Admins only', 'Only admins can manage the portfolio.');
  if (!P.loaded && !P.loading) loadPortfolio(false);

  if (P.loading && !P.loaded) {
    return card(null, null, [el('p', { class: 'pf-muted', text: 'Loading portfolio projects…' })]);
  }
  if (P.error) {
    return empty('Could not load portfolio', P.error, el('button', { class: 'primary sm', text: 'Retry', onclick: () => loadPortfolio(true) }));
  }

  const head = el('div', { class: 'pf-toolbar' }, [
    el('div', { class: 'pf-muted', text: P.initialized ? `${P.projects.length} project${P.projects.length === 1 ? '' : 's'} stored in Supabase` : 'Showing bundled static projects until you import or create one.' }),
    el('div', { class: 'pf-toolbar-actions' }, [
      !P.initialized && P.seedCount > 0 ? el('button', { class: 'ghost sm', text: `Import ${P.seedCount} existing`, onclick: importSeed }) : null,
      el('button', { class: 'accent sm', onclick: () => portfolioModal(null) }, [icon('plus', 16), 'New project']),
    ]),
  ]);

  if (!P.projects.length) {
    return el('div', { class: 'pf-wrap' }, [
      head,
      card(
        'No projects in Supabase yet',
        'Import your existing projects to edit them visually, or add a brand new project.',
        [
          el('div', { class: 'pf-toolbar-actions', style: 'margin-top:4px' }, [
            P.seedCount > 0 ? el('button', { class: 'primary sm', text: `Import ${P.seedCount} existing projects`, onclick: importSeed }) : null,
            el('button', { class: 'accent sm', text: '+ New project', onclick: () => portfolioModal(null) }),
          ]),
        ]
      ),
    ]);
  }

  const grid = el('div', { class: 'pf-grid' }, P.projects.map((p, idx) =>
    el('article', { class: 'pf-card' }, [
      el('div', { class: 'pf-card-media' }, [
        mediaPreview(p.cover, 'pf-card-img'),
        el('span', { class: 'pf-badge' + (p.featured === false ? ' is-muted' : ''), text: p.featured === false ? 'Archive only' : 'Featured' }),
      ]),
      el('div', { class: 'pf-card-body' }, [
        el('div', { class: 'pf-card-title', text: `${String(idx + 1).padStart(2, '0')} · ${p.title}` }),
        el('div', { class: 'pf-card-meta', text: [`/work/${p.slug}`, p.year, (p.gallery || []).length ? `${p.gallery.length} media` : ''].filter(Boolean).join(' · ') }),
        (p.tags || []).length ? el('div', { class: 'pf-tags' }, p.tags.map((t) => el('span', { class: 'pf-tag', text: t }))) : null,
        el('div', { class: 'pf-card-actions' }, [
          el('button', { class: 'primary sm', text: 'Edit', onclick: () => portfolioModal(p) }),
          el('a', { class: 'ghost sm', href: `/work/${p.slug}`, target: '_blank', rel: 'noopener', text: 'View ↗' }),
          el('button', { class: 'ghost sm', disabled: idx === 0, title: 'Move up', text: '↑', onclick: () => moveProject(idx, -1) }),
          el('button', { class: 'ghost sm', disabled: idx === P.projects.length - 1, title: 'Move down', text: '↓', onclick: () => moveProject(idx, 1) }),
          el('button', { class: 'ghost sm', title: 'Delete', text: '×', onclick: () => deleteProject(p) }),
        ]),
      ]),
    ])
  ));

  return el('div', { class: 'pf-wrap' }, [head, grid]);
}
