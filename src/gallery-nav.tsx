import type { MouseEvent } from 'react';

import type { Catalog } from '@/catalog/catalog';
import { GALLERY, GALLERY_GROUPS, posterPath } from '@/gallery';
import { formatTime } from '@/player/transport';
import { resolveTimeline } from '@/spec/video-spec';

/** The list of all videos, grouped, each with a still, its length and one line on what it shows. */
export function GalleryNav({
  catalog,
  currentId,
  hrefFor,
  onOpen,
}: {
  catalog: Catalog;
  currentId: string;
  hrefFor: (id: string) => string;
  onOpen: (id: string) => void;
}) {
  const item = ({ id, title }: Catalog['projects'][number]) => {
    const spec = catalog.spec(id);
    return (
      <li key={id}>
        <a
          href={hrefFor(id)}
          aria-current={id === currentId ? 'page' : undefined}
          aria-labelledby={`video-${id}-title`}
          aria-describedby={`video-${id}-summary`}
          onClick={(event: MouseEvent<HTMLAnchorElement>) => {
            // Let modified clicks open a new tab or window as usual.
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            if (id !== currentId) onOpen(id);
          }}
        >
          <img src={posterPath(id)} alt="" loading="lazy" width={72} height={72} />
          <span className="project-text">
            <span id={`video-${id}-title`} className="project-title">{title}</span>
            <span id={`video-${id}-summary`} className="project-summary">
              {GALLERY[id]?.summary}
              {spec ? <span className="project-length"> {formatTime(resolveTimeline(spec).durationInFrames, spec.output.fps)}</span> : null}
            </span>
          </span>
        </a>
      </li>
    );
  };
  // In the order of src/gallery.ts; a video it does not describe comes last.
  const order = Object.keys(GALLERY);
  const place = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  const projects = [...catalog.projects].sort((a, b) => place(a.id) - place(b.id));
  return (
    <nav id="videos" aria-label="Projects" className="projects">
      {GALLERY_GROUPS.map((group) => (
        <section key={group.id} aria-labelledby={`group-${group.id}`}>
          <h2 id={`group-${group.id}`}>{group.title}</h2>
          <p>{group.summary}</p>
          <ul>{projects.filter(({ id }) => (GALLERY[id]?.group ?? 'format') === group.id).map(item)}</ul>
        </section>
      ))}
    </nav>
  );
}
