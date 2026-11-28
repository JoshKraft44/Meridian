import type { RequestHandler } from './$types';
import { redirect, error } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { env as pubEnv } from '$env/dynamic/public';
import { createHmac } from 'crypto';

const SCOPES = [
  'read_all_orders', 'write_orders', 'write_fulfillments', 'write_merchant_managed_fulfillment_orders',
  'write_products', 'write_inventory', 'write_publications', 'write_discounts', 'write_shipping',
  'write_online_store_navigation', 'write_online_store_pages', 'write_content', 'write_themes', 'write_files',
  'write_metaobjects', 'write_metaobject_definitions', 'write_customers', 'write_markets',
  'write_translations', 'write_locales', 'read_locations', 'read_analytics', 'read_reports',
  'read_shopify_payments_accounts', 'read_shopify_payments_payouts'
].join(',');

export const GET: RequestHandler = async ({ url, cookies, locals }) => {
  if (!locals.user) error(401, 'Unauthorized');

  if (!env.SHOPIFY_CLIENT_ID) error(503, 'Shopify is not configured');
  const shop = url.searchParams.get('shop') ?? env.SHOPIFY_SHOP;
  if (!shop) error(400, 'Missing shop parameter');

  const nonce = createHmac('sha256', env.SESSION_SECRET)
    .update(Date.now().toString())
    .digest('hex')
    .slice(0, 16);

  cookies.set('shopify_oauth_state', nonce, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 600
  });

  const callbackUrl = `${pubEnv.PUBLIC_APP_URL}/api/shopify/callback`;

  const authUrl = new URL(`https://${shop}/admin/oauth/authorize`);
  authUrl.searchParams.set('client_id', env.SHOPIFY_CLIENT_ID);
  authUrl.searchParams.set('scope', SCOPES);
  authUrl.searchParams.set('redirect_uri', callbackUrl);
  authUrl.searchParams.set('state', nonce);

  redirect(302, authUrl.toString());
};
