// Run independent post-plan tasks together; do not abandon either task on failure.
export async function enrichProjectInParallel(defense, images) {
  const results = await Promise.allSettled([
    Promise.resolve().then(defense), Promise.resolve().then(images)
  ]);
  for (const result of results) if (result.status === 'rejected') throw result.reason;
  return results.map(result => result.value);
}
