import { browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';

// Reverse image search. http(s) images go by URL; data:/blob: (base64) images are uploaded
// from an extension page (image-search.html) that posts a form to the engine.
type EngineDef = { name: string; byUrl: string; upload: { action: string; field: string; base64?: boolean } };
export const ENGINES = {
  lens: {
    name: 'Google Lens',
    byUrl: 'https://lens.google.com/uploadbyurl?url={u}',
    upload: { action: 'https://lens.google.com/v3/upload?hl=en&re=df&ep=gsbubb', field: 'encoded_image' },
  },
  bing: {
    name: 'Bing',
    byUrl: 'https://www.bing.com/images/search?view=detailv2&iss=sbi&q=imgurl:{u}',
    upload: { action: 'https://www.bing.com/images/search?view=detailv2&iss=sbiupload&FORM=SBIHMP', field: 'imageBin', base64: true },
  },
  yandex: {
    name: 'Yandex',
    byUrl: 'https://yandex.com/images/search?rpt=imageview&url={u}',
    upload: { action: 'https://yandex.com/images/search?rpt=imageview', field: 'upfile' },
  },
  tineye: {
    name: 'TinEye',
    byUrl: 'https://tineye.com/search/?url={u}',
    upload: { action: 'https://tineye.com/search', field: 'image' },
  },
} satisfies Record<string, EngineDef>;
export type Engine = keyof typeof ENGINES;
const engineDef = (e: Engine): EngineDef => ENGINES[e];

export const searchUrl = (engine: Engine, imageUrl: string) => ENGINES[engine].byUrl.replace('{u}', encodeURIComponent(imageUrl));
const pending = (key: string) => storage.defineItem<{ engine: Engine; dataUrl: string } | null>(`session:imgsearch.${key}`, { fallback: null });

/** Background: open one results tab per engine for the clicked image. */
export async function searchImage(srcUrl: string, engines: Engine[], tab: chrome.tabs.Tab, frameId = 0) {
  let dataUrl: string | null = null;
  if (!/^https?:/.test(srcUrl)) {
    dataUrl = srcUrl.startsWith('data:') ? srcUrl : await readInPage(tab.id!, frameId, srcUrl);
  }
  for (const [i, engine] of engines.entries()) {
    let url = dataUrl ? '' : searchUrl(engine, srcUrl);
    if (dataUrl) {
      const key = crypto.randomUUID();
      await pending(key).setValue({ engine, dataUrl });
      url = browser.runtime.getURL(`/image-search.html#${key}`);
    }
    await browser.tabs.create({ url, index: tab.index + 1 + i, active: i === 0, openerTabId: tab.id });
  }
}

// blob: URLs only resolve inside the page that created them.
async function readInPage(tabId: number, frameId: number, src: string): Promise<string> {
  const [r] = await browser.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    args: [src] as [string],
    func: async (u: string): Promise<string> => {
      const blob = await (await fetch(u)).blob();
      return new Promise<string>((ok, fail) => {
        const fr = new FileReader();
        fr.onload = () => ok(fr.result as string);
        fr.onerror = () => fail(fr.error);
        fr.readAsDataURL(blob);
      });
    },
  });
  return r.result as string;
}

/** image-search.html: post the pending image to its engine. */
export async function submitPending(key: string, doc: Document) {
  const item = pending(key);
  const job = await item.getValue();
  await item.removeValue();
  if (!job) return false;
  const { upload, name } = engineDef(job.engine);
  const [head, b64] = job.dataUrl.split(',', 2);
  const mime = /data:([^;,]+)/.exec(head)?.[1] ?? 'image/png';
  const form = doc.createElement('form');
  Object.assign(form, { method: 'POST', action: upload.action, enctype: 'multipart/form-data' });
  const input = doc.createElement('input');
  input.name = upload.field;
  if (upload.base64) {
    input.type = 'hidden';
    input.value = b64;
  } else {
    input.type = 'file';
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], `image.${mime.split('/')[1] ?? 'png'}`, { type: mime }));
    input.files = dt.files;
  }
  form.append(input);
  doc.body.append(form);
  doc.title = `Searching ${name}…`;
  form.submit();
  return true;
}
