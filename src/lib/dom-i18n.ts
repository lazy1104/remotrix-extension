type MessageKey = Parameters<typeof browser.i18n.getMessage>[0];

const TOKEN = /__MSG_([A-Za-z0-9_]+)__/g;

const ATTRS = ['title', 'placeholder', 'aria-label'] as const;

function lookup(key: string): string {
  return browser.i18n.getMessage(key as MessageKey);
}

function replaceInText(text: string): string {
  return text.replace(TOKEN, (match, key: string) => {
    const msg = lookup(key);
    return msg || match;
  });
}

function processTextNode(node: Text): void {
  if (!TOKEN.test(node.nodeValue ?? '')) return;
  TOKEN.lastIndex = 0;
  const original = node.nodeValue ?? '';
  const replaced = replaceInText(original);
  if (replaced !== original) node.nodeValue = replaced;
}

export function applyI18n(root: ParentNode = document): void {
  for (const el of root.querySelectorAll('*')) {
    for (const attr of ATTRS) {
      const v = el.getAttribute(attr);
      if (v && TOKEN.test(v)) {
        TOKEN.lastIndex = 0;
        const replaced = replaceInText(v);
        if (replaced !== v) el.setAttribute(attr, replaced);
      }
    }
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) processTextNode(node as Text);
    }
  }
  if (document.title && TOKEN.test(document.title)) {
    TOKEN.lastIndex = 0;
    const replaced = replaceInText(document.title);
    if (replaced !== document.title) document.title = replaced;
  }
}