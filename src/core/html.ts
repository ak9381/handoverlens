// One HTML escape for every page renderer (Confluence storage), so text and attributes come out the same everywhere.

/** Text for HTML or an attribute value: & < > and " escaped. */
export const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** A Confluence status lozenge (storage format): colour is Green, Yellow, Red, Blue or Grey. */
export const lozenge = (colour: 'Green' | 'Yellow' | 'Red' | 'Blue' | 'Grey', title: string) =>
  `<ac:structured-macro ac:name="status"><ac:parameter ac:name="colour">${colour}</ac:parameter><ac:parameter ac:name="title">${esc(title)}</ac:parameter></ac:structured-macro>`;
/** A native Confluence expand: the title shows, the body opens on a click. */
export const expand = (title: string, body: string) =>
  `<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">${esc(title)}</ac:parameter><ac:rich-text-body>${body}</ac:rich-text-body></ac:structured-macro>`;
