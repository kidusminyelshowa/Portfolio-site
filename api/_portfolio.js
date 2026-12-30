/* Shared storage helpers for portfolio projects (managed visually in /team).
   Stored as a single JSON document in the existing suite storage (Supabase suite_files,
   Vercel Blob, or local disk) under portfolio/projects.json. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { readJsonMeta, writeJson, isWriteConflict, LEADS_TOKEN } from './_lib.js';

export const PORTFOLIO_PATH = 'portfolio/projects.json';

export const slugify = (v) =>
  String(v || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

export const cleanUrl = (v) => {
  const s = String(v || '').trim();
  if (!s) return '';
  if (s.startsWith('/') || /^https?:\/\//i.test(s)) return s.slice(0, 600);
  return '';
};

const cleanList = (v, maxLen = 120) => {
  const arr = Array.isArray(v)
    ? v
    : typeof v === 'string'
      ? v.split(',')
      : [];
  return arr
    .map((item) => String(item || '').trim().slice(0, maxLen))
    .filter(Boolean);
};

export function normalizeProject(input, fallbackOrder = 1) {
  const title = String(input?.title || '').trim().slice(0, 120);
  const slug = slugify(input?.slug || title);
  if (!title) {
    const e = new Error('Project title is required.');
    e.status = 400;
    throw e;
  }
  if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    const e = new Error('URL slug must use lowercase letters, numbers, and dashes.');
    e.status = 400;
    throw e;
  }

  const cover = cleanUrl(input?.cover);
  const gallery = (Array.isArray(input?.gallery) ? input.gallery : [])
    .map((item) => {
      if (typeof item === 'string') {
        const src = cleanUrl(item);
        return src ? { src, alt: '' } : null;
      }
      const src = cleanUrl(item?.src);
      if (!src) return null;
      const out = { src, alt: String(item?.alt || '').trim().slice(0, 300) };
      const bg = String(item?.background || '').trim();
      if (/^#[0-9a-f]{3,8}$/i.test(bg)) out.background = bg;
      return out;
    })
    .filter(Boolean);

  const sections = (Array.isArray(input?.sections) ? input.sections : [])
    .map((s) => {
      const heading = String(s?.heading || '').trim().slice(0, 120);
      const text = String(s?.text || '').trim().slice(0, 4000);
      if (!heading && !text) return null;
      const out = { heading, text };
      if (s?.after !== undefined && s?.after !== '' && s?.after !== null) {
        const after = Math.max(0, Math.round(Number(s.after) || 0));
        if (after > 0) out.after = after;
      }
      return out;
    })
    .filter(Boolean);

  const order = Number.isFinite(Number(input?.order))
    ? Math.max(0, Math.round(Number(input.order)))
    : fallbackOrder;

  const project = {
    slug,
    title,
    order,
    featured: input?.featured !== false,
    tags: cleanList(input?.tags, 60),
    services: cleanList(input?.services, 80),
    cover: cover || (gallery[0]?.src ?? ''),
    context: String(input?.context || '').trim().slice(0, 4000),
    gallery,
  };

  for (const [k, max] of [
    ['client', 160],
    ['year', 40],
    ['role', 160],
    ['team', 300],
    ['approach', 4000],
    ['outcome', 4000],
  ]) {
    const val = String(input?.[k] || '').trim().slice(0, max);
    if (val) project[k] = val;
  }

  const results = cleanList(input?.results, 200);
  if (results.length) project.results = results;
  if (sections.length) project.sections = sections;

  return project;
}

export const sortProjects = (list) =>
  [...(list || [])].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));

export async function readPortfolioDoc() {
  const { data, etag } = await readJsonMeta(PORTFOLIO_PATH, LEADS_TOKEN, 'private', true);
  if (!data || !Array.isArray(data.projects)) {
    return { initialized: false, projects: [], updatedAt: null, etag };
  }
  return {
    initialized: true,
    projects: sortProjects(data.projects),
    updatedAt: data.updatedAt || null,
    etag,
  };
}

export async function mutatePortfolio(fn) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await readPortfolioDoc();
    const list = [...current.projects];
    const result = await fn(list, current);
    const next = {
      projects: sortProjects(list),
      updatedAt: new Date().toISOString(),
    };
    try {
      await writeJson(
        PORTFOLIO_PATH,
        LEADS_TOKEN,
        next,
        'private',
        current.etag ? { ifMatch: current.etag } : undefined
      );
      return { projects: next.projects, updatedAt: next.updatedAt, result };
    } catch (e) {
      if (isWriteConflict(e) && attempt < 4) continue;
      throw e;
    }
  }
  const e = new Error('Could not save portfolio changes after several tries. Please try again.');
  e.status = 409;
  throw e;
}

export async function readSeedProjects() {
  const dir = path.resolve(process.cwd(), 'content/projects');
  try {
    const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.json'));
    const out = [];
    for (const file of files) {
      try {
        const raw = await fs.readFile(path.join(dir, file), 'utf8');
        out.push(normalizeProject(JSON.parse(raw), out.length + 1));
      } catch {
        // skip malformed file
      }
    }
    return sortProjects(out);
  } catch {
    return [];
  }
}
