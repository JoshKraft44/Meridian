import { decodeHTMLStrict } from 'entities';
import { parseFragment, type DefaultTreeAdapterTypes } from 'parse5';

type Node = DefaultTreeAdapterTypes.Node;
type Storefront = 'SHOPIFY' | 'ETSY';

const layout = new Set(['p', 'div', 'br', 'span']);
const blocks = new Set(['p', 'div', 'li', 'ul', 'ol', 'blockquote', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'hr']);
const hidden = new Set(['script', 'style', 'template', 'noscript']);

export function readDescription(value: string, storefront: Storefront) {
  let text = '';
  let rich = false;
  if (storefront === 'SHOPIFY') {
    function read(node: Node) {
      if (node.nodeName === '#text' && 'value' in node) text += node.value;
      if ('tagName' in node) {
        const tag = node.tagName;
        if (!layout.has(tag) || node.attrs.length) rich = true;
        if (hidden.has(tag)) return;
        if (tag === 'br') text += '\n';
        else if (blocks.has(tag)) text += '\n\n';
        for (const child of node.childNodes) read(child);
        if (blocks.has(tag)) text += '\n\n';
      } else if ('childNodes' in node) {
        for (const child of node.childNodes) read(child);
      }
    }
    read(parseFragment(value));
  } else {
    text = decodeHTMLStrict(value);
  }

  text = text.normalize('NFC').replace(/\r\n?/g, '\n')
    .split('\n').map(line => line.replace(/[^\S\n]+/gu, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim();
  return { text, words: text.replace(/\s+/gu, ' '), rich };
}

export function toShopifyDescription(text: string) {
  const escaped = text.replace(/[&<>]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[character]!);
  return escaped ? '<p>' + escaped.split(/\n{2,}/).map(paragraph => paragraph.replaceAll('\n', '<br>')).join('</p><p>') + '</p>' : '';
}
