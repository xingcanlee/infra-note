import { parse, type DefaultTreeAdapterMap } from 'parse5';

export interface HtmlPage {
  ids: Set<string>;
  links: { href: string; line: number }[];
}
export function pageIndex(html: string): HtmlPage {
  const ids = new Set<string>();
  const links: HtmlPage['links'] = [];
  function walk(n: DefaultTreeAdapterMap['node']) {
    if ('attrs' in n) {
      const id = n.attrs.find((a) => a.name === 'id')?.value;
      if (id) ids.add(id);
      if (n.tagName === 'a') {
        const href = n.attrs.find((a) => a.name === 'href')?.value;
        if (href) links.push({ href, line: n.sourceCodeLocation?.startLine ?? 1 });
      }
      if (n.tagName === 'script' || n.tagName === 'style') return;
    }
    if ('childNodes' in n) n.childNodes.forEach(walk);
  }
  walk(parse(html, { sourceCodeLocationInfo: true }));
  return { ids, links };
}

export function checkLinks(pages: Map<string, HtmlPage>, files: Set<string>, base: URL) {
  const errors: string[] = [];
  for (const [file, page] of pages) {
    const url = new URL(file.replace(/(^|\/)index\.html$/, '$1'), base);
    for (const { href, line } of page.links) {
      const where = file + ':' + line + ' → ' + href;
      try {
        const to = new URL(href, url);
        if (to.origin !== base.origin) continue;
        if (!to.pathname.startsWith(base.pathname)) {
          errors.push(where + ' (outside base)');
          continue;
        }
        const path = decodeURIComponent(to.pathname.slice(base.pathname.length));
        const target =
          !path || path.endsWith('/')
            ? path + 'index.html'
            : files.has(path)
              ? path
              : path + '/index.html';
        if (!files.has(target)) {
          errors.push(where + ' (missing file)');
          continue;
        }
        const hash = decodeURIComponent(to.hash.slice(1)).split(':~:text=')[0];
        const dest = pages.get(target);
        if (hash && dest && !dest.ids.has(hash)) errors.push(where + ' (missing anchor)');
      } catch {
        errors.push(where + ' (invalid URL)');
      }
    }
  }
  return errors;
}
