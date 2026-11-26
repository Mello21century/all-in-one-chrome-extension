import { browser } from 'wxt/browser';

type Candidate = { id: number; paused: boolean; connected: boolean; frameId: number };

// Port of PiP View's algorithm: collect <video> in every frame, prefer playing, then in-DOM, then top frame.
export async function pictureInPicture(tabId: number): Promise<string | undefined> {
  const found = await browser.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => {
      const list = [...document.querySelectorAll('video')];
      (self as any).__aioPip = list;
      return list.map((v, id) => ({ id, paused: v.paused, connected: v.isConnected }));
    },
  });
  const video = found
    .flatMap((f) => ((f.result as Omit<Candidate, 'frameId'>[]) ?? []).map((v) => ({ ...v, frameId: f.frameId })))
    .sort((a, b) => Number(a.paused) - Number(b.paused) || Number(b.connected) - Number(a.connected) || a.frameId - b.frameId)[0];
  if (!video) return 'No video found on this page';

  const target = { tabId, frameIds: [video.frameId] };
  // Sites like YouTube call exitPictureInPicture right away; ignore that for 2 s.
  await browser.scripting.executeScript({
    target,
    world: 'MAIN',
    func: () => {
      const proto = Document.prototype as any;
      const w = window as any;
      w.__aioPipExit ??= proto.exitPictureInPicture;
      clearTimeout(w.__aioPipTimer);
      proto.exitPictureInPicture = () => Promise.resolve();
      w.__aioPipTimer = setTimeout(() => (proto.exitPictureInPicture = w.__aioPipExit), 2000);
    },
  });
  const [r] = await browser.scripting.executeScript({
    target,
    args: [video.id],
    func: async (id: number) => {
      const v = (self as any).__aioPip[id] as HTMLVideoElement;
      delete (self as any).__aioPip;
      v.removeAttribute('disablepictureinpicture');
      try {
        await v.requestPictureInPicture();
      } catch (e) {
        return (e as Error).message;
      }
    },
  });
  return r?.result as string | undefined;
}
