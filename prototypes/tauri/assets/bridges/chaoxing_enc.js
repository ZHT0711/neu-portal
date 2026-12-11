// Parse only data from the fetched landing page; never execute its scripts.
const doc = new DOMParser().parseFromString(html, 'text/html');
return {enc: doc.querySelector('#workEnc, input[name=workEnc]')?.value || ''};
