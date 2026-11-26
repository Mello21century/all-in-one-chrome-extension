import { submitPending } from '../../lib/image-search';

submitPending(location.hash.slice(1), document).then((ok) => {
  if (!ok) document.getElementById('msg')!.textContent = 'This image search has expired. Right-click the image and search again.';
});
