export interface CollectionDropTarget {
  collectionId: string;
  zone: 'sidebar' | 'view';
}

function pointInsideRect(x: number, y: number, rect: DOMRect): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

function matchAtPoint(x: number, y: number): CollectionDropTarget | null {
  const sidebarItems = document.querySelectorAll<HTMLElement>('[data-collection-drop-id]');
  for (const el of sidebarItems) {
    const id = el.dataset.collectionDropId;
    if (!id) continue;
    if (pointInsideRect(x, y, el.getBoundingClientRect())) {
      return { collectionId: id, zone: 'sidebar' };
    }
  }

  const dropzones = document.querySelectorAll<HTMLElement>('[data-collection-dropzone]');
  for (const el of dropzones) {
    const id = el.dataset.collectionDropzone;
    if (!id) continue;
    if (pointInsideRect(x, y, el.getBoundingClientRect())) {
      return { collectionId: id, zone: 'view' };
    }
  }

  return null;
}

export function resolveCollectionDropTarget(position: {
  x: number;
  y: number;
}): CollectionDropTarget | null {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return null;
  }

  const dpr = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
  const scaledMatch = matchAtPoint(position.x / dpr, position.y / dpr);
  if (scaledMatch) {
    return scaledMatch;
  }

  if (dpr !== 1) {
    return matchAtPoint(position.x, position.y);
  }

  return null;
}
