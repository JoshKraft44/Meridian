import type { LayoutServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { allowedTarget } from '$lib/server/shuttle/target.mjs';
import { getSettings } from '$lib/server/settings';

export const load: LayoutServerLoad = async ({ locals }) => {
  if (!locals.user) redirect(302, '/login');

  const settings = await getSettings();

  return {
    user: locals.user,
    accentColor: settings.accentColor,
    showShuttle: allowedTarget()
  };
};
