/**
 * Static markup as it read before `Steady`: its invisible sizing copies
 * removed and its wrapper unwrapped, so a test reads only the live text.
 * Every `Steady` in the app holds plain text, which is what the last pattern
 * assumes.
 */
export function withoutSizers(html: string): string {
  return html
    .replace(/<span data-steady-sizer=""[^>]*>[^<]*<\/span>/g, '')
    .replace(/<span data-steady=""[^>]*><span[^>]*>([^<]*)<\/span><\/span>/g, '$1')
}
