import type { RequestHandler } from './$types';
import { error, redirect } from '@sveltejs/kit';
import { db } from '$lib/db';
import { exchangeCode, getMe, getShopForUser } from '$lib/server/etsy/api';

import { allowedTarget, hostedDevelopment, shuttleRequested } from '$lib/server/shuttle/target.mjs';

export const GET: RequestHandler = async ({ url, cookies, locals }) => {
	if (shuttleRequested() && (!locals.user || !hostedDevelopment() || !allowedTarget())) error(403, 'Development sign-in required');
	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	const storedState = cookies.get('etsy_state');
	const codeVerifier = cookies.get('etsy_verifier');

	cookies.delete('etsy_state', { path: '/' });
	cookies.delete('etsy_verifier', { path: '/' });

	if (!code || !state || state !== storedState || !codeVerifier) {
		return new Response('Invalid OAuth state', { status: 400 });
	}

	const callbackUrl = `${process.env.PUBLIC_APP_URL}/api/etsy/callback`;

	let tokens;
	try {
		tokens = await exchangeCode(code, codeVerifier, callbackUrl);
	} catch {
		return new Response('Etsy token exchange failed', { status: 500 });
	}

	const expiresAt = new Date(Date.now() + tokens.expires_in * 1000);

	let me, shop;
	try {
		me = await getMe(tokens.access_token);
		shop = await getShopForUser(String(me.user_id), tokens.access_token);
	} catch {
		return new Response('Etsy shop lookup failed', { status: 500 });
	}

	if (hostedDevelopment()) {
		const values = { shopId: String(shop.shop_id), accessToken: tokens.access_token, refreshToken: tokens.refresh_token, expiresAt };
		await db.shuttleEtsyConnection.upsert({
			where: { id: 'development' }, create: { id: 'development', ...values }, update: { ...values, connectedAt: new Date() }
		});
		redirect(303, '/shuttle#connections');
	}

	await db.etsyConnection.upsert({
		where: { shopId: String(shop.shop_id) },
		create: {
			shopId: String(shop.shop_id),
			shopName: shop.shop_name,
			accessToken: tokens.access_token,
			refreshToken: tokens.refresh_token,
			expiresAt,
		},
		update: {
			shopName: shop.shop_name,
			accessToken: tokens.access_token,
			refreshToken: tokens.refresh_token,
			expiresAt,
		},
	});

	redirect(302, '/settings?etsy=connected');
};
