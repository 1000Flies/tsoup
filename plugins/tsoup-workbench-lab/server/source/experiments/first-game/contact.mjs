export const contactEmail = 'hey.tsoup@gmail.com';
const report = 'https://tally.so/r/6D2llk';
const community = 'https://www.facebook.com/groups/tsoup.boardgames/';

export function contactDetails(version) {
  const url = new URL(report);
  if (/^\d+\.\d+(?:\.\d+)?$/.test(version)) url.searchParams.set('version', version);
  return {email:contactEmail, report:url.href, community};
}

// Only these project destinations may be opened by the local desktop endpoint.
export function contactTarget(action, version) {
  if (!['report', 'community'].includes(action)) throw Error('Unknown contact destination.');
  return contactDetails(version)[action];
}
