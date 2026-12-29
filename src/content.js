import { useEffect, useState } from 'react';
import site from '../content/site.json';
import about from '../content/about.json';

// Each project and playground piece is its own JSON file so the CMS can add, edit and remove them.
// Once projects are saved/imported in /team (Supabase), /api/portfolio serves the live list instead.
const projectModules = import.meta.glob('../content/projects/*.json', { eager: true, import: 'default' });
const playgroundModules = import.meta.glob('../content/playground/*.json', { eager: true, import: 'default' });

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);

const staticProjects = Object.values(projectModules).sort(byOrder);
export const playground = Object.values(playgroundModules).sort(byOrder);

// Shared live cache hydrated once from /api/portfolio
let liveProjects = staticProjects;
let fetchStarted = false;
const listeners = new Set();

function notify() {
    listeners.forEach((fn) => fn(liveProjects));
}

function loadLiveProjects() {
    if (fetchStarted || typeof window === 'undefined') return;
    fetchStarted = true;
    fetch('/api/portfolio')
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
            if (data && data.source === 'storage' && Array.isArray(data.projects)) {
                liveProjects = [...data.projects].sort(byOrder);
                notify();
            }
        })
        .catch(() => {
            // Keep bundled static projects when offline or API unavailable
        });
}

export function useProjects() {
    const [list, setList] = useState(liveProjects);
    useEffect(() => {
        const onUpdate = (next) => setList(next);
        listeners.add(onUpdate);
        loadLiveProjects();
        if (list !== liveProjects) setList(liveProjects);
        return () => listeners.delete(onUpdate);
    }, []);
    return list;
}

export const projects = staticProjects;
export const featuredProjects = staticProjects.filter((p) => p.featured !== false);

export const getProject = (slug, list = liveProjects) => list.find((p) => p.slug === slug);

// Previous and next project, wrapping around the full list
export const getNeighbours = (slug, list = liveProjects) => {
    const index = list.findIndex((p) => p.slug === slug);
    const count = list.length;
    if (count === 0) return { index: -1, prev: null, next: null };
    return {
        index,
        prev: list[(index - 1 + count) % count],
        next: list[(index + 1) % count],
    };
};

export const isVideo = (src) => /\.(webm|mp4)$/i.test(src);

export const formatIndex = (index) => String(index + 1).padStart(2, '0');

export { site, about };
