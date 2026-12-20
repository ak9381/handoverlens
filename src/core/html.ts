// One HTML escape for every page renderer (Confluence storage), so text and attributes come out the same everywhere.

/** Text for HTML or an attribute value: & < > and " escaped. */
export const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
